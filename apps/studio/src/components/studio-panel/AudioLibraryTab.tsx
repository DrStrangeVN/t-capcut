import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AudioWaveform,
  Download,
  FolderOpen,
  Globe,
  Mic,
  Music,
  Pause,
  Play,
  Plus,
  Scissors,
  Search,
  Sparkles,
} from 'lucide-react';
import type { Clip, MediaAsset } from '@t-capcut/schema';
import {
  AUDIO_MUSIC_CATALOG,
  AUDIO_MUSIC_CATEGORIES,
  AUDIO_SFX_CATALOG,
  AUDIO_SFX_CATEGORIES,
} from '@t-capcut/presets/core';
import { engineApi, presetAudioStreamUrl } from '../../engine/api';
import { useEditorStore } from '../../store/useEditorStore';
import { VoiceoverRecorder } from '../VoiceoverRecorder';
import { FavoriteButton, catPillStyle, matchesPresetSearch } from './StudioPanelShared';

interface AudioLibraryTabProps {
  activeAsset: MediaAsset | null;
  selectedClip: Clip | null;
  q: string;
  onlyFavorites: boolean;
}

interface TtsVoiceOption {
  id: string;
  name: string;
  language: 'vi' | 'en';
  gender: 'female' | 'male';
  provider: string;
  style?: string;
}

interface RoyaltyFreeItem {
  id: string;
  title: string;
  artist: string;
  source: string;
  license: string;
  durationSec: number;
  previewUrl: string;
  downloadUrl: string;
  tags: string[];
  kind: 'music' | 'sfx';
}

