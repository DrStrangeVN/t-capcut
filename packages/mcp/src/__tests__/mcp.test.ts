import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ProjectDatabase } from '@t-capcut/engine';
import { MCP_TOOLS, TCapCutMcpHandler } from '../index.js';

describe('@t-capcut/mcp', () => {
  it('handles MCP v9.0 initialize, 44 tools/list, CapCut Vault search, async job status, resources, prompts, legacy aliases, and v9.0 super-workflow tools', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tcapcut-mcp-'));
    const db = new ProjectDatabase(path.join(tmpDir, 'tcapcut.sqlite'));
    db.createProject('p_mcp', 'MCP Demo');
    const handler = new TCapCutMcpHandler(db, tmpDir);

    try {
      const init = (await handler.handleRpc({ jsonrpc: '2.0', id: 1, method: 'initialize' })) as {
        serverInfo: { name: string; version: string };
      };
      assert.equal(init.serverInfo.name, 'tcapcut-mcp-server');
      assert.equal(init.serverInfo.version, '12.0.0');

      const listed = (await handler.handleRpc({ jsonrpc: '2.0', id: 2, method: 'tools/list' })) as {
        tools: typeof MCP_TOOLS;
      };
      assert.equal(listed.tools.length, 93);

      // Async MCP job status list
      const jobsRes = (await handler.handleRpc({
        jsonrpc: '2.0',
        id: 20,
        method: 'tools/call',
        params: { name: 'tcapcut_get_job_status', arguments: {} },
      })) as { isError?: boolean; content: Array<{ text: string }> };
      assert.ok(!jobsRes.isError);
      assert.ok(Array.isArray((JSON.parse(jobsRes.content[0].text) as { jobs: unknown[] }).jobs));

      // v8.0 CapCut Vault preset discovery via MCP (fonts & cloned 3D LUTs)
      const ccFonts = (await handler.handleRpc({
        jsonrpc: '2.0',
        id: 21,
        method: 'tools/call',
        params: { name: 'tcapcut_search_presets', arguments: { catalog: 'fonts', limit: 10 } },
      })) as { isError?: boolean; content: Array<{ text: string }> };
      assert.ok(!ccFonts.isError);
      assert.ok((JSON.parse(ccFonts.content[0].text) as { total_count: number }).total_count >= 40);

      // Legacy alias compatibility
      const added = (await handler.handleRpc({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: {
          name: 'add_text_caption',
          arguments: { projectId: 'p_mcp', text: 'T-CapCut MCP Works', startSec: 0, durationSec: 2 },
        },
      })) as { isError?: boolean; content: Array<{ text: string }> };
      assert.ok(!added.isError);
      const addedPayload = JSON.parse(added.content[0].text) as { clipId: string };
      assert.equal(db.getProject('p_mcp')?.clips[addedPayload.clipId]?.text?.text, 'T-CapCut MCP Works');

      // v7 Batch edit texts
      const batchRes = (await handler.handleRpc({
        jsonrpc: '2.0',
        id: 31,
        method: 'tools/call',
        params: {
          name: 'tcapcut_batch_edit_texts',
          arguments: {
            projectId: 'p_mcp',
            edits: [{ clipId: addedPayload.clipId, text: 'T-CapCut v7 Batch Updated' }],
          },
        },
      })) as { isError?: boolean; content: Array<{ text: string }> };
      assert.ok(!batchRes.isError);
      assert.equal(db.getProject('p_mcp')?.clips[addedPayload.clipId]?.text?.text, 'T-CapCut v7 Batch Updated');

      // v7 Quick Create from Template + Brand Kit
      const qcRes = (await handler.handleRpc({
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: {
          name: 'tcapcut_quick_create_video',
          arguments: {
            projectName: 'MCP Quick Promo',
            templateId: 'tpl_v7_tiktok_shop_live',
            textOverrides: ['GIẢM 50% HÔM NAY'],
            brandKitId: 'bk_studio_glass',
          },
        },
      })) as { isError?: boolean; content: Array<{ text: string }> };
      assert.ok(!qcRes.isError);
      const qcPayload = JSON.parse(qcRes.content[0].text) as { projectId: string; clipCount: number };
      assert.ok(qcPayload.clipCount >= 5);

      // v7 Script-to-Video + Retention Audit + Subtitle Export
      const s2vRes = (await handler.handleRpc({
        jsonrpc: '2.0',
        id: 5,
        method: 'tools/call',
        params: {
          name: 'tcapcut_script_to_video',
          arguments: {
            projectName: 'MCP Script Short',
            scriptText: '[Hook] Mở đầu ấn tượng.\n[Value] Nội dung ngắn gọn rõ ràng.\n[CTA] Follow kênh ngay!',
            aspectRatio: '9:16',
            generateVoiceover: false,
          },
        },
      })) as { isError?: boolean; content: Array<{ text: string }> };
      assert.ok(!s2vRes.isError);
      const s2vPayload = JSON.parse(s2vRes.content[0].text) as { projectId: string; sceneCount: number };
      assert.equal(s2vPayload.sceneCount, 3);

      const auditRes = (await handler.handleRpc({
        jsonrpc: '2.0',
        id: 6,
        method: 'tools/call',
        params: {
          name: 'tcapcut_audit_timeline',
          arguments: { projectId: s2vPayload.projectId, autoFix: true },
        },
      })) as { isError?: boolean; content: Array<{ text: string }> };
      assert.ok(!auditRes.isError);

      const subRes = (await handler.handleRpc({
        jsonrpc: '2.0',
        id: 7,
        method: 'tools/call',
        params: {
          name: 'tcapcut_export_subtitles',
          arguments: { projectId: s2vPayload.projectId, format: 'vtt' },
        },
      })) as { isError?: boolean; content: Array<{ text: string }> };
      assert.ok(!subRes.isError);
      assert.ok(JSON.parse(subRes.content[0].text).content.startsWith('WEBVTT'));

      // Verify ASS subtitle export + tcapcut_batch_edit_texts karaoke word resync + tcapcut_replace_clip_media by assetId
      const subAssRes = (await handler.handleRpc({
        jsonrpc: '2.0',
        id: 71,
        method: 'tools/call',
        params: { name: 'tcapcut_export_subtitles', arguments: { projectId: s2vPayload.projectId, format: 'ass' } },
      })) as { isError?: boolean; content: Array<{ text: string }> };
      assert.ok(!subAssRes.isError);
      assert.ok(JSON.parse(subAssRes.content[0].text).content.includes('[Events]'));

      const s2vProj = db.getProject(s2vPayload.projectId)!;
      const firstTxt = Object.values(s2vProj.clips).find((c) => c.kind === 'text')!;
      const batchKaraokeRes = (await handler.handleRpc({
        jsonrpc: '2.0',
        id: 72,
        method: 'tools/call',
        params: {
          name: 'tcapcut_batch_edit_texts',
          arguments: { projectId: s2vPayload.projectId, edits: [{ clipId: firstTxt.id, text: 'SỬA CHỮ KARAOKE' }] },
        },
      })) as { isError?: boolean; content: Array<{ text: string }> };
      assert.ok(!batchKaraokeRes.isError);
      const updatedTxt = db.getProject(s2vPayload.projectId)!.clips[firstTxt.id]!;
      assert.equal(updatedTxt.text?.text, 'SỬA CHỮ KARAOKE');
      assert.equal(updatedTxt.text?.words?.map((w) => w.text).join(' '), 'SỬA CHỮ KARAOKE');

      const firstVid = Object.values(s2vProj.clips).find((c) => c.kind === 'video')!;
      const altAsset = Object.values(s2vProj.assets).find((a) => a.kind === 'video' && a.id !== firstVid.assetId);
      if (altAsset) {
        const swapRes = (await handler.handleRpc({
          jsonrpc: '2.0',
          id: 73,
          method: 'tools/call',
          params: {
            name: 'tcapcut_replace_clip_media',
            arguments: { projectId: s2vPayload.projectId, clipId: firstVid.id, assetId: altAsset.id },
          },
        })) as { isError?: boolean; content: Array<{ text: string }> };
        assert.ok(!swapRes.isError);
        assert.equal(db.getProject(s2vPayload.projectId)!.clips[firstVid.id]!.assetId, altAsset.id);
      }

      // Resources & Prompts
      const bkResource = (await handler.handleRpc({
        jsonrpc: '2.0',
        id: 8,
        method: 'resources/read',
        params: { uri: 'tcapcut://brand-kits' },
      })) as { contents: Array<{ text: string }> };
      assert.ok(JSON.parse(bkResource.contents[0].text).brandKits.length >= 4);

      const promptRes = (await handler.handleRpc({
        jsonrpc: '2.0',
        id: 9,
        method: 'prompts/get',
        params: { name: 'script_to_viral_short', arguments: { script: 'Hello world' } },
      })) as { messages: unknown[] };
      assert.equal(promptRes.messages.length, 1);

      // Regression: tcapcut_add_sticker_clip preserves imageFilename for animated CapCut GIF stickers
      const stickerSearch = (await handler.handleRpc({
        jsonrpc: '2.0',
        id: 90,
        method: 'tools/call',
        params: { name: 'tcapcut_search_presets', arguments: { catalog: 'stickers', query: 'CapCut', limit: 5 } },
      })) as { isError?: boolean; content: Array<{ text: string }> };
      assert.ok(!stickerSearch.isError);
      const gifStickerItem = (JSON.parse(stickerSearch.content[0].text) as { items: Array<{ id: string }> }).items[0];
      assert.ok(gifStickerItem);
      const addStkRes = (await handler.handleRpc({
        jsonrpc: '2.0',
        id: 91,
        method: 'tools/call',
        params: { name: 'tcapcut_add_sticker_clip', arguments: { projectId: 'p_mcp', presetId: gifStickerItem.id, startSec: 0, durationSec: 2 } },
      })) as { isError?: boolean; content: Array<{ text: string }> };
      assert.ok(!addStkRes.isError);
      const stkClipId = (JSON.parse(addStkRes.content[0].text) as { clipId: string }).clipId;
      assert.ok(db.getProject('p_mcp')?.clips[stkClipId]?.sticker?.imageFilename, 'Sticker clip must retain imageFilename');

      // v9.0 Tool: tcapcut_import_capcut_draft with Keyframe Bezier + Speed Ramp + Audio FX + Beats
      const importDraftRes = (await handler.handleRpc({
        jsonrpc: '2.0',
        id: 92,
        method: 'tools/call',
        params: {
          name: 'tcapcut_import_capcut_draft',
          arguments: {
            draftJson: {
              name: 'CapCut v9 Fidelity',
              canvas_config: { width: 1080, height: 1920, ratio: '9:16' },
              fps: 30,
              materials: {
                videos: [{ id: 'v1', path: '/tmp/sample.mp4', duration: 5_000_000, width: 1080, height: 1920, type: 'video' }],
                audios: [{ id: 'a1', path: '/tmp/bgm.mp3', duration: 5_000_000, name: 'Beat Track' }],
                speeds: [{ id: 'sp1', mode: 1, speed: 1.5, curve_infos: [{ position: 0, speed: 0.6 }, { position: 0.5, speed: 2.5 }, { position: 1, speed: 1.0 }] }],
                audio_effects: [{ id: 'ae1', name: 'Podcast Denoise', type: 'denoise' }],
                beats: [{ id: 'bt1', user_beats: [500_000, 1_000_000, 1_500_000] }],
              },
              tracks: [
                {
                  id: 'tr_v',
                  type: 'video',
                  segments: [
                    {
                      id: 'seg_v1',
                      material_id: 'v1',
                      target_timerange: { start: 0, duration: 4_000_000 },
                      source_timerange: { start: 0, duration: 4_000_000 },
                      extra_material_refs: ['sp1'],
                      common_keyframes: [
                        {
                          property_type: 'KFTypeScaleX',
                          keyframe_list: [
                            { time_offset: 0, values: [1.0], curveType: 'Bezier', left_control: { x: 0.25, y: 0.1 }, right_control: { x: 0.25, y: 1.0 } },
                            { time_offset: 2_000_000, values: [1.4], curveType: 'Line' },
                          ],
                        },
                      ],
                    },
                  ],
                },
                {
                  id: 'tr_a',
                  type: 'audio',
                  segments: [
                    {
                      id: 'seg_a1',
                      material_id: 'a1',
                      target_timerange: { start: 0, duration: 4_000_000 },
                      source_timerange: { start: 0, duration: 4_000_000 },
                      extra_material_refs: ['ae1', 'bt1'],
                    },
                  ],
                },
              ],
            },
          },
        },
      })) as { isError?: boolean; content: Array<{ text: string }> };
      assert.ok(!importDraftRes.isError, `tcapcut_import_capcut_draft failed: ${importDraftRes.content[0]?.text}`);
      const importedDraft = JSON.parse(importDraftRes.content[0].text) as {
        projectId: string;
        report: { keyframeCount: number; speedRampCount: number; audioEffectCount: number; beatMarkerCount: number };
      };
      assert.ok(importedDraft.report.keyframeCount >= 2);
      assert.ok(importedDraft.report.speedRampCount >= 1);
      assert.ok(importedDraft.report.audioEffectCount >= 1);
      assert.ok(importedDraft.report.beatMarkerCount >= 3);

      // v9.0 Tool: tcapcut_generate_ai_media (offline procedural image snapped to imported beat marker!)
      const brollRes = (await handler.handleRpc({
        jsonrpc: '2.0',
        id: 93,
        method: 'tools/call',
        params: {
          name: 'tcapcut_generate_ai_media',
          arguments: {
            projectId: importedDraft.projectId,
            provider: 'local-procedural',
            mediaType: 'image',
            prompt: 'Neon cyber skyline B-roll',
            startSec: 1.08,
            snapToBeat: true,
            insertToTimeline: true,
          },
        },
      })) as { isError?: boolean; content: Array<{ text: string }> };
      assert.ok(!brollRes.isError, `tcapcut_generate_ai_media failed: ${brollRes.content[0]?.text}`);
      const brollPayload = JSON.parse(brollRes.content[0].text) as { insertedClipId?: string; snappedTimeSec?: number };
      assert.ok(brollPayload.insertedClipId);
      assert.equal(brollPayload.snappedTimeSec, 1, 'Expected B-roll start time to snap to 1.0s beat marker');

      // v9.0 Tool: tcapcut_batch_factory (2-row CSV batch build + retention audit)
      const batchFactoryRes = (await handler.handleRpc({
        jsonrpc: '2.0',
        id: 94,
        method: 'tools/call',
        params: {
          name: 'tcapcut_batch_factory',
          arguments: {
            csvText:
              'projectName,scriptText,aspectRatio,generateVoiceover\n' +
              '"Batch Item 1","[Hook] Mở đầu siêu cuốn. [CTA] Đăng ký ngay!","9:16","false"\n' +
              '"Batch Item 2","[Hook] Bí quyết dựng video nhanh. [CTA] Thử liền tay!","9:16","false"',
            defaults: { autoAuditFix: true, autoExport: false },
          },
        },
      })) as { isError?: boolean; content: Array<{ text: string }> };
      assert.ok(!batchFactoryRes.isError, `tcapcut_batch_factory failed: ${batchFactoryRes.content[0]?.text}`);
      const batchReport = JSON.parse(batchFactoryRes.content[0].text) as { total: number; succeeded: number; failed: number };
      assert.equal(batchReport.total, 2);
      assert.equal(batchReport.succeeded, 2);
      assert.equal(batchReport.failed, 0);

      // v12.0 MCP tools smoke: voices catalog, favorites toggle/list, 7-act recap plan, archive zip
      const vsVoices = (await handler.handleRpc({
        jsonrpc: '2.0',
        id: 120,
        method: 'tools/call',
        params: { name: 'tcapcut_voice_studio_voices', arguments: { language: 'vi' } },
      })) as { isError?: boolean; content: Array<{ text: string }> };
      assert.ok(!vsVoices.isError, `tcapcut_voice_studio_voices failed: ${vsVoices.content[0]?.text}`);
      const vsData = JSON.parse(vsVoices.content[0].text) as { voiceCount: number };
      assert.ok(vsData.voiceCount >= 20);

      const favToggle = (await handler.handleRpc({
        jsonrpc: '2.0',
        id: 121,
        method: 'tools/call',
        params: { name: 'tcapcut_favorites_manage', arguments: { action: 'toggle', category: 'vfx', itemId: 'vfx_shake_1', label: 'Shake' } },
      })) as { isError?: boolean; content: Array<{ text: string }> };
      assert.ok(!favToggle.isError);
      assert.equal((JSON.parse(favToggle.content[0].text) as { favorited: boolean }).favorited, true);

      const recapPlan = (await handler.handleRpc({
        jsonrpc: '2.0',
        id: 122,
        method: 'tools/call',
        params: { name: 'tcapcut_ai_recap_plan', arguments: { projectId: 'p_mcp', mode: 'movie_recap' } },
      })) as { isError?: boolean; content: Array<{ text: string }> };
      assert.ok(!recapPlan.isError);
      assert.equal((JSON.parse(recapPlan.content[0].text) as { plan: { acts: unknown[] } }).plan.acts.length, 8);

      const zipExp = (await handler.handleRpc({
        jsonrpc: '2.0',
        id: 123,
        method: 'tools/call',
        params: { name: 'tcapcut_project_archive_zip', arguments: { action: 'export', projectId: 'p_mcp', includeMedia: false } },
      })) as { isError?: boolean; content: Array<{ text: string }> };
      assert.ok(!zipExp.isError);
      const zipExpData = JSON.parse(zipExp.content[0].text) as { outputPath: string; totalBytes: number };
      assert.ok(fs.existsSync(zipExpData.outputPath));
      assert.ok(zipExpData.totalBytes > 100);
    } finally {
      db.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
