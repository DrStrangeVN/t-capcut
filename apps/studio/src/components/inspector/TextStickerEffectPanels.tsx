import React from 'react';
import {
  ArrowDown,
  ArrowUp,
  CopyCheck,
  Sparkles,
  Trash2,
  Volume2,
} from 'lucide-react';
import type { CanvasBackgroundConfig, Project, TextStyleState } from '@t-capcut/schema';
import { CAPCUT_FONTS_CATALOG } from '@t-capcut/presets/core';
import type { InspectorClipProps } from './InspectorShared';

export const CanvasBackgroundEmptyPanel: React.FC<{
  project: Project | null;
  setCanvasBackground: (bg: CanvasBackgroundConfig) => Promise<void>;
}> = ({ project, setCanvasBackground }) => (
  <div style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: 8 }}>
    <div style={{ padding: 14, textAlign: 'center', fontSize: 12, color: 'var(--muted)' }}>
      Chọn 1 clip trên Timeline hoặc Player để tinh chỉnh thuộc tính.
    </div>
    {project && (
      <div className="v7-card" style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ fontSize: 11.5, fontWeight: 700 }}>Nền Canvas (Canvas Background)</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 4 }}>
          {(
            [
              { mode: 'black', label: 'Đen' },
              { mode: 'blur', label: 'Làm Mờ' },
              { mode: 'color', label: 'Màu Đơn' },
              { mode: 'gradient', label: 'Gradient' },
            ] as const
          ).map((item) => (
            <button
              key={item.mode}
              className={`glass-btn ${(project.settings.canvasBackground?.mode ?? 'black') === item.mode ? 'glass-btn-active' : ''}`}
              style={{ fontSize: 10, padding: '5px 3px' }}
              onClick={() =>
                void setCanvasBackground({
                  mode: item.mode,
                  blurAmount: project.settings.canvasBackground?.blurAmount ?? 0.85,
                  color: project.settings.canvasBackground?.color || '#0f172a',
                  gradient: project.settings.canvasBackground?.gradient || ['#0f172a', '#1e293b'],
                })
              }
            >
              {item.label}
            </button>
          ))}
        </div>
        {project.settings.canvasBackground?.mode === 'color' && (
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11 }}>
            <span>Màu nền</span>
            <input
              type="color"
              value={project.settings.canvasBackground.color || '#0f172a'}
              onChange={(e) =>
                void setCanvasBackground({
                  ...project.settings.canvasBackground!,
                  mode: 'color',
                  color: e.target.value,
                })
              }
            />
          </div>
        )}
        {project.settings.canvasBackground?.mode === 'blur' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Độ mờ nền (GPU Gaussian)</span>
              <span className="mono">{Math.round((project.settings.canvasBackground.blurAmount ?? 0.75) * 100)}%</span>
            </div>
            <input
              type="range"
              className="glass-slider"
              min={0.15}
              max={1.4}
              step={0.05}
              value={project.settings.canvasBackground.blurAmount ?? 0.75}
              onChange={(e) =>
                void setCanvasBackground({
                  ...project.settings.canvasBackground!,
                  mode: 'blur',
                  blurAmount: Number(e.target.value),
                })
              }
            />
          </div>
        )}
        {project.settings.canvasBackground?.mode === 'gradient' && (
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, fontSize: 11 }}>
            <span>Màu Gradient (2 điểm)</span>
            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <input
                type="color"
                title="Màu đầu (Top-Left)"
                value={project.settings.canvasBackground.gradient?.[0] || '#0f172a'}
                onChange={(e) =>
                  void setCanvasBackground({
                    ...project.settings.canvasBackground!,
                    mode: 'gradient',
                    gradient: [e.target.value, project.settings.canvasBackground?.gradient?.[1] || '#1e3a8a'],
                  })
                }
              />
              <input
                type="color"
                title="Màu cuối (Bottom-Right)"
                value={project.settings.canvasBackground.gradient?.[1] || '#1e3a8a'}
                onChange={(e) =>
                  void setCanvasBackground({
                    ...project.settings.canvasBackground!,
                    mode: 'gradient',
                    gradient: [project.settings.canvasBackground?.gradient?.[0] || '#0f172a', e.target.value],
                  })
                }
              />
            </div>
          </div>
        )}
      </div>
    )}
  </div>
);

export const TextInspectorCard: React.FC<
  InspectorClipProps & {
    systemFonts: string[];
    setTextBehindSubject: (clipId: string, enabled: boolean) => Promise<void>;
    translateSelectedSubtitle: (targetLang: 'en' | 'vi') => Promise<void>;
    generateAiVoiceover: (text: string, lang: 'vi' | 'en') => Promise<void>;
  }
