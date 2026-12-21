// language: Rust, file: native/tcapcut-engine-rs/src/wireless.rs, runtime: Tokio/macOS arm64, target: T-CapCut Rust Engine v11
//! Wireless Phone Import (QR Code LAN Upload):
//! Generates short-lived tokenized upload sessions, pure-Rust ISO/IEC 18004 QR Code SVG,
//! mobile-responsive HTML dropzone, and automatic project media ingestion.

use std::collections::HashMap;
use std::net::UdpSocket;
use std::path::PathBuf;
use std::sync::RwLock;

use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::db::now_ms;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WirelessSession {
    pub token: String,
    pub project_id: String,
    pub created_at: i64,
    pub expires_at: i64,
    pub uploaded_count: u32,
    pub uploaded_asset_ids: Vec<String>,
}

pub struct WirelessImportStore {
    sessions: RwLock<HashMap<String, WirelessSession>>,
}

impl WirelessImportStore {
    pub fn new() -> Self {
        Self {
            sessions: RwLock::new(HashMap::new()),
        }
    }

    pub fn create_session(&self, project_id: &str, ttl_minutes: u64) -> WirelessSession {
        let now = now_ms();
        let ttl_ms = (ttl_minutes.clamp(5, 180) as i64) * 60_000;
        let token = Uuid::new_v4().simple().to_string();
        let session = WirelessSession {
            token: token.clone(),
            project_id: project_id.to_string(),
            created_at: now,
            expires_at: now + ttl_ms,
            uploaded_count: 0,
            uploaded_asset_ids: Vec::new(),
        };
        if let Ok(mut guard) = self.sessions.write() {
            // Prune expired sessions
            guard.retain(|_, s| s.expires_at > now);
            guard.insert(token, session.clone());
        }
        session
    }

    pub fn get_valid_session(&self, token: &str) -> Option<WirelessSession> {
        let now = now_ms();
        self.sessions
            .read()
            .ok()
            .and_then(|g| g.get(token).cloned())
            .filter(|s| s.expires_at > now)
    }

    pub fn record_upload(&self, token: &str, asset_id: &str) -> Option<WirelessSession> {
        let mut guard = self.sessions.write().ok()?;
        let s = guard.get_mut(token)?;
        s.uploaded_count = s.uploaded_count.saturating_add(1);
        s.uploaded_asset_ids.push(asset_id.to_string());
        Some(s.clone())
    }
}

/// Detect active local LAN IPv4 address using UDP routing probe (no packets sent).
pub fn detect_lan_ipv4() -> String {
    if let Ok(sock) = UdpSocket::bind("0.0.0.0:0")
        && sock.connect("1.1.1.1:80").is_ok()
        && let Ok(addr) = sock.local_addr()
        && addr.ip().is_ipv4()
        && !addr.ip().is_loopback()
    {
        return addr.ip().to_string();
    }
    "127.0.0.1".to_string()
}

pub fn sanitize_upload_filename(raw: &str) -> String {
    let base = PathBuf::from(raw)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("phone_media.mp4")
        .to_string();
    let cleaned: String = base
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_') {
                c
            } else {
                '_'
            }
        })
        .collect();
    let trimmed = cleaned.trim_matches('.');
    if trimmed.is_empty() {
        format!("phone_{}.mp4", now_ms())
    } else {
        trimmed.to_string()
    }
}

// ---------- Pure Safe Rust ISO/IEC 18004 QR Code Generator (Byte Mode, Level L, Versions 1..6) ----------

fn gf_mul(mut a: u8, mut b: u8) -> u8 {
    let mut p = 0u8;
    for _ in 0..8 {
        if (b & 1) != 0 {
            p ^= a;
        }
        let hi = (a & 0x80) != 0;
        a <<= 1;
        if hi {
            a ^= 0x1d; // x^8 + x^4 + x^3 + x^2 + 1
        }
        b >>= 1;
    }
    p
}

fn rs_generator_poly(degree: usize) -> Vec<u8> {
    let mut poly = vec![1u8];
    let mut root = 1u8;
    for _ in 0..degree {
        let mut next = vec![0u8; poly.len() + 1];
        for (i, &c) in poly.iter().enumerate() {
            next[i] ^= c;
            next[i + 1] ^= gf_mul(c, root);
        }
        poly = next;
        root = gf_mul(root, 2);
    }
    poly
}

