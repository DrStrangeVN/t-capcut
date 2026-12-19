import React, { useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FolderOpen,
  Layers,
  Play,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import { engineApi } from '../engine/api';
import { useEditorStore } from '../store/useEditorStore';

const SAMPLE_CSV = `projectName,scriptText,aspectRatio,language,ttsProvider,voiceName,captionPresetId
"Review Tai Nghe Pro 01","3 lý do khiến chiếc tai nghe chống ồn này cháy hàng tuần qua. Bass sâu cực đã, pin 40 giờ và mic lọc gió siêu sạch. Đặt ngay hôm nay để nhận ưu đãi 30%!","9:16","vi","edge-tts","vi-VN-HoaiMyNeural","krk_hormozi"
"Mẹo Năng Suất AI 02","Đừng tốn 3 tiếng mỗi tối cắt video thủ công nữa. T-CapCut Batch Factory tự lồng giọng Neural, căn phụ đề Karaoke và audit giữ chân trong 30 giây!","9:16","vi","edge-tts","vi-VN-NamMinhNeural","krk_capcut_yellow"
"Flash Sale Cuối Tuần 03","Chỉ còn đúng 24 giờ cho bộ sưu tập mùa hè tối giản. Chất liệu mát nhẹ, đường may sắc nét và miễn phí giao hàng toàn quốc.","9:16","vi","edge-tts","vi-VN-HoaiMyNeural","krk_neon_cyan"`;

interface BatchResultItem {
  index: number;
  ok: boolean;
  projectId?: string;
  projectName: string;
  mode: string;
  voiceoverCount: number;
  retentionScoreBefore?: number;
  retentionScoreAfter?: number;
  exportResult?: { outputPath: string; fileSizeBytes: number };
  error?: string;
}

export const BatchFactoryModal: React.FC = () => {
  const open = useEditorStore((s) => s.batchFactoryOpen);
  const setOpen = useEditorStore((s) => s.setBatchFactoryOpen);
  const brandKits = useEditorStore((s) => s.brandKits);
  const selectProject = useEditorStore((s) => s.selectProject);
  const refreshProjectsList = useEditorStore((s) => s.refreshProjectsList);
  const setStatusMessage = useEditorStore((s) => s.setStatusMessage);
  const setErrorMessage = useEditorStore((s) => s.setErrorMessage);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [inputMode, setInputMode] = useState<'csv' | 'json'>('csv');
  const [rawText, setRawText] = useState<string>(SAMPLE_CSV);
  const [previewRows, setPreviewRows] = useState<Array<Record<string, unknown>>>([]);
  const [brandKitId, setBrandKitId] = useState<string>('');
  const [generateVoiceover, setGenerateVoiceover] = useState<boolean>(true);
  const [ttsProvider, setTtsProvider] = useState<string>('edge-tts');
  const [ttsVoice, setTtsVoice] = useState<string>('vi-VN-HoaiMyNeural');
  const [karaokePreset, setKaraokePreset] = useState<string>('krk_hormozi');
  const [auditAndAutoFix, setAuditAndAutoFix] = useState<boolean>(true);
  const [autoExport, setAutoExport] = useState<boolean>(false);
  const [running, setRunning] = useState<boolean>(false);
  const [batchSummary, setBatchSummary] = useState<{
    batchId: string;
    total: number;
    succeeded: number;
    failed: number;
    durationMs: number;
    items: BatchResultItem[];
  } | null>(null);

  if (!open) return null;

  const handleParsePreview = async () => {
    try {
      if (inputMode === 'json') {
        const parsed = JSON.parse(rawText);
        const arr = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.items) ? parsed.items : [];
        setPreviewRows(arr as Array<Record<string, unknown>>);
        setStatusMessage(`Đã kiểm tra JSON hợp lệ: ${arr.length} kịch bản.`);
      } else {
        const res = await engineApi.parseBatchCsv(rawText);
        setPreviewRows(res.items);
        setStatusMessage(`Đã đọc CSV: ${res.count} dòng kịch bản hợp lệ.`);
      }
    } catch (err) {
      setErrorMessage(`Lỗi đọc dữ liệu bảng: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleRunBatch = async () => {
    setRunning(true);
    setBatchSummary(null);
    try {
      const defaults = {
        brandKitId: brandKitId || undefined,
        generateVoiceover,
        ttsProvider,
        voiceName: ttsVoice,
        captionPresetId: karaokePreset,
        autoAuditFix: auditAndAutoFix,
        autoExport,
        exportCodec: 'h264',
      };
      let payload: { csvText?: string; items?: Array<Record<string, unknown>>; defaults: Record<string, unknown> };
      if (inputMode === 'json') {
        const parsed = JSON.parse(rawText);
        const items = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.items) ? parsed.items : [];
        payload = { items, defaults };
      } else {
        payload = { csvText: rawText, defaults };
      }
      const res = await engineApi.runBatchFactory(payload);
      setBatchSummary(res);
      await refreshProjectsList();
      setStatusMessage(`Batch Factory hoàn tất: ${res.succeeded}/${res.total} video thành công (${(res.durationMs / 1000).toFixed(1)}s).`);
    } catch (err) {
      setErrorMessage(`Lỗi Batch Factory: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="v7-modal-backdrop" onClick={() => setOpen(false)}>
      <div
        className="liquid-glass-modal"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 'min(1040px, 95vw)',
          height: 'min(760px, 90vh)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        <div style={{ padding: '14px 18px', borderBottom: '1px solid var(--line)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
            <Layers size={18} color="#34d399" />
            <div>
              <div style={{ fontSize: 15, fontWeight: 700 }}>Batch Video Factory (Sản Xuất Hàng Loạt từ CSV / JSON / MCP)</div>
              <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                Tự ghép Template / Script-to-Video → Lồng giọng Neural TTS → Căn phụ đề Karaoke → Áp Brand Kit → Audit Retention → Xuất hàng loạt
              </div>
            </div>
          </div>
          <button className="glass-btn" style={{ padding: 6 }} onClick={() => setOpen(false)}>
            <X size={15} />
          </button>
        </div>

        <div style={{ flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: '1fr 340px', overflow: 'hidden' }}>
          {/* Left Editor & Results */}
          <div className="glass-scroll" style={{ padding: 14, borderRight: '1px solid var(--line)', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
              <div className="v7-seg">
                <button className={`v7-seg-btn ${inputMode === 'csv' ? 'active' : ''}`} onClick={() => setInputMode('csv')}>
                  <FileSpreadsheet size={12} /> Bảng CSV
                </button>
                <button className={`v7-seg-btn ${inputMode === 'json' ? 'active' : ''}`} onClick={() => setInputMode('json')}>
                  JSON Array
                </button>
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <button className="glass-btn" style={{ fontSize: 11 }} onClick={() => fileInputRef.current?.click()}>
                  <Upload size={12} /> Nạp file .csv / .json
                </button>
                <button
                  className="glass-btn"
                  style={{ fontSize: 11 }}
                  onClick={() => {
                    setInputMode('csv');
                    setRawText(SAMPLE_CSV);
                  }}
                >
                  Dùng CSV Mẫu (3 SP)
                </button>
                <button className="glass-btn" style={{ fontSize: 11 }} onClick={() => void handleParsePreview()}>
                  Kiểm tra bảng
                </button>
              </div>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.json,.txt"
              style={{ display: 'none' }}
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                const txt = await f.text();
                setInputMode(f.name.toLowerCase().endsWith('.json') ? 'json' : 'csv');
                setRawText(txt);
                e.target.value = '';
              }}
            />

            <textarea
              className="glass-textarea mono"
              rows={9}
              style={{ fontSize: 11, lineHeight: 1.45 }}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
            />

            {previewRows.length > 0 && !batchSummary && (
              <div className="v7-card" style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--cyan)' }}>Xem trước {previewRows.length} dòng sản xuất</div>
                {previewRows.slice(0, 10).map((r, i) => (
                  <div key={i} style={{ fontSize: 11, padding: '6px 8px', borderRadius: 8, background: 'var(--raised)', border: '1px solid var(--line)', display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                    <strong>{String(r.projectName || `Video #${i + 1}`)}</strong>
                    <span style={{ color: 'var(--text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 340 }}>
                      {String(r.scriptText || r.templateId || '(Template)')}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {batchSummary && (
              <div className="v7-card" style={{ padding: 12, borderColor: 'var(--green)', display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--green)' }}>
                    Kết quả Batch: {batchSummary.succeeded}/{batchSummary.total} thành công ({(batchSummary.durationMs / 1000).toFixed(1)}s)
                  </span>
                  <span className="mono" style={{ fontSize: 10, color: 'var(--muted)' }}>{batchSummary.batchId}</span>
                </div>
                {batchSummary.items.map((it) => (
                  <div key={it.index} style={{ padding: 8, borderRadius: 9, background: 'var(--raised)', border: '1px solid var(--line)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                      {it.ok ? <CheckCircle2 size={14} color="var(--green)" /> : <XCircle size={14} color="var(--rose)" />}
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 12, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{it.projectName}</div>
                        <div className="mono" style={{ fontSize: 10, color: 'var(--text-secondary)' }}>
                          {it.ok
                            ? `${it.mode} · ${it.voiceoverCount} Voice · Retention ${it.retentionScoreBefore ?? '-'}→${it.retentionScoreAfter ?? '-'}`
                            : it.error}
                        </div>
                      </div>
                    </div>
                    {it.ok && (
                      <div style={{ display: 'flex', gap: 5, flexShrink: 0 }}>
                        {it.exportResult?.outputPath && (
                          <button className="glass-btn" style={{ fontSize: 10.5 }} onClick={() => void engineApi.revealInFinder(it.exportResult!.outputPath)}>
                            <FolderOpen size={11} /> Finder
                          </button>
                        )}
                        {it.projectId && (
                          <button
                            className="glass-btn glass-btn-primary"
                            style={{ fontSize: 10.5 }}
                            onClick={() => {
                              void selectProject(it.projectId!);
                              setOpen(false);
                            }}
                          >
                            <ExternalLink size={11} /> Mở
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Right Defaults & Run Column */}
          <div className="glass-scroll" style={{ padding: 14, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="v7-card" style={{ padding: 11, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--cyan)' }}>Thiết Lập Mặc Định Cho Cả Lô</div>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5 }}>
                <input type="checkbox" checked={generateVoiceover} onChange={(e) => setGenerateVoiceover(e.target.checked)} />
                Tự lồng giọng Neural TTS + Phụ đề Karaoke
              </label>
              <div>
                <label style={{ fontSize: 10.5, color: 'var(--text-secondary)' }}>Giọng Đọc Neural TTS</label>
                <select
                  className="glass-select"
                  style={{ fontSize: 11 }}
                  value={ttsProvider}
                  onChange={(e) => {
                    const p = e.target.value;
                    setTtsProvider(p);
                    if (p === 'edge-tts') setTtsVoice('vi-VN-HoaiMyNeural');
                    else if (p === 'macos-say') setTtsVoice('Linh');
                    else if (p === 'kokoro') setTtsVoice('af_heart');
                    else if (p === 'f5-tts') setTtsVoice('f5_default');
                  }}
                >
                  <option value="edge-tts">Edge Neural TTS (Miễn phí · VI/EN)</option>
                  <option value="macos-say">macOS Say (Offline 100%)</option>
                  <option value="kokoro">Kokoro Local CLI</option>
                  <option value="f5-tts">F5-TTS Local CLI</option>
                </select>
              </div>
              <div>
                <label style={{ fontSize: 10.5, color: 'var(--text-secondary)' }}>Voice ID mặc định</label>
                <select className="glass-select" style={{ fontSize: 11 }} value={ttsVoice} onChange={(e) => setTtsVoice(e.target.value)}>
                  {ttsProvider === 'macos-say' ? (
                    <>
                      <option value="Linh">Linh (macOS Tiếng Việt Offline)</option>
                      <option value="Samantha">Samantha (macOS English Offline)</option>
                    </>
                  ) : ttsProvider === 'kokoro' ? (
                    <>
                      <option value="af_heart">Heart (Kokoro Female)</option>
                      <option value="am_michael">Michael (Kokoro Male)</option>
                    </>
                  ) : ttsProvider === 'f5-tts' ? (
                    <option value="f5_default">F5-TTS Voice Clone</option>
                  ) : (
                    <>
                      <option value="vi-VN-HoaiMyNeural">Hoài My (Nữ Việt - Tự nhiên)</option>
                      <option value="vi-VN-NamMinhNeural">Nam Minh (Nam Việt - Tin tức)</option>
                      <option value="en-US-AriaNeural">Aria (US Female)</option>
                      <option value="en-US-AndrewMultilingualNeural">Andrew Multilingual (US Male)</option>
                    </>
                  )}
                </select>
              </div>
              <div>
                <label style={{ fontSize: 10.5, color: 'var(--text-secondary)' }}>Mẫu Phụ Đề Karaoke</label>
                <select className="glass-select" style={{ fontSize: 11 }} value={karaokePreset} onChange={(e) => setKaraokePreset(e.target.value)}>
                  <option value="krk_hormozi">Hormozi Pop</option>
                  <option value="krk_capcut_yellow">CapCut Yellow</option>
                  <option value="krk_neon_cyan">Neon Cyan</option>
                  <option value="krk_liquid_glass">Liquid Glass</option>
                </select>
              </div>
              {brandKits.length > 0 && (
                <div>
                  <label style={{ fontSize: 10.5, color: 'var(--text-secondary)' }}>Brand Kit Áp Đồng Loạt</label>
                  <select className="glass-select" style={{ fontSize: 11 }} value={brandKitId} onChange={(e) => setBrandKitId(e.target.value)}>
                    <option value="">Không áp Brand Kit</option>
                    {brandKits.map((bk) => (
                      <option key={bk.id} value={bk.id}>
                        {bk.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5 }}>
                <input type="checkbox" checked={auditAndAutoFix} onChange={(e) => setAuditAndAutoFix(e.target.checked)} />
                Tự chạy Audit Retention &amp; Auto-Fix
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5 }}>
                <input type="checkbox" checked={autoExport} onChange={(e) => setAutoExport(e.target.checked)} />
                <Download size={12} color="#34d399" /> Tự xuất hàng loạt MP4 (1080p)
              </label>
            </div>

            <button
              className="glass-btn glass-btn-primary"
              style={{ justifyContent: 'center', padding: '10px 12px', fontWeight: 700 }}
              disabled={running || !rawText.trim()}
              onClick={() => void handleRunBatch()}
            >
              <Play size={14} /> {running ? 'Đang sản xuất hàng loạt...' : 'Chạy Batch Factory Ngay'}
            </button>

            <div style={{ fontSize: 10.5, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
              Các cột CSV được hỗ trợ: <code className="mono">projectName</code>, <code className="mono">scriptText</code>, <code className="mono">templateId</code>, <code className="mono">aspectRatio</code>, <code className="mono">language</code>, <code className="mono">ttsProvider</code>, <code className="mono">voiceName</code>, <code className="mono">captionPresetId</code>, <code className="mono">brandKitId</code>, <code className="mono">musicId</code>.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