> = ({
  clip,
  previewSelectedClip,
  commitCurrentProject,
  updateSelectedClip,
  systemFonts,
  setTextBehindSubject,
  translateSelectedSubtitle,
  generateAiVoiceover,
}) => {
  if (clip.kind !== 'text' || !clip.text) return null;
  return (
    <div style={{ padding: 10, borderRadius: 12, background: 'rgba(251,191,36,0.08)', border: '1px solid rgba(251,191,36,0.28)', display: 'flex', flexDirection: 'column', gap: 8 }}>
      <label style={{ fontSize: 11, fontWeight: 600, color: 'var(--amber)' }}>Nội dung Text / Phụ đề</label>
      <textarea
        className="glass-textarea"
        rows={2}
        value={clip.text.text}
        onChange={(e) => {
          const v = e.target.value;
          previewSelectedClip((c) => {
            if (c.text) {
              c.text.text = v;
              c.name = v.slice(0, 24);
              if (c.text.karaokeEnabled || (c.text.words && c.text.words.length > 0)) {
                const rawWords = v.trim().split(/\s+/).filter(Boolean);
                const stepUs = Math.floor(c.durationUs / Math.max(1, rawWords.length));
                c.text.words = rawWords.map((w, wi) => ({
                  text: w,
                  startUs: c.timelineStartUs + wi * stepUs,
                  endUs: c.timelineStartUs + Math.min(c.durationUs, (wi + 1) * stepUs),
                }));
              }
            }
          });
        }}
        onBlur={() => void commitCurrentProject('Sửa nội dung Text')}
      />
      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <span style={{ fontSize: 11 }}>Cỡ chữ</span>
        <input
          type="range"
          className="glass-slider"
          min={20}
          max={140}
          value={clip.text.fontSize}
          onChange={(e) => {
            const sz = Number(e.target.value);
            previewSelectedClip((c) => {
              if (c.text) c.text.fontSize = sz;
            });
          }}
          onPointerUp={() => void commitCurrentProject('Chỉnh cỡ chữ')}
        />
        <label style={{ fontSize: 11, display: 'flex', alignItems: 'center', gap: 4 }}>
          <input
            type="checkbox"
            checked={clip.text.karaokeEnabled}
            onChange={(e) => {
              const chk = e.target.checked;
              void updateSelectedClip('Bật/tắt Karaoke', (c) => {
                if (c.text) c.text.karaokeEnabled = chk;
              });
            }}
          />
          Karaoke
        </label>
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11 }}>
        <span>Màu chữ / Active</span>
        <div style={{ display: 'flex', gap: 6 }}>
          <input
            type="color"
            value={clip.text.color}
            onChange={(e) => {
              const hex = e.target.value;
              void updateSelectedClip('Màu chữ', (c) => {
                if (c.text) c.text.color = hex;
              });
            }}
          />
          <input
            type="color"
            value={clip.text.karaokeActiveColor}
            onChange={(e) => {
              const hex = e.target.value;
              void updateSelectedClip('Màu Karaoke Active', (c) => {
                if (c.text) c.text.karaokeActiveColor = hex;
              });
            }}
          />
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
        <div>
          <label style={{ fontSize: 10, color: 'var(--text-secondary)' }}>Kiểu Karaoke</label>
          <select
            className="glass-select"
            style={{ fontSize: 10.5 }}
            value={clip.text.karaokePreset || 'classic-pill'}
            onChange={(e) => {
              const kp = e.target.value as TextStyleState['karaokePreset'];
              void updateSelectedClip('Kiểu Karaoke', (c) => {
                if (c.text) c.text.karaokePreset = kp;
              });
            }}
          >
            <option value="classic-pill">Classic Pill</option>
            <option value="hormozi-pop">Hormozi Pop</option>
            <option value="liquid-glass">Liquid Glass</option>
            <option value="sweep-fill">Sweep Fill</option>
            <option value="neon-cyber">Neon Cyber</option>
            <option value="minimal-podcast">Podcast Clean</option>
            <option value="comic-punch">Comic Punch</option>
            <option value="doc-serif">Documentary Serif</option>
            <option value="capcut-yellow">CapCut Yellow</option>
            <option value="neon-cyan">Neon Cyan</option>
            <option value="pop-bounce">Pop Bounce</option>
            <option value="word-highlight">Word Highlight</option>
          </select>
        </div>
        <div>
          <label style={{ fontSize: 10, color: 'var(--text-secondary)' }}>Hiệu ứng Vào (In)</label>
          <select
            className="glass-select"
            style={{ fontSize: 10.5 }}
            value={clip.text.animationIn || 'pop'}
            onChange={(e) => {
              const val = e.target.value as TextStyleState['animationIn'];
              void updateSelectedClip('Text Animation In', (c) => {
                if (c.text) c.text.animationIn = val;
              });
            }}
          >
            <option value="none">Không</option>
            <option value="pop">Pop Bật</option>
            <option value="fade">Fade Mờ</option>
            <option value="slide-up">Trượt Lên</option>
            <option value="slide-down">Trượt Xuống</option>
            <option value="slide-left">Trượt Trái</option>
            <option value="slide-right">Trượt Phải</option>
            <option value="typewriter">Typewriter Gõ Chữ</option>
            <option value="blur-in">Blur Mờ Dần Rõ</option>
            <option value="zoom-slam">Zoom Slam</option>
            <option value="glitch">Glitch Nháy</option>
          </select>
        </div>
        <div>
          <label style={{ fontSize: 10, color: 'var(--text-secondary)' }}>Hiệu ứng Ra (Out)</label>
          <select
            className="glass-select"
            style={{ fontSize: 10.5 }}
            value={clip.text.animationOut || 'fade'}
            onChange={(e) => {
              const val = e.target.value as TextStyleState['animationOut'];
              void updateSelectedClip('Text Animation Out', (c) => {
                if (c.text) c.text.animationOut = val;
              });
            }}
          >
            <option value="none">Không</option>
            <option value="fade">Fade Mờ</option>
            <option value="pop">Thu Nhỏ</option>
            <option value="slide-down">Trượt Xuống</option>
            <option value="zoom-out">Zoom Out</option>
          </select>
        </div>
        <div>
          <label style={{ fontSize: 10, color: 'var(--text-secondary)' }}>Lặp Liên Tục (Loop)</label>
          <select
            className="glass-select"
            style={{ fontSize: 10.5 }}
            value={clip.text.animationLoop || 'none'}
            onChange={(e) => {
              const val = e.target.value as TextStyleState['animationLoop'];
              void updateSelectedClip('Text Animation Loop', (c) => {
                if (c.text) c.text.animationLoop = val;
              });
            }}
          >
            <option value="none">Không</option>
            <option value="pulse">Nhịp Tim Pulse</option>
            <option value="float">Lơ Lửng Float</option>
            <option value="wave">Lượn Sóng Wave</option>
            <option value="shake">Rung Nhẹ Shake</option>
            <option value="neon-flicker">Chớp Neon</option>
          </select>
        </div>
        <div style={{ gridColumn: '1 / -1' }}>
          <label style={{ fontSize: 10, color: 'var(--text-secondary)' }}>Font CapCut Vault ({CAPCUT_FONTS_CATALOG.length}) &amp; macOS</label>
          <select
            className="glass-select"
            style={{ fontSize: 10.5 }}
            value={clip.text.fontFamily}
            onChange={(e) => {
              const ff = e.target.value;
              void updateSelectedClip(`Đổi font ${ff}`, (c) => {
                if (c.text) c.text.fontFamily = ff;
              });
            }}
          >
            <option value="Inter, -apple-system, BlinkMacSystemFont, sans-serif">SF Pro / Inter (Mặc định)</option>
            <optgroup label={`CapCut Vault Fonts (${CAPCUT_FONTS_CATALOG.length})`}>
              {CAPCUT_FONTS_CATALOG.map((f) => (
                <option key={f.id} value={`"${f.family}", sans-serif`}>
                  {f.name} ({f.categoryLabel})
                </option>
              ))}
            </optgroup>
            <optgroup label="Font Hệ Thống macOS">
              {systemFonts.slice(0, 80).map((f) => (
                <option key={f} value={`"${f}", sans-serif`}>
                  {f}
                </option>
              ))}
            </optgroup>
          </select>
        </div>
        <div style={{ gridColumn: '1 / -1', display: 'flex', gap: 6, marginTop: 2 }}>
          <button
            className={`glass-btn ${clip.text.behindSubject ? 'glass-btn-active' : ''}`}
            style={{ flex: 1, fontSize: 10.5 }}
            onClick={() => void setTextBehindSubject(clip.id, !clip.text?.behindSubject)}
            title="Đưa lớp chữ ra sau người/vật thể tách bằng Apple Vision"
          >
            {clip.text.behindSubject ? '✓ Chữ Sau Chủ Thể' : 'Chữ Sau Chủ Thể'}
          </button>
          <button
            className="glass-btn"
            style={{ flex: 1, fontSize: 10.5 }}
            onClick={() => void translateSelectedSubtitle('en')}
            title="Thêm phụ đề song ngữ Việt + Anh"
          >
            Song ngữ VI/EN
          </button>
        </div>
        <div style={{ gridColumn: '1 / -1', display: 'flex', flexWrap: 'wrap', gap: 8, paddingTop: 2 }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 10.5 }}>
            <input
              type="checkbox"
              checked={clip.text.wordPopSpring !== false}
              onChange={(e) => {
                const v = e.target.checked;
                void updateSelectedClip('Word-Pop Spring', (c) => {
                  if (c.text) c.text.wordPopSpring = v;
                });
              }}
            />
            Word-Pop Spring
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 10.5 }}>
            <input
              type="checkbox"
              checked={Boolean(clip.text.autoKeywordHighlight)}
              onChange={(e) => {
                const v = e.target.checked;
                void updateSelectedClip('Tô từ khóa tự động', (c) => {
                  if (c.text) c.text.autoKeywordHighlight = v;
                });
              }}
            />
            Tô từ khóa
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 10.5 }}>
            <input
              type="checkbox"
              checked={Boolean(clip.text.autoEmoji)}
              onChange={(e) => {
                const v = e.target.checked;
                void updateSelectedClip('Auto Emoji Karaoke', (c) => {
                  if (c.text) c.text.autoEmoji = v;
                });
              }}
            />
            Auto Emoji
          </label>
        </div>
        <div style={{ gridColumn: '1 / -1', marginTop: 2 }}>
          <button
            className="glass-btn glass-btn-primary"
            style={{ width: '100%', fontSize: 10.5 }}
            onClick={() => clip.text?.text && void generateAiVoiceover(clip.text.text, 'vi')}
          >
            <Volume2 size={11} /> Đọc Text Thành Giọng AI (Neural TTS)
          </button>
        </div>
      </div>
      <div>
        <label style={{ fontSize: 10, color: 'var(--text-secondary)' }}>Nhãn Badge (Lower-Third)</label>
        <input
          className="glass-input"
          style={{ fontSize: 11 }}
          placeholder="VD: GUEST, LIVE, PRO..."
          value={clip.text.badgeText ?? ''}
          onChange={(e) => {
            const val = e.target.value;
            previewSelectedClip((c) => {
              if (c.text) c.text.badgeText = val;
            });
          }}
          onBlur={() => void commitCurrentProject('Sửa Badge Tag')}
        />
      </div>
    </div>
  );
};