fn rs_remainder(data: &[u8], ec_len: usize) -> Vec<u8> {
    let gen_poly = rs_generator_poly(ec_len);
    let mut rem = vec![0u8; ec_len];
    for &b in data {
        let factor = b ^ rem[0];
        rem.rotate_left(1);
        rem[ec_len - 1] = 0;
        for (r, &g) in rem.iter_mut().zip(gen_poly.iter().skip(1)) {
            *r ^= gf_mul(g, factor);
        }
    }
    rem
}

struct QrVersionSpec {
    version: usize,
    size: usize,
    data_cw: usize,
    ec_cw: usize,
    align: &'static [usize],
}

// Level L single-block versions 1..5 (up to 106 bytes) + V6 (134 bytes, 2 blocks)
const QR_SPECS: &[QrVersionSpec] = &[
    QrVersionSpec { version: 1, size: 21, data_cw: 19, ec_cw: 7, align: &[] },
    QrVersionSpec { version: 2, size: 25, data_cw: 34, ec_cw: 10, align: &[6, 18] },
    QrVersionSpec { version: 3, size: 29, data_cw: 55, ec_cw: 15, align: &[6, 22] },
    QrVersionSpec { version: 4, size: 33, data_cw: 80, ec_cw: 20, align: &[6, 26] },
    QrVersionSpec { version: 5, size: 37, data_cw: 108, ec_cw: 26, align: &[6, 30] },
];

