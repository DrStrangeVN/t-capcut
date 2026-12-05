import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ProjectDatabase } from '@t-capcut/engine';
import { MCP_TOOLS, TCapCutMcpHandler } from '../index.js';

describe('@t-capcut/mcp', () => {
  it('handles MCP v7.0 initialize, 36 tools/list, resources, prompts, legacy aliases, and v7 super-workflow tools', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tcapcut-mcp-'));
    const db = new ProjectDatabase(path.join(tmpDir, 'tcapcut.sqlite'));
    db.createProject('p_mcp', 'MCP Demo');
    const handler = new TCapCutMcpHandler(db, tmpDir);

    try {
      const init = (await handler.handleRpc({ jsonrpc: '2.0', id: 1, method: 'initialize' })) as {
        serverInfo: { name: string; version: string };
      };
      assert.equal(init.serverInfo.name, 'tcapcut-mcp-server');
      assert.equal(init.serverInfo.version, '7.0.0');

      const listed = (await handler.handleRpc({ jsonrpc: '2.0', id: 2, method: 'tools/list' })) as {
        tools: typeof MCP_TOOLS;
      };
      assert.equal(listed.tools.length, 36);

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
    } finally {
      db.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