export const StickerInspectorCard: React.FC<InspectorClipProps> = ({
  clip,
  previewSelectedClip,
  commitCurrentProject,
  updateSelectedClip,
}) => {
  if (clip.kind !== 'sticker' || !clip.sticker) return null;
  return (
    <div style={{ padding: 10, borderRadius: 12, background: 'rgba(244,114,182,0.08)', border: '1px solid rgba(244,114,182,0.28)', display: 'flex', flexDirection: 'column', gap: 8 }}>
      <label style={{ fontSize: 11, fontWeight: 600, color: 'var(--rose)' }}>
        Sticker / Hạt Bay: {clip.sticker.name}
      </label>
      {!clip.sticker.particleType && (
        <input
          className="glass-input"
          value={clip.sticker.label ?? ''}
          placeholder="Nhãn Sticker..."
          onChange={(e) => {
            const val = e.target.value;
            previewSelectedClip((c) => {
              if (c.sticker) c.sticker.label = val;
            });
          }}
          onBlur={() => void commitCurrentProject('Sửa nhãn Sticker')}
        />
      )}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11 }}>
        <span>Màu chính / Màu phụ</span>
        <div style={{ display: 'flex', gap: 6 }}>
          <input
            type="color"
            value={clip.sticker.primaryColor}
            onChange={(e) => {
              const hex = e.target.value;
              void updateSelectedClip('Màu chính Sticker', (c) => {
                if (c.sticker) c.sticker.primaryColor = hex;
              });
            }}
          />
          <input
            type="color"
            value={clip.sticker.secondaryColor}
            onChange={(e) => {
              const hex = e.target.value;
              void updateSelectedClip('Màu phụ Sticker', (c) => {
                if (c.sticker) c.sticker.secondaryColor = hex;
              });
            }}
          />
        </div>
      </div>
    </div>
  );
};

