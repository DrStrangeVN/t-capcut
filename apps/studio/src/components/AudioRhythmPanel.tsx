// language: TypeScript, file: apps/studio/src/components/AudioRhythmPanel.tsx, runtime: React / Vite, target: T-CapCut Studio v12
import React, { useMemo, useState } from 'react';
import { Activity, BookmarkPlus, Loader2, Sparkles } from 'lucide-react';
import { US_PER_SEC, type AudioRhythmDiagnosisReport, type Clip } from '@t-capcut/schema';
import { engineApi } from '../engine/api';
import { useEditorStore } from '../store/useEditorStore';

interface AudioRhythmPanelProps {
  clip: Clip;
}

export const AudioRhythmPanel: React.FC<AudioRhythmPanelProps> = ({ clip }) => {
  const project = useEditorStore((s) => s.project);
  const commitProject = useEditorStore((s) => s.commitProject);
  const setStatusMessage = useEditorStore((s) => s.setStatusMessage);
  const setErrorMessage = useEditorStore((s) => s.setErrorMessage);

  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<AudioRhythmDiagnosisReport | null>(null);
  const [cat, setCat] = useState<'all' | 'dynamics' | 'spectral' | 'rhythm' | 'vocal' | 'mastering'>('all');

  const filtered = useMemo(() => {
    if (!report) return [];
    return cat === 'all' ? report.formulas : report.formulas.filter((f) => f.category === cat);
  }, [report, cat]);

  const runDiagnosis = async () => {
    if (!project || busy) return;
    setBusy(true);
    try {
      const res = await engineApi.analyzeAudio22Rhythm({
        projectId: project.id,
        assetId: clip.assetId ?? undefined,
      });
      setReport(res.report);
      setStatusMessage(
        `22-Formula Rhythm DSP: Điểm ${res.report.overallScore}/100 (Hạng ${res.report.grade}) · ${res.report.estimatedBpm.toFixed(1)} BPM`
      );
    } catch (err) {
      setErrorMessage(`Lỗi phân tích 22 công thức nhịp: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  const applyBeatMarkers = async () => {
    if (!project || !report || report.beatTimesSec.length === 0) return;
    const next = structuredClone(project);
    const existing = next.markers ?? [];
    const offsetUs = clip.timelineStartUs;
    const newMarkers = report.beatTimesSec.slice(0, 64).map((sec, idx) => ({
      id: `beat22_${Date.now()}_${idx}`,
      timeUs: offsetUs + Math.round(sec * US_PER_SEC),
      label: `Beat #${idx + 1}`,
      color: '#22d3ee',
      kind: 'beat' as const,
    }));
    next.markers = [...existing, ...newMarkers];
    if (clip.assetId && next.assets[clip.assetId]) {
      next.assets[clip.assetId]!.beatsUs = report.beatTimesSec.map((s) => Math.round(s * US_PER_SEC));
    }
    await commitProject(`Áp dụng ${newMarkers.length} Beat Markers (22-Formula DSP)`, next);
    setStatusMessage(`Đã gắn ${newMarkers.length} mốc nhịp (${report.estimatedBpm.toFixed(0)} BPM) lên Timeline!`);
  };

  const statusColor = (st: 'optimal' | 'warn' | 'fix') =>
    st === 'optimal' ? 'var(--green)' : st === 'warn' ? 'var(--amber)' : 'var(--rose)';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ padding: 10, borderRadius: 12, background: 'var(--raised)', border: '1px solid var(--line)', display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ fontSize: 11.5, fontWeight: 650, display: 'flex', alignItems: 'center', gap: 6 }}>
          <Activity size={13} style={{ color: 'var(--cyan)' }} /> Chẩn Đoán 22 Công Thức Nhịp &amp; Audio DSP
        </div>
        <button className="glass-btn glass-btn-primary" style={{ justifyContent: 'center', fontSize: 11 }} disabled={busy} onClick={() => void runDiagnosis()}>
          {busy ? <Loader2 size={12} className="spin" /> : <Sparkles size={12} />}
          {busy ? 'Đang quét PCM Stereo 16kHz...' : 'Quét 22 Công Thức DSP'}
        </button>

        {report && (
          <>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '52px 1fr auto',
                gap: 8,
                alignItems: 'center',
                padding: 8,
                borderRadius: 10,
                background: 'rgba(34,211,238,0.08)',
                border: '1px solid rgba(34,211,238,0.25)',
              }}
            >
              <div
                className="mono"
                style={{
                  width: 46,
                  height: 46,
                  borderRadius: 10,
                  background: 'var(--panel)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: 20,
                  fontWeight: 800,
                  color: report.grade === 'S' || report.grade === 'A' ? 'var(--green)' : 'var(--amber)',
                }}
              >
                {report.grade}
              </div>
              <div>
                <div style={{ fontSize: 12, fontWeight: 700 }}>Điểm {report.overallScore}/100</div>
                <div className="mono" style={{ fontSize: 10, color: 'var(--muted)' }}>
                  {report.estimatedBpm.toFixed(1)} BPM · {report.beatTimesSec.length} beats · {report.durationSec.toFixed(1)}s
                </div>
              </div>
              <button
                className="glass-btn"
                style={{ fontSize: 10, padding: '4px 7px' }}
                disabled={report.beatTimesSec.length === 0}
                onClick={() => void applyBeatMarkers()}
                title="Gắn Beat Markers lên Timeline"
              >
                <BookmarkPlus size={11} /> Beats
              </button>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
              {(['all', 'dynamics', 'spectral', 'rhythm', 'vocal', 'mastering'] as const).map((c) => (
                <button
                  key={c}
                  className={`glass-btn ${cat === c ? 'glass-btn-active' : ''}`}
                  style={{ fontSize: 9.5, padding: '2px 7px' }}
                  onClick={() => setCat(c)}
                >
                  {c}
                </button>
              ))}
            </div>

            <div className="glass-scroll" style={{ maxHeight: 340, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 5 }}>
              {filtered.map((m) => (
                <div
                  key={m.id}
                  style={{
                    padding: '6px 8px',
                    borderRadius: 8,
                    background: 'var(--panel)',
                    border: '1px solid var(--line)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 2,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 10.5 }}>
                    <span style={{ fontWeight: 600 }}>
                      #{m.index} {m.name}
                    </span>
                    <span className="mono" style={{ color: statusColor(m.status), fontWeight: 700 }}>
                      {m.value} {m.unit} ({m.score})
                    </span>
                  </div>
                  <div style={{ fontSize: 9.5, color: 'var(--muted)' }}>{m.recommendation}</div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
};
