import React, { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Square, X } from 'lucide-react';
import { playbackClock } from '../engine/PlaybackClock';
import { useEditorStore } from '../store/useEditorStore';

interface VoiceoverRecorderProps {
  compact?: boolean;
  onClose?: () => void;
}

type RecorderPhase = 'idle' | 'countdown' | 'recording' | 'uploading';

export const VoiceoverRecorder: React.FC<VoiceoverRecorderProps> = ({ compact = false, onClose }) => {
  const uploadVoiceoverBlob = useEditorStore((s) => s.uploadVoiceoverBlob);
  const setIsPlaying = useEditorStore((s) => s.setIsPlaying);
  const setErrorMessage = useEditorStore((s) => s.setErrorMessage);

  const [phase, setPhase] = useState<RecorderPhase>('idle');
  const [countdown, setCountdown] = useState<number>(3);
  const [elapsedSec, setElapsedSec] = useState<number>(0);
  const [syncTimelinePlay, setSyncTimelinePlay] = useState<boolean>(true);
  const [micError, setMicError] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserLRef = useRef<AnalyserNode | null>(null);
  const analyserRRef = useRef<AnalyserNode | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const rafRef = useRef<number>(0);
  const timerRef = useRef<number>(0);
  const countdownTimerRef = useRef<number>(0);
  const recordStartUsRef = useRef<number>(0);
  const abortedRef = useRef<boolean>(false);
  const monoTrackRef = useRef<boolean>(false);

  const vuLeftRef = useRef<HTMLDivElement | null>(null);
  const vuRightRef = useRef<HTMLDivElement | null>(null);
  const waveCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const waveHistoryRef = useRef<number[]>([]);

  const cleanupHardware = (abort = false) => {
    if (abort) abortedRef.current = true;
    cancelAnimationFrame(rafRef.current);
    window.clearInterval(timerRef.current);
    window.clearTimeout(countdownTimerRef.current);
    if (mediaRecorderRef.current) {
      if (abort) {
        mediaRecorderRef.current.ondataavailable = null;
        mediaRecorderRef.current.onstop = null;
      }
      if (mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // ignore
        }
      }
    }
    mediaRecorderRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    analyserLRef.current = null;
    analyserRRef.current = null;
    if (vuLeftRef.current) vuLeftRef.current.style.width = '0%';
    if (vuRightRef.current) vuRightRef.current.style.width = '0%';
  };

  useEffect(() => {
    return () => {
      cleanupHardware(true);
    };
  }, []);

  const drawMetersLoop = () => {
    const aL = analyserLRef.current;
    const aR = analyserRRef.current;
    if (!aL || !aR) return;
    const bufL = new Float32Array(aL.fftSize);
    const bufR = new Float32Array(aR.fftSize);
    const step = () => {
      aL.getFloatTimeDomainData(bufL);
      aR.getFloatTimeDomainData(bufR);
      let sumL = 0;
      let sumR = 0;
      for (let i = 0; i < bufL.length; i++) {
        sumL += bufL[i]! * bufL[i]!;
        sumR += bufR[i]! * bufR[i]!;
      }
      const rmsL = Math.min(1, Math.sqrt(sumL / bufL.length) * 4.2);
      const rawRmsR = Math.min(1, Math.sqrt(sumR / bufR.length) * 4.2);
      const rmsR = monoTrackRef.current || (rawRmsR < 0.001 && rmsL > 0.015) ? rmsL : rawRmsR;
      if (vuLeftRef.current) vuLeftRef.current.style.width = `${Math.round(rmsL * 100)}%`;
      if (vuRightRef.current) vuRightRef.current.style.width = `${Math.round(rmsR * 100)}%`;

      const peak = Math.max(rmsL, rmsR);
      const hist = waveHistoryRef.current;
      hist.push(peak);
      if (hist.length > 96) hist.shift();

      const canvas = waveCanvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const w = canvas.width;
          const h = canvas.height;
          ctx.clearRect(0, 0, w, h);
          ctx.fillStyle = 'rgba(251, 113, 133, 0.82)';
          const barW = Math.max(2, w / 96);
          for (let i = 0; i < hist.length; i++) {
            const amp = Math.max(2, hist[i]! * (h - 6));
            ctx.fillRect(i * barW, (h - amp) * 0.5, Math.max(1.5, barW - 1), amp);
          }
        }
      }
      rafRef.current = requestAnimationFrame(step);
    };
    rafRef.current = requestAnimationFrame(step);
  };

  const beginCaptureAfterCountdown = (stream: MediaStream) => {
    if (abortedRef.current) return;
    recordStartUsRef.current = playbackClock.getTimeUs();
    const trackChannels = stream.getAudioTracks()[0]?.getSettings?.().channelCount ?? 1;
    monoTrackRef.current = trackChannels <= 1;

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    audioCtxRef.current = ctx;
    const src = ctx.createMediaStreamSource(stream);
    const splitter = ctx.createChannelSplitter(2);
    const aL = ctx.createAnalyser();
    const aR = ctx.createAnalyser();
    aL.fftSize = 256;
    aR.fftSize = 256;
    src.connect(splitter);
    splitter.connect(aL, 0);
    splitter.connect(aR, monoTrackRef.current ? 0 : 1);
    analyserLRef.current = aL;
    analyserRRef.current = aR;

    const mimeCandidates = [
      { mime: 'audio/webm;codecs=opus', ext: 'webm' },
      { mime: 'audio/mp4', ext: 'm4a' },
      { mime: 'audio/webm', ext: 'webm' },
    ];
    const supported =
      typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.isTypeSupported === 'function'
        ? mimeCandidates.find((c) => MediaRecorder.isTypeSupported(c.mime))
        : undefined;

    const recorder = supported ? new MediaRecorder(stream, { mimeType: supported.mime }) : new MediaRecorder(stream);
    const resolvedMime = (recorder.mimeType || supported?.mime || 'audio/webm').toLowerCase();
    const chosenExt =
      supported?.ext ??
      (resolvedMime.includes('mp4') || resolvedMime.includes('m4a')
        ? 'm4a'
        : resolvedMime.includes('ogg')
          ? 'ogg'
          : 'webm');
    chunksRef.current = [];
    waveHistoryRef.current = [];

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
    };

    recorder.onstop = async () => {
      setIsPlaying(false);
      if (abortedRef.current) return;
      const insertAtUs = recordStartUsRef.current;
      const blob = new Blob(chunksRef.current, { type: recorder.mimeType || resolvedMime });
      cleanupHardware(false);
      if (blob.size < 256) {
        setPhase('idle');
        setElapsedSec(0);
        return;
      }
      setPhase('uploading');
      try {
        await uploadVoiceoverBlob(blob, chosenExt, insertAtUs);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setMicError(msg);
        setErrorMessage(`Lỗi lưu ghi âm: ${msg}`);
      } finally {
        if (!abortedRef.current) {
          setPhase('idle');
          setElapsedSec(0);
        }
      }
    };

    mediaRecorderRef.current = recorder;
    recorder.start(150);
    setPhase('recording');
    setElapsedSec(0);
    if (syncTimelinePlay) setIsPlaying(true);

    const startedAt = Date.now();
    timerRef.current = window.setInterval(() => {
      setElapsedSec((Date.now() - startedAt) / 1000);
    }, 100);
    drawMetersLoop();
  };

  const handleStartRecord = async () => {
    setMicError(null);
    abortedRef.current = false;
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setMicError('Trình duyệt / môi trường hiện tại không hỗ trợ Micro (getUserMedia).');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      streamRef.current = stream;
      setPhase('countdown');
      setCountdown(3);
      let rem = 3;
      const stepCountdown = () => {
        rem -= 1;
        if (rem <= 0) {
          beginCaptureAfterCountdown(stream);
        } else {
          setCountdown(rem);
          countdownTimerRef.current = window.setTimeout(stepCountdown, 900);
        }
      };
      countdownTimerRef.current = window.setTimeout(stepCountdown, 900);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Không thể truy cập Microphone';
      setMicError(`Chưa cấp quyền Micro: ${msg}`);
      setPhase('idle');
    }
  };

  const handleStopRecord = () => {
    if (phase === 'countdown') {
      cleanupHardware(true);
      setPhase('idle');
      return;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  };

  return (
    <div
      className="v7-card"
      data-testid="voiceover-recorder"
      style={{
        padding: compact ? 10 : 12,
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
        borderColor: phase === 'recording' ? 'var(--rose)' : 'var(--line2)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5, fontWeight: 700 }}>
          <Mic size={13} style={{ color: phase === 'recording' ? 'var(--rose)' : 'var(--accent)' }} />
          <span>Thu Âm Voiceover Trực Tiếp (Mac Mic)</span>
        </div>
        {onClose && (
          <button className="glass-btn" style={{ padding: '2px 5px' }} onClick={() => { setIsPlaying(false); cleanupHardware(true); onClose(); }} title="Đóng">
            <X size={12} />
          </button>
        )}
      </div>

      {/* Stereo L/R VU Meter + Live Rolling Waveform */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 9.5, color: 'var(--muted)' }}>
          <span className="mono" style={{ width: 10 }}>L</span>
          <div style={{ flex: 1, height: 5, borderRadius: 3, background: 'var(--track)', overflow: 'hidden' }}>
            <div
              ref={vuLeftRef}
              style={{
                width: '0%',
                height: '100%',
                background: 'linear-gradient(90deg, var(--green), var(--amber) 76%, var(--rose))',
                transition: 'width 40ms linear',
              }}
            />
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 9.5, color: 'var(--muted)' }}>
          <span className="mono" style={{ width: 10 }}>R</span>
          <div style={{ flex: 1, height: 5, borderRadius: 3, background: 'var(--track)', overflow: 'hidden' }}>
            <div
              ref={vuRightRef}
              style={{
                width: '0%',
                height: '100%',
                background: 'linear-gradient(90deg, var(--green), var(--amber) 76%, var(--rose))',
                transition: 'width 40ms linear',
              }}
            />
          </div>
        </div>
        <canvas
          ref={waveCanvasRef}
          width={240}
          height={28}
          style={{
            width: '100%',
            height: 28,
            borderRadius: 6,
            background: 'var(--input-bg)',
            border: '1px solid var(--line)',
            display: 'block',
          }}
        />
      </div>

      {/* Countdown / Timer & Controls */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <label style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 10.5, color: 'var(--muted)', cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={syncTimelinePlay}
            disabled={phase !== 'idle'}
            onChange={(e) => setSyncTimelinePlay(e.target.checked)}
          />
          <span>Phát Timeline khi thu</span>
        </label>

        {phase === 'countdown' && (
          <span className="mono" style={{ fontSize: 14, fontWeight: 800, color: 'var(--amber)' }}>
            Chuẩn bị... {countdown}
          </span>
        )}
        {phase === 'recording' && (
          <span className="mono" style={{ fontSize: 12, fontWeight: 700, color: 'var(--rose)' }}>
            ● REC {elapsedSec.toFixed(1)}s
          </span>
        )}
        {phase === 'uploading' && (
          <span style={{ fontSize: 11, color: 'var(--accent)' }}>Đang chuẩn hóa 48kHz WAV...</span>
        )}
      </div>

      <div style={{ display: 'flex', gap: 6 }}>
        {phase === 'idle' ? (
          <button
            className="glass-btn glass-btn-primary"
            style={{ flex: 1, justifyContent: 'center', fontSize: 11.5 }}
            onClick={() => void handleStartRecord()}
          >
            <Mic size={13} /> Bắt Đầu Thu (Đếm 3-2-1)
          </button>
        ) : (
          <button
            className="glass-btn"
            style={{
              flex: 1,
              justifyContent: 'center',
              fontSize: 11.5,
              borderColor: 'var(--rose)',
              color: 'var(--rose)',
              backgroundColor: 'var(--rose-s)',
            }}
            disabled={phase === 'uploading'}
            onClick={handleStopRecord}
          >
            <Square size={12} fill="currentColor" /> {phase === 'countdown' ? 'Hủy Đếm Ngược' : 'Dừng & Chèn Timeline'}
          </button>
        )}
      </div>

      {micError && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 10.5, color: 'var(--rose)', lineHeight: 1.35 }}>
          <MicOff size={12} style={{ flexShrink: 0 }} />
          <span>{micError}</span>
        </div>
      )}
    </div>
  );
};