export const MultiFxStackCard: React.FC<
  InspectorClipProps & {
    applyClipColorAndFxToAll: (mode: 'color' | 'fx') => Promise<void>;
  }
> = ({ clip, previewSelectedClip, commitCurrentProject, updateSelectedClip, applyClipColorAndFxToAll }) => {
  if (!clip.effects || clip.effects.length === 0) return null;
  return (
    <div style={{ padding: 10, borderRadius: 12, background: 'rgba(167,139,250,0.08)', border: '1px solid rgba(167,139,250,0.28)', display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 11, fontWeight: 700, color: 'var(--indigo)' }}>
        <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <Sparkles size={12} /> Multi-FX GPU Stack ({clip.effects.length})
        </span>
        <button
          className="glass-btn"
          style={{ fontSize: 10, padding: '2px 7px' }}
          onClick={() => void applyClipColorAndFxToAll('fx')}
          title="Sao chép chuỗi hiệu ứng sang tất cả clip Video/Ảnh"
        >
          <CopyCheck size={11} /> Áp All
        </button>
      </div>
      {clip.effects.map((fx, fxIdx) => (
        <div key={fx.id} style={{ padding: 7, borderRadius: 8, background: 'var(--raised)', border: '1px solid var(--line)', display: 'flex', flexDirection: 'column', gap: 5 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 4 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11, fontWeight: 600 }}>
              <input
                type="checkbox"
                checked={fx.enabled !== false}
                onChange={(e) => {
                  const chk = e.target.checked;
                  void updateSelectedClip(`Toggle VFX ${fx.name}`, (c) => {
                    if (c.effects[fxIdx]) c.effects[fxIdx].enabled = chk;
                  });
                }}
              />
              <span>{fx.name}</span>
            </label>
            <div style={{ display: 'flex', gap: 3 }}>
              <button
                className="glass-btn"
                style={{ padding: '2px 4px' }}
                disabled={fxIdx === 0}
                onClick={() =>
                  void updateSelectedClip(`Đưa ${fx.name} lên`, (c) => {
                    if (fxIdx > 0) {
                      const [moved] = c.effects.splice(fxIdx, 1);
                      c.effects.splice(fxIdx - 1, 0, moved!);
                    }
                  })
                }
                title="Đưa lên trước"
              >
                <ArrowUp size={10} />
              </button>
              <button
                className="glass-btn"
                style={{ padding: '2px 4px' }}
                disabled={fxIdx === clip.effects.length - 1}
                onClick={() =>
                  void updateSelectedClip(`Đưa ${fx.name} xuống`, (c) => {
                    if (fxIdx < c.effects.length - 1) {
                      const [moved] = c.effects.splice(fxIdx, 1);
                      c.effects.splice(fxIdx + 1, 0, moved!);
                    }
                  })
                }
                title="Đưa xuống sau"
              >
                <ArrowDown size={10} />
              </button>
              <button
                className="glass-btn"
                style={{ padding: '2px 5px' }}
                onClick={() =>
                  void updateSelectedClip(`Xóa VFX ${fx.name}`, (c) => {
                    c.effects.splice(fxIdx, 1);
                  })
                }
                title="Xóa FX khỏi stack"
              >
                <Trash2 size={11} color="#fb7185" />
              </button>
            </div>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10, color: 'var(--text-secondary)' }}>
            <span>Cường độ: {(fx.intensity * 100).toFixed(0)}%</span>
            <span>Tốc độ: {(fx.speed || 1).toFixed(1)}x</span>
          </div>
          <input
            type="range"
            className="glass-slider"
            min={0}
            max={1.5}
            step={0.02}
            value={fx.intensity}
            onChange={(e) => {
              const v = Number(e.target.value);
              previewSelectedClip((c) => {
                if (c.effects[fxIdx]) c.effects[fxIdx].intensity = v;
              });
            }}
            onPointerUp={() => void commitCurrentProject(`Chỉnh Intensity ${fx.name}`)}
          />
          <input
            type="range"
            className="glass-slider"
            min={0.2}
            max={3}
            step={0.1}
            value={fx.speed || 1}
            onChange={(e) => {
              const v = Number(e.target.value);
              previewSelectedClip((c) => {
                if (c.effects[fxIdx]) c.effects[fxIdx].speed = v;
              });
            }}
            onPointerUp={() => void commitCurrentProject(`Chỉnh Speed ${fx.name}`)}
          />
        </div>
      ))}
    </div>
  );
};
