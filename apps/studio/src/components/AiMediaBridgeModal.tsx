import React, { useEffect, useState } from 'react';
import { CheckCircle2, Film, Image as ImageIcon, Sparkles, Wand2, X } from 'lucide-react';
import { US_PER_SEC } from '@t-capcut/schema';
import { engineApi } from '../engine/api';
import { playbackClock } from '../engine/PlaybackClock';
import { useEditorStore } from '../store/useEditorStore';

interface ProviderInfo {
  id: string;
  name: string;
  supports: Array<'image' | 'video'>;
  requiresApiKey: boolean;
  defaultEndpoint: string;
  available: boolean;
  note: string;
}

export const AiMediaBridgeModal: React.FC = () => {
  const open = useEditorStore((s) => s.aiMediaBridgeOpen);
  const setOpen = useEditorStore((s) => s.setAiMediaBridgeOpen);
  const project = useEditorStore((s) => s.project);
  const playheadUs = useEditorStore((s) => s.playheadUs);
  const selectProject = useEditorStore((s) => s.selectProject);
  const setStatusMessage = useEditorStore((s) => s.setStatusMessage);
  const setErrorMessage = useEditorStore((s) => s.setErrorMessage);

  const [providers, setProviders] = useState<ProviderInfo[]>([]);
  const [provider, setProvider] = useState<string>('local-procedural');
  const [mediaType, setMediaType] = useState<'image' | 'video'>('video');
  const [prompt, setPrompt] = useState<string>('Cinematic neon Tokyo street at night, shallow depth of field, rain reflections, 4k');
  const [negativePrompt, setNegativePrompt] = useState<string>('blurry, low quality, watermark, text');
  const [durationSec, setDurationSec] = useState<number>(4);
  const [snapToBeat, setSnapToBeat] = useState<boolean>(true);
  const [insertToTimeline, setInsertToTimeline] = useState<boolean>(true);
  const [apiKey, setApiKey] = useState<string>(() => localStorage.getItem('tcapcut_ai_media_key') || '');
  const [endpoint, setEndpoint] = useState<string>(() => localStorage.getItem('tcapcut_comfy_endpoint') || 'http://127.0.0.1:8188');
  const [model, setModel] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const [lastResult, setLastResult] = useState<{
    name: string;
    providerUsed: string;
    mediaType: string;
    snappedTimeUs?: number;
    insertedClipId?: string;
  } | null>(null);

  useEffect(() => {
    if (!open) return;
    void engineApi
      .listAiMediaProviders()
      .then((res) => {
        setProviders(res.providers);
        const comfy = res.providers.find((p) => p.id === 'comfyui' && p.available);
        if (comfy) setProvider('comfyui');
      })
      .catch(() => {});
  }, [open]);

  if (!open) return null;

  const selectedMeta = providers.find((p) => p.id === provider);

  const handleGenerate = async () => {
    if (!prompt.trim()) return;
    setBusy(true);
    setLastResult(null);
    try {
      if (apiKey.trim()) localStorage.setItem('tcapcut_ai_media_key', apiKey.trim());
      if (provider === 'comfyui' && endpoint.trim()) localStorage.setItem('tcapcut_comfy_endpoint', endpoint.trim());
      const liveStartUs = playbackClock.getTimeUs() || playheadUs;
      const ratio = project?.settings.aspectRatio && project.settings.aspectRatio !== 'custom'
        ? project.settings.aspectRatio
        : '9:16';
      const effectiveEndpoint =
        provider === 'comfyui'
          ? endpoint.trim() || undefined
          : provider === 'flux' && endpoint.trim() && endpoint.trim() !== 'http://127.0.0.1:8188'
            ? endpoint.trim()
            : undefined;
      const res = await engineApi.generateAiBroll({
        projectId: project?.id,
        provider,
        mediaType,
        prompt: prompt.trim(),
        negativePrompt: negativePrompt.trim() || undefined,
        aspectRatio: ratio,
        durationSec,
        startUs: liveStartUs,
        snapToBeat,
        insertToTimeline,
        apiKey: apiKey.trim() || undefined,
        endpoint: effectiveEndpoint,
        model: model.trim() || undefined,
      });
      if (res.project) {
        await selectProject(res.project.id);
      }
      setLastResult({
        name: res.asset.name,
        providerUsed: res.providerUsed,
        mediaType: res.mediaType,
        snappedTimeUs: res.snappedTimeUs,
        insertedClipId: res.insertedClipId,
      });
      setStatusMessage(
        `Đã sinh B-Roll "${res.asset.name}" (${res.providerUsed})${
          res.insertedClipId ? ` và thả lên track B-Roll tại ${((res.snappedTimeUs ?? playheadUs) / US_PER_SEC).toFixed(2)}s!` : '!'
        }`
      );
    } catch (err) {
      setErrorMessage(`Lỗi sinh B-Roll AI: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="v7-modal-backdrop" onClick={() => setOpen(false)}>
      <div
        className="liquid-glass-modal"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 'min(820px, 94vw)',
          maxHeight: '88vh',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        <div style={{ padding: '14px 18px', borderBottom: '1px solid var(--line)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
            <Wand2 size={18} color="var(--indigo)" />
            <div>
              <div style={{ fontSize: 15, fontWeight: 700 }}>Generative B-Roll &amp; AI Media Bridge (BYOK + Local ComfyUI)</div>
              <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                Sinh ảnh/video B-Roll qua Gemini Veo / Imagen 3, Kling, Runway, Flux hoặc ComfyUI Local rồi thả thẳng vào đúng nhịp beat Timeline
              </div>
            </div>
          </div>
          <button className="glass-btn" style={{ padding: 6 }} onClick={() => setOpen(false)}>
            <X size={15} />
          </button>
        </div>

        <div className="glass-scroll" style={{ flex: 1, overflowY: 'auto', padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div>
            <div style={{ fontSize: 11.5, fontWeight: 700, marginBottom: 6 }}>Chọn Nhà Cung Cấp Sinh Media (Provider)</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 7 }}>
              {(providers.length > 0
                ? providers
                : [
                    { id: 'comfyui', name: 'ComfyUI Local', supports: ['image', 'video'] as Array<'image' | 'video'>, requiresApiKey: false, defaultEndpoint: 'http://127.0.0.1:8188', available: false, note: 'Local Flux/SDXL/AnimateDiff' },
                    { id: 'gemini-veo', name: 'Gemini Veo / Imagen 3', supports: ['image', 'video'] as Array<'image' | 'video'>, requiresApiKey: true, defaultEndpoint: '', available: true, note: 'BYOK Gemini API Key' },
                    { id: 'kling', name: 'Kling AI Video', supports: ['video'] as Array<'image' | 'video'>, requiresApiKey: true, defaultEndpoint: '', available: true, note: 'BYOK Kling API Key' },
                    { id: 'runway', name: 'Runway Gen-4', supports: ['video'] as Array<'image' | 'video'>, requiresApiKey: true, defaultEndpoint: '', available: true, note: 'BYOK Runway API Key' },
                    { id: 'flux', name: 'Flux / OpenAI Image', supports: ['image'] as Array<'image' | 'video'>, requiresApiKey: true, defaultEndpoint: '', available: true, note: 'BYOK BFL / OpenAI Key' },
                    { id: 'local-procedural', name: 'Offline Motion B-Roll', supports: ['image', 'video'] as Array<'image' | 'video'>, requiresApiKey: false, defaultEndpoint: '', available: true, note: 'Không cần Internet / API Key' },
                  ]
              ).map((p) => (
                <button
                  key={p.id}
                  onClick={() => {
                    setProvider(p.id);
                    if (!p.supports.includes(mediaType)) {
                      setMediaType(p.supports[0] ?? 'image');
                    }
                  }}
                  style={{
                    textAlign: 'left',
                    padding: 9,
                    borderRadius: 11,
                    cursor: 'pointer',
                    background: provider === p.id ? 'var(--indigo-s)' : 'var(--raised)',
                    border: provider === p.id ? '1.5px solid var(--indigo)' : '1px solid var(--line)',
                    color: 'var(--text)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 3,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11.5, fontWeight: 700 }}>
                    <span>{p.name}</span>
                    <span style={{ fontSize: 9, fontWeight: 700, color: p.available ? 'var(--green)' : 'var(--amber)' }}>
                      {p.id === 'comfyui' ? (p.available ? '● ONLINE' : '○ LOCAL') : p.requiresApiKey ? 'BYOK' : 'READY'}
                    </span>
                  </div>
                  <div style={{ fontSize: 9.5, color: 'var(--text-secondary)' }}>{p.note}</div>
                </button>
              ))}
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>
            <div>
              <label style={{ fontSize: 10.5, color: 'var(--text-secondary)' }}>Loại B-Roll</label>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5, marginTop: 3 }}>
                <button
                  className={`glass-btn ${mediaType === 'video' ? 'glass-btn-active' : ''}`}
                  style={{ fontSize: 11, justifyContent: 'center' }}
                  disabled={selectedMeta && !selectedMeta.supports.includes('video')}
                  onClick={() => setMediaType('video')}
                >
                  <Film size={12} /> Video
                </button>
                <button
                  className={`glass-btn ${mediaType === 'image' ? 'glass-btn-active' : ''}`}
                  style={{ fontSize: 11, justifyContent: 'center' }}
                  disabled={selectedMeta && !selectedMeta.supports.includes('image')}
                  onClick={() => setMediaType('image')}
                >
                  <ImageIcon size={12} /> Ảnh
                </button>
              </div>
            </div>
            <div>
              <label style={{ fontSize: 10.5, color: 'var(--text-secondary)' }}>Thời lượng (giây)</label>
              <input type="number" className="glass-input" style={{ marginTop: 3 }} min={2} max={12} value={durationSec} onChange={(e) => setDurationSec(Number(e.target.value) || 4)} />
            </div>
            <div>
              <label style={{ fontSize: 10.5, color: 'var(--text-secondary)' }}>Model (tùy chọn)</label>
              <input className="glass-input" style={{ marginTop: 3 }} placeholder="Mặc định theo provider" value={model} onChange={(e) => setModel(e.target.value)} />
            </div>
          </div>

          {(provider === 'comfyui' || provider === 'flux') && (
            <div>
              <label style={{ fontSize: 10.5, color: 'var(--text-secondary)' }}>
                {provider === 'comfyui' ? 'ComfyUI Endpoint (Local)' : 'Custom Image API Endpoint (BFL / OpenAI, để trống để tự chọn)'}
              </label>
              <input
                className="glass-input"
                style={{ marginTop: 3 }}
                value={provider === 'comfyui' ? endpoint : endpoint === 'http://127.0.0.1:8188' ? '' : endpoint}
                onChange={(e) => setEndpoint(e.target.value)}
                placeholder={provider === 'comfyui' ? 'http://127.0.0.1:8188' : 'https://api.bfl.ai/v1 hoặc https://api.openai.com/v1'}
              />
            </div>
          )}

          {selectedMeta?.requiresApiKey && (
            <div>
              <label style={{ fontSize: 10.5, color: 'var(--text-secondary)' }}>BYOK API Key cho {selectedMeta.name}</label>
              <input
                type="password"
                className="glass-input"
                style={{ marginTop: 3 }}
                placeholder="Dán API Key (lưu cục bộ trên máy này)..."
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
              />
            </div>
          )}

          <div>
            <label style={{ fontSize: 10.5, color: 'var(--text-secondary)' }}>Mô tả cảnh B-Roll (Prompt)</label>
            <textarea className="glass-textarea" rows={3} style={{ marginTop: 3 }} value={prompt} onChange={(e) => setPrompt(e.target.value)} />
          </div>

          <div>
            <label style={{ fontSize: 10.5, color: 'var(--text-secondary)' }}>Negative Prompt (tránh chi tiết thừa)</label>
            <input className="glass-input" style={{ marginTop: 3 }} value={negativePrompt} onChange={(e) => setNegativePrompt(e.target.value)} />
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, alignItems: 'center', fontSize: 11.5 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <input type="checkbox" checked={insertToTimeline} onChange={(e) => setInsertToTimeline(e.target.checked)} />
              Tự thả thẳng lên Track B-Roll tại Playhead ({(playheadUs / US_PER_SEC).toFixed(2)}s)
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <input type="checkbox" checked={snapToBeat} onChange={(e) => setSnapToBeat(e.target.checked)} disabled={!insertToTimeline} />
              Khớp nhịp Beat Marker gần nhất (Snap-to-Beat)
            </label>
          </div>

          {lastResult && (
            <div className="v7-card" style={{ padding: 10, borderColor: 'var(--green)', background: 'var(--green-s)', display: 'flex', alignItems: 'center', gap: 8, fontSize: 11.5 }}>
              <CheckCircle2 size={15} color="var(--green)" />
              <div>
                Đã tạo <strong>{lastResult.name}</strong> ({lastResult.providerUsed} · {lastResult.mediaType})
                {lastResult.insertedClipId && ` — đã chèn lên Timeline tại ${((lastResult.snappedTimeUs ?? 0) / US_PER_SEC).toFixed(2)}s.`}
              </div>
            </div>
          )}
        </div>

        <div style={{ padding: '12px 18px', borderTop: '1px solid var(--line)', display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button className="glass-btn" onClick={() => setOpen(false)}>Đóng</button>
          <button className="glass-btn glass-btn-primary" disabled={busy || !prompt.trim()} onClick={() => void handleGenerate()}>
            <Sparkles size={13} /> {busy ? 'Đang sinh B-Roll AI...' : 'Sinh & Chèn Vào Timeline'}
          </button>
        </div>
      </div>
    </div>
  );
};