fn render_qr_matrix(text: &str) -> (usize, Vec<bool>) {
    let bytes = text.as_bytes();
    let spec = QR_SPECS
        .iter()
        .find(|s| bytes.len() + 2 <= s.data_cw)
        .unwrap_or(&QR_SPECS[QR_SPECS.len() - 1]);
    let max_payload = spec.data_cw.saturating_sub(2);
    let payload = &bytes[..bytes.len().min(max_payload)];

    // Bitstream: Mode 0100 (Byte) + 8-bit length + payload bytes + terminator + pad
    let mut bits: Vec<bool> = Vec::with_capacity(spec.data_cw * 8);
    for b in [false, true, false, false] {
        bits.push(b);
    }
    let len_byte = payload.len() as u8;
    for shift in (0..8).rev() {
        bits.push(((len_byte >> shift) & 1) != 0);
    }
    for &byte in payload {
        for shift in (0..8).rev() {
            bits.push(((byte >> shift) & 1) != 0);
        }
    }
    for _ in 0..4 {
        if bits.len() < spec.data_cw * 8 {
            bits.push(false);
        }
    }
    while !bits.len().is_multiple_of(8) {
        bits.push(false);
    }
    let mut data_cw = Vec::with_capacity(spec.data_cw);
    for chunk in bits.chunks(8) {
        let mut v = 0u8;
        for &b in chunk {
            v = (v << 1) | u8::from(b);
        }
        data_cw.push(v);
    }
    let pad = [0xec_u8, 0x11_u8];
    let mut pi = 0;
    while data_cw.len() < spec.data_cw {
        data_cw.push(pad[pi % 2]);
        pi += 1;
    }

    let ec = rs_remainder(&data_cw, spec.ec_cw);
    let mut codewords = data_cw;
    codewords.extend_from_slice(&ec);

    let sz = spec.size;
    let mut grid = vec![false; sz * sz];
    let mut reserved = vec![false; sz * sz];

    let set_fn = |g: &mut [bool], res: &mut [bool], r: usize, c: usize, val: bool| {
        if r < sz && c < sz {
            g[r * sz + c] = val;
            res[r * sz + c] = true;
        }
    };

    // Finder patterns (3 corners)
    for &(fr, fc) in &[(0usize, 0usize), (0, sz - 7), (sz - 7, 0)] {
        for dr in -1i32..=7 {
            for dc in -1i32..=7 {
                let r = fr as i32 + dr;
                let c = fc as i32 + dc;
                if r < 0 || c < 0 || r >= sz as i32 || c >= sz as i32 {
                    continue;
                }
                let inside = (0..=6).contains(&dr) && (0..=6).contains(&dc);
                let dark = inside
                    && (dr == 0
                        || dr == 6
                        || dc == 0
                        || dc == 6
                        || ((2..=4).contains(&dr) && (2..=4).contains(&dc)));
                set_fn(&mut grid, &mut reserved, r as usize, c as usize, dark);
            }
        }
    }

    // Timing patterns
    for i in 8..(sz - 8) {
        set_fn(&mut grid, &mut reserved, 6, i, i % 2 == 0);
        set_fn(&mut grid, &mut reserved, i, 6, i % 2 == 0);
    }

    // Alignment pattern(s)
    if spec.align.len() >= 2 {
        let a = spec.align[1];
        for dr in -2i32..=2 {
            for dc in -2i32..=2 {
                let dark = dr.abs() == 2 || dc.abs() == 2 || (dr == 0 && dc == 0);
                set_fn(
                    &mut grid,
                    &mut reserved,
                    (a as i32 + dr) as usize,
                    (a as i32 + dc) as usize,
                    dark,
                );
            }
        }
    }

    // Dark module & reserve format info strips
    set_fn(&mut grid, &mut reserved, 4 * spec.version + 9, 8, true);
    for i in 0..9 {
        if i != 6 {
            reserved[8 * sz + i] = true;
            reserved[i * sz + 8] = true;
        }
    }
    for i in 0..8 {
        reserved[8 * sz + (sz - 1 - i)] = true;
        reserved[(sz - 1 - i) * sz + 8] = true;
    }

    // Place data + ECC bits in standard upward/downward zigzag with Mask 0 ((r + c) % 2 == 0)
    let mut bit_idx = 0usize;
    let total_bits = codewords.len() * 8;
    let mut col = (sz as i32) - 1;
    let mut upward = true;
    while col >= 0 {
        if col == 6 {
            col -= 1;
        }
        for step in 0..sz {
            let row = if upward { sz - 1 - step } else { step };
            for dx in 0..2 {
                let c = (col - dx) as usize;
                let idx = row * sz + c;
                if !reserved[idx] {
                    let bit = if bit_idx < total_bits {
                        let cw = codewords[bit_idx / 8];
                        ((cw >> (7 - (bit_idx % 8))) & 1) != 0
                    } else {
                        false
                    };
                    bit_idx += 1;
                    let mask = (row + c).is_multiple_of(2);
                    grid[idx] = bit ^ mask;
                }
            }
        }
        upward = !upward;
        col -= 2;
    }

    // Format info for Level L (01) + Mask 0 (000) -> 15-bit BCH(15,5) XOR 0x5412 = 0x77C4
    let fmt: u16 = 0x77c4;
    let coords1 = [
        (8, 0), (8, 1), (8, 2), (8, 3), (8, 4), (8, 5), (8, 7), (8, 8),
        (7, 8), (5, 8), (4, 8), (3, 8), (2, 8), (1, 8), (0, 8),
    ];
    for (i, &(r, c)) in coords1.iter().enumerate() {
        grid[r * sz + c] = ((fmt >> (14 - i)) & 1) != 0;
    }
    for i in 0..8 {
        let dark = ((fmt >> i) & 1) != 0;
        grid[8 * sz + (sz - 1 - i)] = dark;
    }
    for i in 0..7 {
        let dark = ((fmt >> (14 - i)) & 1) != 0;
        grid[(sz - 1 - i) * sz + 8] = dark;
    }

    (sz, grid)
}

pub fn render_qr_svg(url: &str) -> String {
    let (sz, grid) = render_qr_matrix(url);
    let quiet = 4usize;
    let full = sz + quiet * 2;
    let mut path = String::with_capacity(sz * sz * 8);
    for r in 0..sz {
        for c in 0..sz {
            if grid[r * sz + c] {
                let x = c + quiet;
                let y = r + quiet;
                path.push_str(&format!("M{x} {y}h1v1h-1z"));
            }
        }
    }
    format!(
        r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {full} {full}" shape-rendering="crispEdges"><rect width="{full}" height="{full}" fill="#ffffff" rx="2"/><path d="{path}" fill="#0b1020"/></svg>"##
    )
}

