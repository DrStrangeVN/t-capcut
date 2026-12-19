// language: TypeScript, file: packages/engine/src/watch-folder.ts, runtime: Node.js 22+, target: T-CapCut Engine
import fs from 'node:fs';
import path from 'node:path';
import type { AspectRatioPreset } from '@t-capcut/schema';
import type { ProjectDatabase } from './db.js';
import { exportProject } from './exporter.js';
import { generateAbHookVariants } from './hook-factory.js';
import { applyParametricSmartTemplate, type SmartTemplateRecipeId } from './smart-templates.js';

export interface WatchFolderRule {
  id: string;
  name: string;
  folderPath: string;
  enabled: boolean;
  recipe: SmartTemplateRecipeId;
  aspectRatio: AspectRatioPreset;
  enableVoiceIsolation: boolean;
  generateAbHooks: boolean;
  autoRender: boolean;
  createdAt: number;
  processedFiles: string[];
}

export interface WatchFolderRunRecord {
  id: string;
  ruleId: string;
  sourceFile: string;
  projectId?: string;
  hookProjectIds?: string[];
  outputPath?: string;
  ok: boolean;
  error?: string;
  timestamp: number;
}

export interface WatchFolderDeps {
  db: ProjectDatabase;
  dataDir: string;
  cacheDir: string;
  exportsDir: string;
  tempDir: string;
  lutsDir: string;
  presetsAssetsDir: string;
  modelsDir: string;
  getVisionBinaryPath: () => string | null;
  onEvent?: (event: string, data: unknown) => void;
}

const VIDEO_EXT_RE = /\.(mp4|mov|m4v|mkv|webm)$/i;
const MAX_RUN_RECORDS = 100;

export class WatchFolderManager {
  private deps: WatchFolderDeps;
  private configPath: string;
  private rules: WatchFolderRule[] = [];
  private runs: WatchFolderRunRecord[] = [];
  private watchers = new Map<string, fs.FSWatcher>();
  private pendingTimers = new Map<string, ReturnType<typeof setTimeout>>();

  constructor(deps: WatchFolderDeps) {
    this.deps = deps;
    this.configPath = path.join(deps.dataDir, 'watch-folders.json');
    this.load();
    this.syncWatchers();
  }

  private load(): void {
    try {
      if (fs.existsSync(this.configPath)) {
        const parsed = JSON.parse(fs.readFileSync(this.configPath, 'utf8')) as {
          rules?: WatchFolderRule[];
          runs?: WatchFolderRunRecord[];
        };
        this.rules = Array.isArray(parsed.rules) ? parsed.rules : [];
        this.runs = Array.isArray(parsed.runs) ? parsed.runs.slice(-MAX_RUN_RECORDS) : [];
      }
    } catch {
      this.rules = [];
      this.runs = [];
    }
  }

  private save(): void {
    try {
      fs.mkdirSync(path.dirname(this.configPath), { recursive: true });
      fs.writeFileSync(
        this.configPath,
        JSON.stringify({ rules: this.rules, runs: this.runs.slice(-MAX_RUN_RECORDS) }, null, 2),
        'utf8'
      );
    } catch {
      // non-fatal
    }
  }

  listRules(): WatchFolderRule[] {
    return this.rules.map((r) => ({ ...r, processedFiles: [...r.processedFiles] }));
  }

  getStatus(): { activeWatchers: number; rules: WatchFolderRule[]; recentRuns: WatchFolderRunRecord[] } {
    return {
      activeWatchers: this.watchers.size,
      rules: this.listRules(),
      recentRuns: [...this.runs].reverse().slice(0, 30),
    };
  }

