// language: TypeScript, file: apps/studio/src/components/OtaUpdaterModal.tsx, runtime: React / Vite, target: T-CapCut Studio v12
import React, { useEffect, useState } from 'react';
import { CheckCircle2, Download, FolderOpen, Loader2, RefreshCw, ShieldCheck, X } from 'lucide-react';
import type { OtaReleaseInfo } from '@t-capcut/schema';
import { engineApi } from '../engine/api';
import { useEditorStore } from '../store/useEditorStore';

interface OtaUpdaterModalProps {
  open: boolean;
  onClose: () => void;
}

export const OtaUpdaterModal: React.FC<OtaUpdaterModalProps> = ({ open, onClose }) => {
  const setStatusMessage = useEditorStore((s) => s.setStatusMessage);
  const setErrorMessage = useEditorStore((s) => s.setErrorMessage);

  const [checking, setChecking] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [release, setRelease] = useState<OtaReleaseInfo | null>(null);
  const [downloadResult, setDownloadResult] = useState<{
    dmgPath: string;
    sha256Expected: string | null;
    sha256Actual: string;
    verified: boolean;
    sizeBytes: number;
  } | null>(null);

  const checkNow = async () => {
    setChecking(true);
    try {
      const res = await engineApi.otaCheckRelease();
      setRelease(res.release);
    } catch (err) {
      setErrorMessage(`Lỗi kiểm tra OTA: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setChecking(false);
    }
  };

  useEffect(() => {
    if (open) void checkNow();
  }, [open]);

  if (!open) return null;

  const handleDownload = async () => {
    if (!release || downloading) return;
    setDownloading(true);
    try {
      const res = await engineApi.otaDownloadRelease(release);
      setDownloadResult(res);
      setStatusMessage(`Đã tải & xác thực SHA-256 gói cập nhật: ${res.dmgPath}`);
    } catch (err) {
      setErrorMessage(`Lỗi tải OTA DMG: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 95,
        background: 'rgba(4, 7, 14, 0.72)',
        backdropFilter: 'blur(12px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 18,
      }}
      onClick={onClose}
    >
      <div
        className="liquid-glass-modal"
        style={{ width: 'min(540px, 94vw)', borderRadius: 16, padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <ShieldCheck size={16} style={{ color: 'var(--cyan)' }} />
            <span style={{ fontSize: 14.5, fontWeight: 700 }}>Cập Nhật Tự Động OTA (GitHub Releases · SHA-256)</span>
          </div>
          <button className="glass-btn" onClick={onClose}>
            <X size={14} />
          </button>
        </div>

        <div className="v7-card" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12 }}>
            <span>Phiên bản hiện tại: <strong className="mono">v{release?.currentVersion ?? '12.1.0'}</strong></span>
            <span>Mới nhất: <strong className="mono" style={{ color: 'var(--cyan)' }}>v{release?.latestVersion ?? '...'}</strong></span>
          </div>

          {release && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5, color: release.updateAvailable ? 'var(--amber)' : 'var(--green)' }}>
              <CheckCircle2 size={14} />
              {release.offlineFallback
                ? 'Không kết nối được GitHub (Offline fallback — đang giữ phiên bản cục bộ ổn định).'
                : release.updateAvailable
                  ? `Có bản cập nhật mới v${release.latestVersion}!`
                  : 'Bạn đang chạy phiên bản T-CapCut v12 mới nhất.'}
            </div>
          )}

          {release?.releaseNotes && (
            <pre
              className="glass-scroll"
              style={{
                margin: 0,
                padding: 8,
                borderRadius: 8,
                background: 'var(--panel)',
                border: '1px solid var(--line)',
                fontSize: 11,
                whiteSpace: 'pre-wrap',
                maxHeight: 170,
                overflowY: 'auto',
              }}
            >
              {release.releaseNotes}
            </pre>
          )}
        </div>

        {downloadResult && (
          <div className="v7-card" style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 6, borderColor: 'var(--green)' }}>
            <div style={{ fontSize: 11.5, fontWeight: 650, color: 'var(--green)' }}>
              {downloadResult.verified ? 'SHA-256 Xác Thực Thành Công' : 'Đã tải xong (chưa có file .sha256 đối chiếu)'}
            </div>
            <div className="mono" style={{ fontSize: 10, wordBreak: 'break-all', color: 'var(--muted)' }}>
              SHA-256: {downloadResult.sha256Actual}
            </div>
            <button className="glass-btn" style={{ alignSelf: 'flex-start' }} onClick={() => void engineApi.revealInFinder(downloadResult.dmgPath)}>
              <FolderOpen size={13} /> Mở .dmg Trong Finder
            </button>
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
          <button className="glass-btn" disabled={checking} onClick={() => void checkNow()}>
            {checking ? <Loader2 size={13} className="spin" /> : <RefreshCw size={13} />} Kiểm Tra Lại
          </button>
          {release?.dmgAsset && (
            <button className="glass-btn glass-btn-primary" disabled={downloading} onClick={() => void handleDownload()}>
              {downloading ? <Loader2 size={13} className="spin" /> : <Download size={13} />}
              Tải &amp; Kiểm Tra SHA-256 ({Math.round(release.dmgAsset.sizeBytes / (1024 * 1024))} MB)
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
