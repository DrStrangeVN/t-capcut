// language: TypeScript, file: apps/studio/src/components/WirelessImportModal.tsx, runtime: React 19, target: T-CapCut Studio
import React, { useEffect, useRef, useState } from 'react';
import { Check, Copy, RefreshCw, Smartphone, Wifi, X } from 'lucide-react';
import { engineApi } from '../engine/api';
import { useEditorStore } from '../store/useEditorStore';

type SessionData = Awaited<ReturnType<typeof engineApi.createWirelessSession>>;

export const WirelessImportModal: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => {
  const project = useEditorStore((s) => s.project);
  const selectProject = useEditorStore((s) => s.selectProject);
  const setStatusMessage = useEditorStore((s) => s.setStatusMessage);

  const [session, setSession] = useState<SessionData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const prevUploadedRef = useRef(0);

  const startSession = async () => {
    setLoading(true);
    setError(null);
    try {
      const created = await engineApi.createWirelessSession({ projectId: project?.id, ttlMinutes: 15 });
      prevUploadedRef.current = created.uploadedCount;
      setSession(created);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    void startSession();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open || !session?.token) return;
    const token = session.token;
    const timer = setInterval(() => {
      void engineApi
        .pollWirelessSession(token)
        .then((polled) => {
          setSession((cur) => (cur ? { ...cur, uploadedCount: polled.uploadedCount, files: polled.files } : cur));
          if (polled.uploadedCount > prevUploadedRef.current) {
            prevUploadedRef.current = polled.uploadedCount;
            setStatusMessage(`Đã nhận ${polled.uploadedCount} tệp từ điện thoại qua Wi-Fi LAN!`);
            if (project?.id) void selectProject(project.id);
          }
        })
        .catch(() => {
          // ignore transient poll errors
        });
    }, 2000);
    return () => clearInterval(timer);
  }, [open, session?.token, project?.id, selectProject, setStatusMessage]);

  const handleClose = () => {
    if (session?.token) {
      void engineApi.closeWirelessSession(session.token).catch(() => {});
    }
    setSession(null);
    onClose();
  };

  if (!open) return null;

  const copyUrl = async () => {
    if (!session?.url) return;
    try {
      await navigator.clipboard.writeText(session.url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore
    }
  };

  return (
    <div className="v7-modal-backdrop" onClick={handleClose}>
      <div
        className="liquid-glass-modal"
        onClick={(e) => e.stopPropagation()}
        style={{ width: 'min(560px, 94vw)', padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Smartphone size={18} style={{ color: 'var(--cyan)' }} />
            <div>
              <div style={{ fontSize: 15, fontWeight: 700 }}>Nhập Media Không Dây từ Điện Thoại (QR LAN)</div>
              <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                Server upload cô lập trên mạng LAN nội bộ · Tự hết hạn sau 15 phút · Không lộ API/MCP
              </div>
            </div>
          </div>
          <button className="glass-btn" onClick={handleClose}>
            <X size={14} />
          </button>
        </div>

        {loading && !session ? (
          <div style={{ padding: 40, textAlign: 'center', fontSize: 12, color: 'var(--text-secondary)' }}>
            Đang mở cổng LAN tạm thời và sinh mã QR ISO/IEC 18004...
          </div>
        ) : error ? (
          <div style={{ padding: 14, borderRadius: 10, border: '1px solid var(--rose)', color: 'var(--rose)', fontSize: 12 }}>
            {error}
          </div>
        ) : session ? (
          <div style={{ display: 'grid', gridTemplateColumns: '196px 1fr', gap: 16, alignItems: 'center' }}>
            <div
              style={{
                width: 196,
                height: 196,
                borderRadius: 14,
                background: '#ffffff',
                padding: 10,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                border: '1px solid var(--line2)',
              }}
            >
              <img width="176" height="176" alt="Mã QR nhập tệp" src={'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(session.qrSvg)} />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 600 }}>
                <Wifi size={14} style={{ color: 'var(--green)' }} /> Quét QR bằng Camera iPhone / Android
              </div>
              <div style={{ fontSize: 11, color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                Đảm bảo điện thoại và Mac đang cùng 1 mạng Wi-Fi. Chọn nhiều video/ảnh/âm thanh trên trình duyệt điện thoại, file sẽ tự nạp thẳng vào thư viện dự án hiện tại.
              </div>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <input className="glass-input mono" readOnly value={session.url} style={{ fontSize: 11 }} />
                <button className="glass-btn" onClick={() => void copyUrl()} title="Sao chép URL LAN">
                  {copied ? <Check size={12} color="#34d399" /> : <Copy size={12} />}
                </button>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 11 }}>
                <span className="mono" style={{ color: 'var(--cyan)' }}>
                  Đã nhận: {session.uploadedCount} tệp
                </span>
                <button className="glass-btn" style={{ fontSize: 10.5 }} onClick={() => void startSession()}>
                  <RefreshCw size={11} /> Đổi phiên mới
                </button>
              </div>
            </div>
          </div>
        ) : null}

        {session && session.files.length > 0 && (
          <div
            style={{
              maxHeight: 140,
              overflowY: 'auto',
              padding: 10,
              borderRadius: 10,
              background: 'var(--raised)',
              border: '1px solid var(--line)',
              display: 'flex',
              flexDirection: 'column',
              gap: 5,
            }}
          >
            <div style={{ fontSize: 11, fontWeight: 600 }}>Tệp vừa nhận từ điện thoại</div>
            {session.files.map((f, idx) => (
              <div key={`${f.name}-${idx}`} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11 }}>
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{f.name}</span>
                <span className="mono" style={{ color: 'var(--text-secondary)' }}>
                  {(f.size / (1024 * 1024)).toFixed(2)} MB
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