  addRule(input: {
    name?: string;
    folderPath: string;
    recipe?: SmartTemplateRecipeId;
    aspectRatio?: AspectRatioPreset;
    enableVoiceIsolation?: boolean;
    generateAbHooks?: boolean;
    autoRender?: boolean;
    enabled?: boolean;
  }): WatchFolderRule {
    const resolved = path.resolve(input.folderPath);
    fs.mkdirSync(resolved, { recursive: true });
    const rule: WatchFolderRule = {
      id: `wf_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: input.name?.trim() || path.basename(resolved),
      folderPath: resolved,
      enabled: input.enabled !== false,
      recipe: input.recipe ?? 'tiktok-viral',
      aspectRatio: input.aspectRatio ?? '9:16',
      enableVoiceIsolation: input.enableVoiceIsolation !== false,
      generateAbHooks: Boolean(input.generateAbHooks),
      autoRender: Boolean(input.autoRender),
      createdAt: Date.now(),
      processedFiles: [],
    };
    this.rules.push(rule);
    this.save();
    this.syncWatchers();
    return rule;
  }

  toggleRule(ruleId: string, enabled: boolean): WatchFolderRule | null {
    const rule = this.rules.find((r) => r.id === ruleId);
    if (!rule) return null;
    rule.enabled = enabled;
    this.save();
    this.syncWatchers();
    return rule;
  }

  removeRule(ruleId: string): boolean {
    const before = this.rules.length;
    this.rules = this.rules.filter((r) => r.id !== ruleId);
    if (this.rules.length !== before) {
      this.stopWatcher(ruleId);
      this.save();
      return true;
    }
    return false;
  }

  stopAll(): void {
    for (const id of Array.from(this.watchers.keys())) {
      this.stopWatcher(id);
    }
    for (const timer of this.pendingTimers.values()) {
      clearTimeout(timer);
    }
    this.pendingTimers.clear();
  }

  private stopWatcher(ruleId: string): void {
    const w = this.watchers.get(ruleId);
    if (w) {
      try {
        w.close();
      } catch {
        // ignore
      }
      this.watchers.delete(ruleId);
    }
  }

  private syncWatchers(): void {
    const activeIds = new Set(this.rules.filter((r) => r.enabled).map((r) => r.id));
    for (const id of Array.from(this.watchers.keys())) {
      if (!activeIds.has(id)) this.stopWatcher(id);
    }
    for (const rule of this.rules) {
      if (!rule.enabled || this.watchers.has(rule.id)) continue;
      if (!fs.existsSync(rule.folderPath)) continue;
      try {
        const watcher = fs.watch(rule.folderPath, (_eventType, filename) => {
          if (!filename || !VIDEO_EXT_RE.test(filename)) return;
          const full = path.join(rule.folderPath, filename);
          const key = `${rule.id}:${full}`;
          const prev = this.pendingTimers.get(key);
          if (prev) clearTimeout(prev);
          this.pendingTimers.set(
            key,
            setTimeout(() => {
              this.pendingTimers.delete(key);
              void this.processFile(rule, full);
            }, 1500)
          );
        });
        watcher.on('error', () => this.stopWatcher(rule.id));
        this.watchers.set(rule.id, watcher);
      } catch {
        // ignore fs.watch permission errors
      }
    }
  }

  async processNow(ruleId?: string): Promise<WatchFolderRunRecord[]> {
    const targets = ruleId ? this.rules.filter((r) => r.id === ruleId) : this.rules.filter((r) => r.enabled);
    const out: WatchFolderRunRecord[] = [];
    for (const rule of targets) {
      if (!fs.existsSync(rule.folderPath)) continue;
      const entries = fs
        .readdirSync(rule.folderPath)
        .filter((f) => VIDEO_EXT_RE.test(f) && !f.startsWith('.'))
        .map((f) => path.join(rule.folderPath, f));
      for (const file of entries) {
        if (rule.processedFiles.includes(file)) continue;
        const rec = await this.processFile(rule, file);
        if (rec) out.push(rec);
      }
    }
    return out;
  }

  private async processFile(rule: WatchFolderRule, filePath: string): Promise<WatchFolderRunRecord | null> {
    if (!fs.existsSync(filePath)) return null;
    if (rule.processedFiles.includes(filePath)) return null;
    const stat = fs.statSync(filePath);
    if (!stat.isFile() || stat.size < 1024) return null;

    const baseName = path.basename(filePath, path.extname(filePath));
    const pid = `proj_wf_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
    const record: WatchFolderRunRecord = {
      id: `wfr_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      ruleId: rule.id,
      sourceFile: filePath,
      ok: false,
      timestamp: Date.now(),
    };

    try {
      const baseProj = this.deps.db.createProject(pid, `[Auto] ${baseName}`);
      const visionBin = this.deps.getVisionBinaryPath();
      const smart = await applyParametricSmartTemplate(baseProj, {
        recipe: rule.recipe,
        filePaths: [filePath],
        title: baseName,
        aspectRatio: rule.aspectRatio,
        enableVoiceIsolation: rule.enableVoiceIsolation,
        cacheDir: this.deps.cacheDir,
        presetsAssetsDir: this.deps.presetsAssetsDir,
        visionBinPath: visionBin,
      });
      const saved = this.deps.db.applyProjectSnapshot(pid, `Watch-Folder Auto Edit: ${baseName}`, smart.project);
      record.projectId = saved.id;

      if (rule.generateAbHooks) {
        const ab = await generateAbHookVariants(this.deps.db, saved, {
          topic: baseName,
          renderVariants: rule.autoRender,
          exportsDir: this.deps.exportsDir,
          tempDir: this.deps.tempDir,
          lutsDir: this.deps.lutsDir,
          presetsAssetsDir: this.deps.presetsAssetsDir,
          modelsDir: this.deps.modelsDir,
          visionBinaryPath: visionBin,
        });
        record.hookProjectIds = ab.variants.map((v) => v.projectId);
        record.outputPath = ab.winner.outputPath;
      } else if (rule.autoRender) {
        const outMp4 = path.join(this.deps.exportsDir, `${saved.id}_auto.mp4`);
        const res = await exportProject(
          saved,
          {
            mode: visionBin ? 'native-metal' : 'hardware',
            codec: 'h264',
            outputPath: outMp4,
            burnSubtitles: true,
            loudnorm: true,
            lutsDir: this.deps.lutsDir,
            presetsAssetsDir: this.deps.presetsAssetsDir,
            modelsDir: this.deps.modelsDir,
            visionBinaryPath: visionBin,
          },
          this.deps.tempDir,
          this.deps.db
        );
        record.outputPath = res.outputPath;
      }

      record.ok = true;
      rule.processedFiles.push(filePath);
      if (rule.processedFiles.length > 500) {
        rule.processedFiles = rule.processedFiles.slice(-500);
      }
      this.runs.push(record);
      this.save();
      this.deps.onEvent?.('watch-folder-event', record);
      return record;
    } catch (err) {
      record.error = err instanceof Error ? err.message : String(err);
      this.runs.push(record);
      this.save();
      this.deps.onEvent?.('watch-folder-event', record);
      return record;
    }
  }
}