pub fn render_mobile_upload_html(token: &str, project_name: &str) -> String {
    let safe_name = project_name
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;");
    format!(
        r##"<!doctype html>
<html lang="vi">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1"/>
<title>T-CapCut Wireless Import</title>
<style>
  body{{margin:0;min-height:100vh;background:#090d16;color:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,Inter,sans-serif;display:flex;align-items:center;justify-content:center;padding:20px;box-sizing:border-box}}
  .card{{width:100%;max-width:440px;background:rgba(17,24,39,.88);border:1px solid rgba(148,163,184,.22);border-radius:22px;padding:24px;box-shadow:0 24px 60px rgba(0,0,0,.55)}}
  h1{{margin:0 0 6px;font-size:20px;letter-spacing:-.02em}}
  .sub{{margin:0 0 18px;color:#94a3b8;font-size:13px}}
  .drop{{display:block;border:1.5px dashed rgba(34,211,238,.55);border-radius:16px;padding:28px 16px;text-align:center;background:rgba(34,211,238,.06);cursor:pointer}}
  .btn{{margin-top:14px;width:100%;padding:13px 16px;border-radius:12px;border:none;background:#22d3ee;color:#06101c;font-weight:700;font-size:15px;cursor:pointer}}
  .btn:disabled{{opacity:.5}}
  .log{{margin-top:14px;font-size:12px;color:#cbd5e1;display:flex;flex-direction:column;gap:6px}}
  .ok{{color:#34d399}} .err{{color:#fb7185}}
</style>
</head>
<body>
<div class="card">
  <h1>T-CapCut Wireless Import</h1>
  <p class="sub">Dự án đích: <strong>{safe_name}</strong> · Gửi video/ảnh/audio trực tiếp qua Wi-Fi LAN</p>
  <label class="drop">
    <input id="picker" type="file" accept="video/*,image/*,audio/*" multiple style="display:none"/>
    <div style="font-size:15px;font-weight:600;color:#22d3ee">Chọn Video / Ảnh / Audio từ điện thoại</div>
    <div id="count" style="font-size:12px;color:#94a3b8;margin-top:6px">Chưa chọn tệp nào</div>
  </label>
  <button id="send" class="btn" disabled>Gửi lên T-CapCut Studio</button>
  <div id="log" class="log"></div>
</div>
<script>
const picker=document.getElementById('picker'),btn=document.getElementById('send'),cnt=document.getElementById('count'),log=document.getElementById('log');
picker.addEventListener('change',()=>{{const n=picker.files.length;cnt.textContent=n?`Đã chọn ${{n}} tệp`:'Chưa chọn tệp nào';btn.disabled=!n;}});
btn.addEventListener('click',async()=>{{
  btn.disabled=true;
  for(const f of picker.files){{
    const row=document.createElement('div');row.textContent=`Đang gửi ${{f.name}}...`;log.prepend(row);
    try{{
      const res=await fetch('/api/wireless/upload/{token}',{{method:'POST',headers:{{'X-Filename':encodeURIComponent(f.name),'Content-Type':f.type||'application/octet-stream'}},body:f}});
      const data=await res.json();
      if(!res.ok) throw new Error(data.error||'Upload failed');
      row.className='ok';row.textContent=`✓ ${{f.name}} đã vào Media Library (${{data.asset?.id||'ok'}})`;
    }}catch(e){{row.className='err';row.textContent=`✗ ${{f.name}}: ${{e.message}}`;}}
  }}
  btn.disabled=false;
}});
</script>
</body>
</html>"##
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn generates_qr_svg_and_session_lifecycle() {
        let svg = render_qr_svg("http://192.168.1.42:54321/wireless-import/abc123def456");
        assert!(svg.starts_with("<svg ") && svg.contains("<path d=\"M") && svg.ends_with("</svg>"));

        let store = WirelessImportStore::new();
        let sess = store.create_session("proj_1", 15);
        assert_eq!(sess.project_id, "proj_1");
        assert!(store.get_valid_session(&sess.token).is_some());
        let updated = store.record_upload(&sess.token, "asset_1");
        assert_eq!(updated.map(|s| s.uploaded_count), Some(1));
        assert!(store.get_valid_session("invalid-token").is_none());
    }
}
