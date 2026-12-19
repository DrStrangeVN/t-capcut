import React, { useEffect, useState } from 'react';
import { CAPCUT_FONTS_CATALOG } from '@t-capcut/presets/core';
import { engineApi, presetFontUrl } from './engine/api';
import { runWysiwygClientExport } from './engine/WysiwygExporter';
import type { LoadedLutTextureLike } from './engine/wysiwyg-helpers';

/**
 * Headless WYSIWYG Renderer mounted when URL has `?headlessRender=1&projectId=...&jobId=...`.
 * Invoked by MCP `tcapcut_render_project` via headless Chromium to guarantee 100% WebGL2 + Canvas2D parity.
 */
export const HeadlessRenderer: React.FC = () => {
  const [status, setStatus] = useState('Initializing headless WYSIWYG renderer...');

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const projectId = params.get('projectId') || '';
    const jobId = params.get('jobId') || '';
    const token = params.get('token') || '';
    const codec = (params.get('codec') as 'h264' | 'hevc' | 'prores') || 'h264';
    const tenBitHevc = params.get('tenBitHevc') === '1';
    const fps = Number(params.get('fps')) || 30;
    const reqWidth = Number(params.get('width')) || 0;
    const reqHeight = Number(params.get('height')) || 0;
    const preferWebCodecs = params.get('preferWebCodecs') !== '0';
    const burnSubtitles = params.get('burnSubtitles') !== '0';
    const loudnorm = params.get('loudnorm') !== '0';
    const rangeStartUs = params.get('rangeStartUs') ? Number(params.get('rangeStartUs')) : null;
    const rangeEndUs = params.get('rangeEndUs') ? Number(params.get('rangeEndUs')) : null;

    if (token) {
      (window as unknown as { __TCAPCUT_TOKEN__?: string }).__TCAPCUT_TOKEN__ = token;
    }

    // Inject embedded CapCut fonts so Canvas2D WordArt/Karaoke renders identically to Studio
    const styleEl = document.createElement('style');
    styleEl.textContent = CAPCUT_FONTS_CATALOG.map(
      (f) =>
        `@font-face { font-family: "${f.family.replace(/"/g, '\\"')}"; src: url("${presetFontUrl(f.filename)}") format("${f.format}"); font-display: block; }`
    ).join('\n');
    document.head.appendChild(styleEl);

    void (async () => {
      try {
        if (!projectId || !jobId) throw new Error('Missing projectId or jobId query params');
        setStatus(`Loading project ${projectId}...`);
        const { project } = await engineApi.getProject(projectId);

        // Preload any referenced 3D LUTs on clips
        const lutIds = new Set<string>();
        Object.values(project.clips).forEach((c) => {
          if (c.colorGrade?.lutId) lutIds.add(c.colorGrade.lutId);
        });
        const loadedLuts: Record<string, LoadedLutTextureLike> = {};
        await Promise.all(
          Array.from(lutIds).map(async (lid) => {
            try {
              const res = await engineApi.getLut(lid).catch(() => engineApi.getBuiltinLut(lid));
              loadedLuts[lid] = {
                id: res.id,
                title: res.title,
                size: res.size,
                data: new Float32Array(res.data),
              };
            } catch {
              // ignore unavailable lut
            }
          })
        );

        setStatus(`Rendering WYSIWYG frames for ${project.name}...`);
        const result = await runWysiwygClientExport(project, {
          codec,
          tenBitHevc,
          width: reqWidth > 0 ? reqWidth : undefined,
          height: reqHeight > 0 ? reqHeight : undefined,
          fps,
          burnSubtitles,
          loudnorm,
          rangeStartUs,
          rangeEndUs,
          existingJobId: jobId,
          preferWebCodecs,
          loadedLuts,
          onJobCreated: () => {},
          onProgress: (pct, spd) => setStatus(`Rendering ${pct}% (${spd})`),
          shouldCancel: () => false,
        });

        setStatus(`DONE: ${result.outputPath}`);
        (window as unknown as { __TCAPCUT_HEADLESS_DONE__?: unknown }).__TCAPCUT_HEADLESS_DONE__ = {
          ok: true,
          result,
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setStatus(`ERROR: ${msg}`);
        (window as unknown as { __TCAPCUT_HEADLESS_DONE__?: unknown }).__TCAPCUT_HEADLESS_DONE__ = {
          ok: false,
          error: msg,
        };
        if (jobId) {
          await engineApi.cancelExport(jobId, msg).catch(() => {});
        }
      }
    })();

    return () => {
      styleEl.remove();
    };
  }, []);

  return (
    <div style={{ padding: 24, fontFamily: 'monospace', color: '#e2e8f0', background: '#090d16', minHeight: '100vh' }}>
      <h3>T-CapCut Headless WYSIWYG Renderer</h3>
      <p id="headless-status">{status}</p>
    </div>
  );
};

export default HeadlessRenderer;
