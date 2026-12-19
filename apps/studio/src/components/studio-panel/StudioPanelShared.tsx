import React from 'react';
import { Star } from 'lucide-react';

export const ADJUSTMENT_PRESETS = [
  { id: 'adj_warm_cine', name: 'Warm Cinema Layer', desc: 'Nhiệt ấm + tương phản phim rạp', grade: { contrast: 0.22, temperature: 0.25, vibrance: 0.16, vignette: 0.2 } },
  { id: 'adj_moody_teal', name: 'Moody Teal Layer', desc: 'Xanh lạnh phim đêm hiện đại', grade: { contrast: 0.28, temperature: -0.24, saturation: -0.1, vignette: 0.25 } },
  { id: 'adj_high_contrast', name: 'High Contrast Punch', desc: 'Sắc nét & độ tương phản mạnh', grade: { contrast: 0.35, sharpness: 0.3, saturation: 0.15 } },
  { id: 'adj_vivid_vlog', name: 'Vivid Vlog Bright', desc: 'Sáng trong rực rỡ cho Vlog / Food', grade: { brightness: 0.14, contrast: 0.12, vibrance: 0.34, saturation: 0.16 } },
  { id: 'adj_clean_bright', name: 'Studio Clean Bright', desc: 'Ánh sáng đều cho Tech Review', grade: { exposure: 0.15, brightness: 0.12, shadows: 0.22, sharpness: 0.2 } },
  { id: 'adj_noir_bw', name: 'Classic Noir B&W', desc: 'Đen trắng nghệ thuật Leica', grade: { saturation: -1, contrast: 0.38, vignette: 0.35 } },
];

export const DEFAULT_CUSTOM_GLSL = `vec4 effectMain(sampler2D tex, vec2 uv, float time, float intensity) {
  float wave = sin(uv.y * 18.0 + time * 5.0) * 0.012 * intensity;
  vec4 c = texture(tex, uv + vec2(wave, 0.0));
  c.rgb = mix(c.rgb, c.rgb * vec3(0.85, 1.05, 1.2), intensity * 0.55);
  return c;
}`;

export function catPillStyle(active: boolean): React.CSSProperties {
  return {
    padding: '3px 8px',
    borderRadius: 999,
    fontSize: 10.5,
    fontWeight: active ? 700 : 500,
    border: active ? '1px solid var(--cyan)' : '1px solid var(--line2)',
    background: active ? 'var(--cyan-s)' : 'var(--raised)',
    color: active ? 'var(--cyan)' : 'var(--text-secondary)',
    cursor: 'pointer',
    whiteSpace: 'nowrap',
  };
}

export const FavoriteButton: React.FC<{
  id: string;
  favoritePresetIds: string[];
  onToggle: (id: string) => void;
}> = ({ id, favoritePresetIds, onToggle }) => {
  const isFav = favoritePresetIds.includes(id);
  return (
    <button
      onClick={(e) => {
        e.stopPropagation();
        onToggle(id);
      }}
      title="Lưu vào Yêu thích"
      style={{
        background: 'transparent',
        border: 'none',
        cursor: 'pointer',
        padding: 2,
        color: isFav ? 'var(--amber)' : 'var(--dim)',
        display: 'flex',
        alignItems: 'center',
      }}
    >
      <Star size={12} fill={isFav ? 'currentColor' : 'none'} />
    </button>
  );
};

export const VaultSourceFilter: React.FC<{
  vaultSource: 'all' | 'capcut' | 'studio';
  onChange: (next: 'all' | 'capcut' | 'studio') => void;
}> = ({ vaultSource, onChange }) => (
  <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
    {(
      [
        ['all', 'Tất cả'],
        ['capcut', 'CapCut Vault'],
        ['studio', 'Studio'],
      ] as const
    ).map(([sid, lbl]) => (
      <button key={sid} style={catPillStyle(vaultSource === sid)} onClick={() => onChange(sid)}>
        {lbl}
      </button>
    ))}
  </div>
);

export function matchesPresetSearch(
  id: string,
  name: string,
  desc: string,
  q: string,
  onlyFavorites: boolean,
  favoritePresetIds: string[]
): boolean {
  if (onlyFavorites && !favoritePresetIds.includes(id)) return false;
  if (!q) return true;
  return name.toLowerCase().includes(q) || desc.toLowerCase().includes(q) || id.toLowerCase().includes(q);
}

export function matchesVaultSource(id: string, vaultSource: 'all' | 'capcut' | 'studio'): boolean {
  const isCc = id.includes('_cc_');
  if (vaultSource === 'capcut') return isCc;
  if (vaultSource === 'studio') return !isCc;
  return true;
}