export const AudioLibraryTab: React.FC<AudioLibraryTabProps> = ({
  activeAsset,
  selectedClip,
  q,
  onlyFavorites,
}) => {
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const [audioSubTab, setAudioSubTab] = useState<'music' | 'sfx' | 'royalty' | 'record' | 'extract' | 'tts'>('music');
  const [audioCat, setAudioCat] = useState<string>('all');
  const [playingAudioId, setPlayingAudioId] = useState<string | null>(null);

  // Neural TTS state
  const [ttsText, setTtsText] = useState('');
  const [ttsProvider, setTtsProvider] = useState<string>('edge-tts');
  const [ttsLang, setTtsLang] = useState<'vi' | 'en'>('vi');
  const [ttsVoice, setTtsVoice] = useState<string>('vi-VN-HoaiMyNeural');
  const [ttsRate, setTtsRate] = useState<string>('+0%');
  const [ttsApiKey, setTtsApiKey] = useState<string>(() => localStorage.getItem('tcapcut_tts_api_key') || '');
  const [ttsVoices, setTtsVoices] = useState<TtsVoiceOption[]>([]);
  const [ttsCaps, setTtsCaps] = useState<{ edgeTtsBuiltIn: boolean; kokoroCli: string | null; f5TtsCli: string | null; macOsSay: boolean } | null>(null);

  // Royalty-free search & local audio folder import state
  const [rfQuery, setRfQuery] = useState('lofi chill beat');
  const [rfProvider, setRfProvider] = useState<'openverse' | 'pixabay' | 'freesound'>('openverse');
  const [rfKind, setRfKind] = useState<'music' | 'sfx'>('music');
  const [rfApiKey, setRfApiKey] = useState<string>(() => localStorage.getItem('tcapcut_rf_audio_key') || '');
  const [rfResults, setRfResults] = useState<RoyaltyFreeItem[]>([]);
  const [rfLoading, setRfLoading] = useState(false);
  const [folderPath, setFolderPath] = useState('');
  const [folderImporting, setFolderImporting] = useState(false);

  const project = useEditorStore((s) => s.project);
  const commitProject = useEditorStore((s) => s.commitProject);
  const favoritePresetIds = useEditorStore((s) => s.favoritePresetIds);
  const toggleFavoritePreset = useEditorStore((s) => s.toggleFavoritePreset);
  const addBuiltinAudioToTimeline = useEditorStore((s) => s.addBuiltinAudioToTimeline);
  const addAssetToTimeline = useEditorStore((s) => s.addAssetToTimeline);
  const detachAudioFromClip = useEditorStore((s) => s.detachAudioFromClip);
  const runAiTask = useEditorStore((s) => s.runAiTask);
  const smartRemixSelectedMusic = useEditorStore((s) => s.smartRemixSelectedMusic);
  const generateAiVoiceover = useEditorStore((s) => s.generateAiVoiceover);
  const setStatusMessage = useEditorStore((s) => s.setStatusMessage);
  const setErrorMessage = useEditorStore((s) => s.setErrorMessage);

  const stopPreviewAudio = (audio: HTMLAudioElement | null) => {
    if (!audio) return;
    audio.onended = null;
    audio.onerror = null;
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
  };

  useEffect(() => {
    return () => {
      stopPreviewAudio(previewAudioRef.current);
      previewAudioRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (audioSubTab !== 'tts' || ttsVoices.length > 0) return;
    void engineApi
      .listTtsVoices()
      .then((res) => {
        setTtsVoices(res.voices);
        setTtsCaps(res.capabilities);
      })
      .catch(() => {});
  }, [audioSubTab, ttsVoices.length]);

  const toggleAudioPreview = (id: string, urlOrFilename: string, isRawUrl = false) => {
    const existing = previewAudioRef.current;
    if (playingAudioId === id && existing) {
      stopPreviewAudio(existing);
      previewAudioRef.current = null;
      setPlayingAudioId(null);
      return;
    }
    if (existing) {
      stopPreviewAudio(existing);
      previewAudioRef.current = null;
    }
    const streamUrl = isRawUrl ? urlOrFilename : presetAudioStreamUrl(urlOrFilename);
    const audio = new Audio();
    audio.preload = 'auto';
    audio.src = streamUrl;
    audio.onended = () => {
      if (previewAudioRef.current === audio) setPlayingAudioId(null);
    };
    audio.onerror = () => {
      if (previewAudioRef.current !== audio) return;
      const code = audio.error?.code;
      setPlayingAudioId(null);
      setErrorMessage(`Không phát được âm thanh: ${urlOrFilename}${code ? ` (mã ${code})` : ''}`);
    };
    previewAudioRef.current = audio;
    setPlayingAudioId(id);
    void audio.play().catch((err) => {
      if (previewAudioRef.current !== audio) return;
      setPlayingAudioId(null);
      if (err instanceof Error && err.name !== 'AbortError') {
        setErrorMessage(`Không phát được âm thanh: ${urlOrFilename} (${err.message})`);
      }
    });
  };

  const filteredMusic = useMemo(
    () => AUDIO_MUSIC_CATALOG.filter((m) => (audioCat === 'all' || m.category === audioCat) && matchesPresetSearch(m.id, m.name, m.desc, q, onlyFavorites, favoritePresetIds)),
    [audioCat, q, onlyFavorites, favoritePresetIds]
  );
  const filteredSfx = useMemo(
    () => AUDIO_SFX_CATALOG.filter((s) => (audioCat === 'all' || s.category === audioCat) && matchesPresetSearch(s.id, s.name, s.desc, q, onlyFavorites, favoritePresetIds)),
    [audioCat, q, onlyFavorites, favoritePresetIds]
  );

  const handleSearchRoyaltyFree = async () => {
    if (!rfQuery.trim()) return;
    setRfLoading(true);
    try {
      if (rfApiKey.trim()) localStorage.setItem('tcapcut_rf_audio_key', rfApiKey.trim());
      const res = await engineApi.searchRoyaltyFreeAudio({
        query: rfQuery.trim(),
        kind: rfKind,
        provider: rfProvider,
        apiKey: rfApiKey.trim() || undefined,
        limit: 12,
      });
      setRfResults(res.items);
      setStatusMessage(`Tìm thấy ${res.items.length} bản ${rfKind === 'music' ? 'nhạc' : 'SFX'} từ ${res.provider}`);
    } catch (err) {
      setErrorMessage(`Lỗi tìm nhạc bản quyền mở: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setRfLoading(false);
    }
  };

  const handleDownloadRoyaltyItem = async (item: RoyaltyFreeItem) => {
    try {
      setStatusMessage(`Đang tải "${item.title}" về thư viện...`);
      const res = await engineApi.downloadRemoteAudio({
        url: item.downloadUrl || item.previewUrl,
        title: item.title,
        detectBeatsGrid: item.kind === 'music',
      });
      await addAssetToTimeline(res.asset);
      setStatusMessage(`Đã tải & chèn "${res.asset.name}" lên Timeline!`);
    } catch (err) {
      setErrorMessage(`Lỗi tải nhạc: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleImportFolder = async () => {
    if (!folderPath.trim()) return;
    setFolderImporting(true);
    try {
      const res = await engineApi.importAudioFolder(folderPath.trim(), 20, true);
      if (res.imported.length > 0 && project) {
        const next = JSON.parse(JSON.stringify(project)) as typeof project;
        for (const a of res.imported) {
          next.assets[a.id] = a;
        }
        await commitProject(`Nhập thư mục nhạc (${res.imported.length} file)`, next);
        await addAssetToTimeline(res.imported[0]!);
      } else if (res.imported.length > 0) {
        await addAssetToTimeline(res.imported[0]!);
      }
      setStatusMessage(`Đã nhập ${res.imported.length} file nhạc vào dự án (bỏ qua ${res.skipped}).`);
    } catch (err) {
      setErrorMessage(`Lỗi nhập thư mục nhạc: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setFolderImporting(false);
    }
  };

  const visibleTtsVoices = useMemo(() => {
    const filtered = ttsVoices.filter((v) => v.provider === ttsProvider);
    if (filtered.length > 0) return filtered;
    return [
      { id: 'vi-VN-HoaiMyNeural', name: 'Hoài My (Nữ Việt - Tự nhiên)', language: 'vi' as const, gender: 'female' as const, provider: 'edge-tts' },
      { id: 'vi-VN-NamMinhNeural', name: 'Nam Minh (Nam Việt - Tin tức)', language: 'vi' as const, gender: 'male' as const, provider: 'edge-tts' },
      { id: 'en-US-AriaNeural', name: 'Aria (US Female)', language: 'en' as const, gender: 'female' as const, provider: 'edge-tts' },
      { id: 'en-US-AndrewMultilingualNeural', name: 'Andrew Multilingual (US Male)', language: 'en' as const, gender: 'male' as const, provider: 'edge-tts' },
    ];
  }, [ttsVoices, ttsProvider]);

  return (
    <>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 3 }}>
        {(
          [
            { id: 'music', label: 'Nhạc' },
            { id: 'sfx', label: 'SFX' },
            { id: 'royalty', label: 'Kho Thật' },
            { id: 'tts', label: 'Neural TTS' },
            { id: 'record', label: 'Thu âm' },
            { id: 'extract', label: 'Tách âm' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            className={`glass-btn ${audioSubTab === tab.id ? 'glass-btn-active' : ''}`}
            style={{ fontSize: 10, padding: '5px 3px', justifyContent: 'center' }}
            onClick={() => {
              setAudioSubTab(tab.id);
              if (tab.id === 'music' || tab.id === 'sfx') setAudioCat('all');
            }}
          >
            {tab.id === 'record' && <Mic size={10} />}
            {tab.id === 'royalty' && <Globe size={10} />}
            {tab.label}
          </button>
        ))}
      </div>

      {audioSubTab === 'record' ? (
        <VoiceoverRecorder />
      ) : audioSubTab === 'extract' ? (
        <div style={{ padding: 10, borderRadius: 12, background: 'var(--raised)', border: '1px solid var(--line2)', display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--cyan)' }}>Tách &amp; Xử Lý Âm Thanh Từ Video</div>
          <button className="glass-btn glass-btn-primary" disabled={!selectedClip} onClick={() => selectedClip && void detachAudioFromClip(selectedClip.id)}>
            <Scissors size={12} /> Tách Âm Thanh (Detach Audio) Clip Đang Chọn
          </button>
          <button className="glass-btn" disabled={!activeAsset} onClick={() => activeAsset && void runAiTask(activeAsset.id, 'stem-separate')}>
            <Music size={12} color="#34d399" /> Tách Riêng Vocals &amp; Beat Nhạc (AI Stems)
          </button>
          <button className="glass-btn" disabled={!activeAsset} onClick={() => activeAsset && void runAiTask(activeAsset.id, 'beats')}>
            <AudioWaveform size={12} color="#fbbf24" /> Bắt Nhịp Beat Markers Tự Động
          </button>
          <button className="glass-btn" style={{ fontSize: 11 }} onClick={() => void smartRemixSelectedMusic()}>
            <Sparkles size={12} color="#34d399" /> Smart Music Remix (Tự khớp Video + Outro)
          </button>
        </div>
      ) : audioSubTab === 'royalty' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ padding: 10, borderRadius: 12, background: 'var(--raised)', border: '1px solid var(--line2)', display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--green)', display: 'flex', alignItems: 'center', gap: 5 }}>
              <Globe size={12} /> Kho Nhạc &amp; SFX Thật (Royalty-Free)
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5 }}>
              <select className="glass-select" style={{ fontSize: 10.5 }} value={rfProvider} onChange={(e) => setRfProvider(e.target.value as 'openverse' | 'pixabay' | 'freesound')}>
                <option value="openverse">Openverse CC0 (Free)</option>
                <option value="pixabay">Pixabay (BYOK Key)</option>
                <option value="freesound">Freesound (BYOK Key)</option>
              </select>
              <select className="glass-select" style={{ fontSize: 10.5 }} value={rfKind} onChange={(e) => setRfKind(e.target.value as 'music' | 'sfx')}>
                <option value="music">Nhạc Nền (Music)</option>
                <option value="sfx">Hiệu Ứng (SFX)</option>
              </select>
            </div>
            {rfProvider !== 'openverse' && (
              <input
                type="password"
                className="glass-input"
                style={{ fontSize: 10.5 }}
                placeholder={`API Key cho ${rfProvider}...`}
                value={rfApiKey}
                onChange={(e) => setRfApiKey(e.target.value)}
              />
            )}
            <div style={{ display: 'flex', gap: 5 }}>
              <input
                className="glass-input"
                style={{ fontSize: 11 }}
                placeholder="Tìm nhạc: lofi, cinematic, whoosh..."
                value={rfQuery}
                onChange={(e) => setRfQuery(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && void handleSearchRoyaltyFree()}
              />
              <button className="glass-btn glass-btn-primary" style={{ fontSize: 11 }} disabled={rfLoading} onClick={() => void handleSearchRoyaltyFree()}>
                <Search size={12} />
              </button>
            </div>
            {rfResults.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5, maxHeight: 240, overflowY: 'auto' }}>
                {rfResults.map((it) => {
                  const isPlaying = playingAudioId === it.id;
                  return (
                    <div key={it.id} style={{ padding: 7, borderRadius: 9, background: 'var(--raised)', border: '1px solid var(--line)', display: 'flex', alignItems: 'center', gap: 6 }}>
                      {it.previewUrl && (
                        <button className="glass-btn" style={{ padding: '4px 6px' }} onClick={() => toggleAudioPreview(it.id, it.previewUrl, true)}>
                          {isPlaying ? <Pause size={11} color="var(--green)" /> : <Play size={11} color="var(--cyan)" />}
                        </button>
                      )}
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 11, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{it.title}</div>
                        <div style={{ fontSize: 9.5, color: 'var(--text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {it.artist} · {it.durationSec}s · {it.license}
                        </div>
                      </div>
                      <button className="glass-btn glass-btn-primary" style={{ padding: '4px 7px', fontSize: 10 }} onClick={() => void handleDownloadRoyaltyItem(it)}>
                        <Download size={11} />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div style={{ padding: 10, borderRadius: 12, background: 'var(--raised)', border: '1px solid var(--line2)', display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--amber)', display: 'flex', alignItems: 'center', gap: 5 }}>
              <FolderOpen size={12} /> Nhập Thư Mục Nhạc Cục Bộ (Mac)
            </div>
            <div style={{ display: 'flex', gap: 5 }}>
              <input
                className="glass-input"
                style={{ fontSize: 10.5 }}
                placeholder="/Users/.../Music/BGM"
                value={folderPath}
                onChange={(e) => setFolderPath(e.target.value)}
              />
              <button className="glass-btn glass-btn-primary" style={{ fontSize: 10.5 }} disabled={folderImporting || !folderPath.trim()} onClick={() => void handleImportFolder()}>
                Quét
              </button>
            </div>
          </div>
        </div>
      ) : audioSubTab === 'tts' ? (
        <div style={{ padding: 10, borderRadius: 12, background: 'var(--raised)', border: '1px solid var(--line2)', display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--indigo)' }}>Neural TTS Studio (Chuẩn Xuất Bản)</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5 }}>
            <select
              className="glass-select"
              style={{ fontSize: 10.5 }}
              value={ttsProvider}
              onChange={(e) => {
                const p = e.target.value;
                setTtsProvider(p);
                if (p === 'edge-tts') setTtsVoice(ttsLang === 'vi' ? 'vi-VN-HoaiMyNeural' : 'en-US-AriaNeural');
                else if (p === 'openai') setTtsVoice('coral');
                else if (p === 'elevenlabs') setTtsVoice('21m00Tcm4TlvDq8ikWAM');
                else if (p === 'kokoro') setTtsVoice('af_heart');
                else if (p === 'f5-tts') setTtsVoice('f5_default');
                else if (p === 'macos-say') setTtsVoice(ttsLang === 'vi' ? 'Linh' : 'Samantha');
              }}
            >
              <option value="edge-tts">Edge Neural (Miễn phí · VI/EN)</option>
              <option value="kokoro">Kokoro Local {ttsCaps?.kokoroCli ? '✓' : '(CLI)'}</option>
              <option value="f5-tts">F5-TTS Local {ttsCaps?.f5TtsCli ? '✓' : '(CLI)'}</option>
              <option value="openai">OpenAI TTS-1 (BYOK)</option>
              <option value="elevenlabs">ElevenLabs (BYOK)</option>
              <option value="macos-say">macOS Say (Offline 100%)</option>
            </select>
            <select className="glass-select" style={{ fontSize: 10.5 }} value={ttsRate} onChange={(e) => setTtsRate(e.target.value)}>
              <option value="-15%">Chậm (-15%)</option>
              <option value="+0%">Chuẩn (1.0x)</option>
              <option value="+10%">Nhanh (+10%)</option>
              <option value="+20%">TikTok (+20%)</option>
            </select>
          </div>
          <div>
            <label style={{ fontSize: 10, color: 'var(--text-secondary)' }}>Giọng đọc</label>
            <select
              className="glass-select"
              style={{ fontSize: 10.5 }}
              value={ttsVoice}
              onChange={(e) => {
                const v = e.target.value;
                setTtsVoice(v);
                setTtsLang(v.startsWith('en-') ? 'en' : 'vi');
              }}
            >
              {visibleTtsVoices.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
          </div>
          {(ttsProvider === 'openai' || ttsProvider === 'elevenlabs') && (
            <input
              type="password"
              className="glass-input"
              style={{ fontSize: 10.5 }}
              placeholder={`Nhập ${ttsProvider === 'openai' ? 'OpenAI' : 'ElevenLabs'} API Key...`}
              value={ttsApiKey}
              onChange={(e) => {
                setTtsApiKey(e.target.value);
                localStorage.setItem('tcapcut_tts_api_key', e.target.value);
              }}
            />
          )}
          <textarea
            className="glass-textarea"
            rows={3}
            placeholder="Nhập kịch bản lời thoại tiếng Việt hoặc tiếng Anh..."
            value={ttsText}
            onChange={(e) => setTtsText(e.target.value)}
          />
          <button
            className="glass-btn glass-btn-primary"
            style={{ width: '100%', fontSize: 11, justifyContent: 'center' }}
            disabled={!ttsText.trim()}
            onClick={() =>
              void generateAiVoiceover(ttsText, ttsLang, ttsVoice, {
                provider: ttsProvider,
                rate: ttsRate,
                apiKey: ttsApiKey.trim() || undefined,
              })
            }
          >
            <Sparkles size={12} /> Tạo Giọng Neural + Phụ Đề Karaoke
          </button>
        </div>
      ) : (
        <>
          <button className="glass-btn" style={{ fontSize: 11 }} onClick={() => void smartRemixSelectedMusic()}>
            <Sparkles size={12} color="#34d399" /> Smart Music Remix (Tự khớp Video + Outro)
          </button>

          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
            {(audioSubTab === 'music' ? AUDIO_MUSIC_CATEGORIES : AUDIO_SFX_CATEGORIES).map((c) => (
              <button key={c.id} style={catPillStyle(audioCat === c.id)} onClick={() => setAudioCat(c.id)}>
                {c.label}
              </button>
            ))}
          </div>

          {(audioSubTab === 'music' ? filteredMusic : filteredSfx).map((item) => {
            const isPlaying = playingAudioId === item.id;
            return (
              <div
                key={item.id}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData('application/x-tcapcut-preset', JSON.stringify({ kind: 'audio', preset: item }));
                }}
                style={{
                  padding: 9,
                  borderRadius: 12,
                  background: isPlaying ? 'var(--green-s)' : 'var(--raised)',
                  border: isPlaying ? '1px solid var(--green)' : '1px solid var(--line)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 6,
                  cursor: 'grab',
                }}
              >
                <button
                  className="glass-btn"
                  style={{ padding: '6px 7px', flexShrink: 0 }}
                  onClick={() => toggleAudioPreview(item.id, item.filename)}
                  title={isPlaying ? 'Dừng nghe thử' : 'Nghe thử offline'}
                >
                  {isPlaying ? <Pause size={12} color="var(--green)" /> : <Play size={12} color="var(--cyan)" />}
                </button>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 12, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 4 }}>
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.name}</span>
                    {item.bpm > 0 && (
                      <span className="mono" style={{ fontSize: 9.5, color: 'var(--amber)', background: 'var(--amber-s)', padding: '1px 6px', borderRadius: 4, flexShrink: 0, whiteSpace: 'nowrap' }}>
                        {item.bpm} BPM
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: 10, color: 'var(--text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {item.durationSec}s · {item.desc}
                  </div>
                </div>
                <FavoriteButton id={item.id} favoritePresetIds={favoritePresetIds} onToggle={toggleFavoritePreset} />
                <button className="glass-btn glass-btn-primary" style={{ padding: '5px 8px', fontSize: 11 }} onClick={() => void addBuiltinAudioToTimeline(item)}>
                  <Plus size={12} />
                </button>
              </div>
            );
          })}
        </>
      )}
    </>
  );
};
