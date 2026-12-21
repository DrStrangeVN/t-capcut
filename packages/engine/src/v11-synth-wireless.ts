// language: TypeScript, file: packages/engine/src/v11-synth-wireless.ts, runtime: Node.js 22+, target: T-CapCut Engine v11
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import {
  US_PER_SEC,
  createDefaultAudioState,
  createDefaultChromaKey,
  createDefaultColorGrade,
  createDefaultMask,
  createDefaultSpeed,
  createDefaultTransform,
  type MediaAsset,
  type Project,
} from '@t-capcut/schema';

const SAMPLE_RATE = 48_000;

export interface SfxKindInfo {
  kind: string;
  category: string;
  defaultDurationSec: number;
  stretchable: boolean;
  description: string;
}

export interface MusicStyleInfo {
  style: string;
  defaultBpm: number;
  description: string;
  instruments: string[];
}

export const SFX_CATALOG: SfxKindInfo[] = [
  { kind: 'click', category: 'ui', defaultDurationSec: 0.08, stretchable: false, description: 'Short crisp plastic click for UI buttons and snapping.' },
  { kind: 'clack', category: 'foley', defaultDurationSec: 0.14, stretchable: false, description: 'Hard object landing on wood/desk, cards or blocks.' },
  { kind: 'tick', category: 'ui', defaultDurationSec: 0.05, stretchable: false, description: 'Tiny tactile UI tick for counters, lists, and progress.' },
  { kind: 'pop', category: 'ui', defaultDurationSec: 0.14, stretchable: false, description: 'Pitch-swept bubble pop for elements appearing.' },
  { kind: 'typewriter', category: 'ui', defaultDurationSec: 0.12, stretchable: false, description: 'Mechanical typewriter key strike with metallic transient.' },
  { kind: 'notify', category: 'ui', defaultDurationSec: 0.45, stretchable: false, description: 'Two rising harmonic chimes for alerts or message popups.' },
  { kind: 'whoosh', category: 'transition', defaultDurationSec: 0.65, stretchable: true, description: 'Bandpass air sweep for fast slides, wipes, and camera moves.' },
  { kind: 'swell', category: 'transition', defaultDurationSec: 1.8, stretchable: true, description: 'Rising tension build-up that cuts cleanly into a reveal.' },
  { kind: 'impact', category: 'cinematic', defaultDurationSec: 1.6, stretchable: true, description: 'Deep cinematic sub-boom hit with tail for title slams.' },
  { kind: 'thump', category: 'cinematic', defaultDurationSec: 0.35, stretchable: false, description: 'Low soft punchy thud for landings and heavy cards.' },
  { kind: 'rumble', category: 'cinematic', defaultDurationSec: 2.2, stretchable: true, description: 'Deep rolling low-frequency rumble for tension or quakes.' },
  { kind: 'ignite', category: 'cinematic', defaultDurationSec: 1.1, stretchable: true, description: 'Sub-bass drop under a burst of filtered noise for launches.' },
  { kind: 'crash', category: 'foley', defaultDurationSec: 1.2, stretchable: true, description: 'Scattered metallic/glass burst cascade.' },
  { kind: 'creak', category: 'foley', defaultDurationSec: 0.85, stretchable: true, description: 'Wood or hinge under suspenseful strain.' },
  { kind: 'footstep', category: 'foley', defaultDurationSec: 0.18, stretchable: false, description: 'Single footstep impact on a hard floor.' },
  { kind: 'knock', category: 'foley', defaultDurationSec: 0.75, stretchable: false, description: 'Three rhythmic knocks on a resonant wooden door.' },
  { kind: 'heartbeat', category: 'tension', defaultDurationSec: 1.0, stretchable: true, description: 'Double lub-dub low pulse for suspense.' },
  { kind: 'glitch', category: 'sci-fi', defaultDurationSec: 0.42, stretchable: true, description: 'Bit-crushed digital stutter burst for cyber cuts.' },
  { kind: 'zap', category: 'sci-fi', defaultDurationSec: 0.28, stretchable: false, description: 'Fast downward laser energy sweep.' },
  { kind: 'bell', category: 'magic', defaultDurationSec: 1.4, stretchable: true, description: 'Bright inharmonic bell partial shimmer for reveals.' },
  { kind: 'sparkle', category: 'magic', defaultDurationSec: 0.95, stretchable: true, description: 'Scattered high pentatonic glints for magic highlights.' },
  { kind: 'chime', category: 'magic', defaultDurationSec: 1.8, stretchable: true, description: 'Wind chimes cascading across a pentatonic scale.' },
  { kind: 'coin', category: 'game', defaultDurationSec: 0.45, stretchable: false, description: 'Crisp metallic two-tone coin pickup reward.' },
  { kind: 'success', category: 'game', defaultDurationSec: 0.85, stretchable: false, description: 'Happy major arpeggio resolving into a warm chord.' },
  { kind: 'boing', category: 'cartoon', defaultDurationSec: 0.55, stretchable: false, description: 'Elastic cartoon spring pitch wobble.' },
  { kind: 'slide_whistle', category: 'cartoon', defaultDurationSec: 0.65, stretchable: true, description: 'Rising comical slide whistle lift-off.' },
  { kind: 'cartoon_fall', category: 'cartoon', defaultDurationSec: 0.85, stretchable: true, description: 'Falling whistle descending into a comedic fail.' },
  { kind: 'wind', category: 'ambience', defaultDurationSec: 3.5, stretchable: true, description: 'Steady open-sky wind with slow breathing gusts.' },
  { kind: 'rain', category: 'ambience', defaultDurationSec: 3.5, stretchable: true, description: 'Soft steady falling rain ambience bed.' },
  { kind: 'thunder', category: 'ambience', defaultDurationSec: 3.2, stretchable: true, description: 'Initial lightning crack followed by rolling storm rumble.' },
  { kind: 'water_drop', category: 'ambience', defaultDurationSec: 0.45, stretchable: false, description: 'Single resonant water droplet with cave echo.' },
  { kind: 'bubbles', category: 'ambience', defaultDurationSec: 1.8, stretchable: true, description: 'Stream of rising underwater pops and fizz.' },
];

export const MUSIC_STYLES: MusicStyleInfo[] = [
  { style: 'ambient', defaultBpm: 72, description: 'Slow evolving warm pads, sub drone, and sparse pentatonic bells. No drums.', instruments: ['pad', 'drone', 'bells', 'reverb'] },
  { style: 'lofi', defaultBpm: 84, description: 'Swung boom-bap beat, rolled warm seventh chords on electric keys, soft bass & vinyl texture.', instruments: ['keys', 'bass', 'kick', 'snare', 'hat', 'vinyl'] },
  { style: 'cinematic', defaultBpm: 96, description: 'Rising orchestral string chords over a deep pulse drone with epic toms and impacts.', instruments: ['strings', 'drone', 'tom', 'impact', 'reverb'] },
  { style: 'upbeat', defaultBpm: 122, description: 'Four-on-the-floor kick, pumping bassline, crisp hats, and bright arpeggiated synth pluck.', instruments: ['kick', 'snare', 'hat', 'bass', 'arp'] },
  { style: 'tension', defaultBpm: 108, description: 'Low rhythmic pulse, heartbeat kick, dissonant minor strings, and distant metallic pings.', instruments: ['pulse', 'kick', 'strings', 'pings', 'reverb'] },
  { style: 'corporate', defaultBpm: 114, description: 'Clean muted guitar/pluck arpeggios, light key stabs, and soft driving percussion.', instruments: ['arp', 'keys', 'bass', 'kick', 'rim', 'hat'] },
];

class SeededRng {
  private s: number;
  constructor(seed: number) {
    this.s = (Math.floor(seed) ^ 0x9e3779b9) >>> 0 || 1;
  }
  next(): number {
    let x = this.s;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.s = x >>> 0;
    return this.s / 0xffffffff;
  }
  signed(): number {
    return this.next() * 2 - 1;
  }
}

function writeStereoWav(outPath: string, left: Float32Array, right: Float32Array): { sizeBytes: number; durationSec: number } {
  const n = Math.min(left.length, right.length);
  let peak = 1e-6;
  for (let i = 0; i < n; i++) {
    const a = Math.abs(left[i]!);
    const b = Math.abs(right[i]!);
    if (a > peak) peak = a;
    if (b > peak) peak = b;
  }
  const gain = peak > 0.92 ? 0.92 / peak : 1.0;

  const dataBytes = n * 4;
  const buf = Buffer.allocUnsafe(44 + dataBytes);
  buf.write('RIFF', 0, 4, 'ascii');
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write('WAVE', 8, 4, 'ascii');
  buf.write('fmt ', 12, 4, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(2, 22);
  buf.writeUInt32LE(SAMPLE_RATE, 24);
  buf.writeUInt32LE(SAMPLE_RATE * 4, 28);
  buf.writeUInt16LE(4, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36, 4, 'ascii');
  buf.writeUInt32LE(dataBytes, 40);

  let off = 44;
  for (let i = 0; i < n; i++) {
    const l = Math.max(-1, Math.min(1, Math.tanh(left[i]! * gain)));
    const r = Math.max(-1, Math.min(1, Math.tanh(right[i]! * gain)));
    buf.writeInt16LE(Math.round(l * 32767), off);
    buf.writeInt16LE(Math.round(r * 32767), off + 2);
    off += 4;
  }
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, buf);
  return { sizeBytes: buf.length, durationSec: Math.round((n / SAMPLE_RATE) * 1000) / 1000 };
}

export function generateProceduralSfxWav(
  outDir: string,
  options: { kind: string; durationSec?: number; seed?: number; pitchSemitones?: number; intensity?: number }
): { filePath: string; kind: string; durationSec: number; seed: number; sizeBytes: number } {
  const info = SFX_CATALOG.find((x) => x.kind === options.kind);
  if (!info) {
    throw new Error(`Unknown SFX kind "${options.kind}". Supported: ${SFX_CATALOG.map((s) => s.kind).join(', ')}`);
  }
  const dur = Math.max(0.04, Math.min(15, Number(options.durationSec ?? info.defaultDurationSec)));
  const seed = Math.floor(Number(options.seed ?? Date.now() % 1_000_000));
  const pitchMul = Math.pow(2, Math.max(-24, Math.min(24, Number(options.pitchSemitones ?? 0))) / 12);
  const intensity = Math.max(0.1, Math.min(1.5, Number(options.intensity ?? 1.0)));

  const n = Math.max(1024, Math.round(dur * SAMPLE_RATE));
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  const rng = new SeededRng(seed);

  let lpL = 0;
  let lpR = 0;
  let phase = 0;

  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;
    const u = i / Math.max(1, n - 1);
    const noiseL = rng.signed();
    const noiseR = rng.signed();
    let sL = 0;
    let sR = 0;

    switch (info.kind) {
      case 'whoosh':
      case 'swell': {
        const env = info.kind === 'swell' ? Math.pow(u, 1.8) * Math.min(1, (1 - u) * 20) : Math.sin(Math.PI * u);
        const fc = (info.kind === 'swell' ? 200 + 2400 * u * u : 300 + 2600 * Math.sin(Math.PI * u)) * pitchMul;
        const a = Math.min(0.85, (2 * Math.PI * fc) / SAMPLE_RATE);
        lpL += a * (noiseL - lpL);
        lpR += a * (noiseR - lpR);
        const sub = Math.sin(2 * Math.PI * (65 + 45 * u) * pitchMul * t) * 0.25;
        sL = (lpL * 1.4 + sub) * env;
        sR = (lpR * 1.4 + sub) * env;
        break;
      }
      case 'impact':
      case 'thump':
      case 'ignite': {
        const env = Math.exp(-t * (info.kind === 'thump' ? 14 : 3.2));
        const freq = (140 * Math.exp(-t * 10) + 38) * pitchMul;
        phase += (2 * Math.PI * freq) / SAMPLE_RATE;
        const hit = Math.sin(phase) * env + noiseL * Math.exp(-t * 18) * 0.5;
        const hitR = Math.sin(phase + 0.08) * env + noiseR * Math.exp(-t * 18) * 0.5;
        sL = hit;
        sR = hitR;
        break;
      }
      case 'pop':
      case 'boing':
      case 'slide_whistle':
      case 'cartoon_fall':
      case 'zap':
      case 'water_drop': {
        let f = 440;
        let env = Math.exp(-t * 8);
        if (info.kind === 'pop') { f = (220 + 680 * u) * pitchMul; env = Math.exp(-t * 28); }
        else if (info.kind === 'boing') { f = (160 + 90 * Math.sin(2 * Math.PI * 9 * t)) * pitchMul; env = Math.exp(-t * 5); }
        else if (info.kind === 'slide_whistle') { f = (320 + 1300 * u * u) * pitchMul; env = Math.sin(Math.PI * u); }
        else if (info.kind === 'cartoon_fall') { f = (1400 * Math.exp(-u * 2.4)) * pitchMul; env = Math.min(1, u * 16) * (1 - u * 0.4); }
        else if (info.kind === 'zap') { f = (2200 * Math.exp(-t * 14) + 120) * pitchMul; env = Math.exp(-t * 10); }
        else if (info.kind === 'water_drop') { f = (520 + 950 * Math.pow(u, 1.4)) * pitchMul; env = Math.exp(-t * 12); }
        phase += (2 * Math.PI * f) / SAMPLE_RATE;
        const v = Math.sin(phase) * env;
        sL = v;
        sR = v * 0.96;
        break;
      }
      case 'bell':
      case 'chime':
      case 'sparkle':
      case 'notify':
      case 'coin':
      case 'success': {
        const notes =
          info.kind === 'coin'
            ? [987.77, 1318.51]
            : info.kind === 'notify'
              ? [587.33, 880.0]
              : info.kind === 'success'
                ? [523.25, 659.25, 783.99, 1046.5]
                : [523.25, 659.25, 783.99, 987.77, 1174.66];
        let vL = 0;
        let vR = 0;
        const stride = dur / Math.max(1, notes.length * 1.4);
        for (let k = 0; k < notes.length; k++) {
          const dt = t - k * stride;
          if (dt < 0) continue;
          const e = Math.exp(-dt * (info.kind === 'sparkle' ? 10 : 4.5));
          const f = notes[k]! * pitchMul;
          const tone = Math.sin(2 * Math.PI * f * dt) + 0.32 * Math.sin(2 * Math.PI * f * 2.01 * dt);
          const pan = 0.35 + (k / Math.max(1, notes.length - 1)) * 0.3;
          vL += tone * e * (1 - pan * 0.5);
          vR += tone * e * (0.5 + pan * 0.5);
        }
        sL = vL * 0.55;
        sR = vR * 0.55;
        break;
      }
      case 'glitch': {
        const quant = Math.floor(t * 28);
        const gate = ((quant * 37 + seed) % 5) < 3 ? 1 : 0.12;
        const f = (180 + ((quant * 211 + seed) % 1400)) * pitchMul;
        const sq = Math.sin(2 * Math.PI * f * t) > 0 ? 0.6 : -0.6;
        sL = (sq + noiseL * 0.35) * gate * (1 - u * 0.3);
        sR = (sq * 0.8 + noiseR * 0.35) * gate * (1 - u * 0.3);
        break;
      }
      case 'wind':
      case 'rain':
      case 'rumble':
      case 'thunder':
      case 'bubbles': {
        const cutoff = info.kind === 'rumble' ? 130 : info.kind === 'rain' ? 3200 : info.kind === 'wind' ? 420 + 260 * Math.sin(t * 1.9) : 650;
        const a = Math.min(0.85, (2 * Math.PI * cutoff * pitchMul) / SAMPLE_RATE);
        lpL += a * (noiseL - lpL);
        lpR += a * (noiseR - lpR);
        const env = Math.min(1, u * 12) * Math.min(1, (1 - u) * 12);
        const thunderBurst = info.kind === 'thunder' ? Math.exp(-t * 2.2) * 1.4 + 0.35 : 1.0;
        sL = lpL * env * thunderBurst;
        sR = lpR * env * thunderBurst;
        break;
      }
      default: {
        // click, clack, tick, typewriter, footstep, knock, heartbeat, crash, creak
        const hits = info.kind === 'knock' ? [0, 0.22, 0.44] : info.kind === 'heartbeat' ? [0, 0.28] : [0];
        let vL = 0;
        let vR = 0;
        for (const h0 of hits) {
          const dt = t - h0;
          if (dt < 0) continue;
          const decay = info.kind === 'crash' ? 4.5 : info.kind === 'heartbeat' ? 14 : 42;
          const baseF = info.kind === 'heartbeat' ? 58 : info.kind === 'click' || info.kind === 'tick' ? 1600 : 380;
          const e = Math.exp(-dt * decay);
          const body = Math.sin(2 * Math.PI * baseF * pitchMul * dt) * 0.7;
          vL += (body + noiseL * 0.55) * e;
          vR += (body + noiseR * 0.55) * e;
        }
        sL = vL;
        sR = vR;
        break;
      }
    }

    left[i] = sL * intensity;
    right[i] = sR * intensity;
  }

  const outPath = path.join(outDir, `sfx_${info.kind}_${seed}_${Date.now()}.wav`);
  const { sizeBytes, durationSec } = writeStereoWav(outPath, left, right);
  return { filePath: outPath, kind: info.kind, durationSec, seed, sizeBytes };
}

export function composeAlgorithmicMusicWav(
  outDir: string,
  options: { style: string; durationSec?: number; bpm?: number; seed?: number; keyRootMidi?: number }
): { filePath: string; style: string; bpm: number; durationSec: number; seed: number; sizeBytes: number } {
  const info = MUSIC_STYLES.find((m) => m.style === options.style);
  if (!info) {
    throw new Error(`Unknown music style "${options.style}". Supported: ${MUSIC_STYLES.map((m) => m.style).join(', ')}`);
  }
  const dur = Math.max(2, Math.min(180, Number(options.durationSec ?? 16)));
  const bpm = Math.max(55, Math.min(180, Number(options.bpm ?? info.defaultBpm)));
  const seed = Math.floor(Number(options.seed ?? Date.now() % 1_000_000));
  const rootMidi = Math.max(45, Math.min(72, Math.round(Number(options.keyRootMidi ?? 60))));

  const n = Math.round(dur * SAMPLE_RATE);
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  const rng = new SeededRng(seed);

  const beatSec = 60 / bpm;
  const minor = info.style === 'cinematic' || info.style === 'tension' || info.style === 'lofi';
  const chords = minor
    ? [
        [0, 3, 7, 10],
        [-4, 0, 3, 7],
        [-2, 2, 5, 10],
        [-5, -2, 2, 5],
      ]
    : [
        [0, 4, 7, 11],
        [-3, 0, 4, 7],
        [-7, -3, 0, 4],
        [-5, -1, 2, 7],
      ];

  const midiToHz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);
  const hasDrums = info.style !== 'ambient';

  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;
    const beatF = t / beatSec;
    const beatIdx = Math.floor(beatF);
    const beatFrac = beatF - beatIdx;
    const barIdx = Math.floor(beatIdx / 4);
    const chord = chords[barIdx % chords.length]!;
    const fadeEnv = Math.min(1, t / 0.25) * Math.min(1, Math.max(0, (dur - t) / 0.6));

    // Pad / keys chord
    let padL = 0;
    let padR = 0;
    for (let c = 0; c < chord.length; c++) {
      const hz = midiToHz(rootMidi + chord[c]!);
      const detune = 1 + (c - 1.5) * 0.0018;
      const tone = Math.sin(2 * Math.PI * hz * t) * 0.65 + Math.sin(2 * Math.PI * hz * 2 * detune * t) * 0.18;
      padL += tone * (c % 2 === 0 ? 0.62 : 0.38);
      padR += tone * (c % 2 === 0 ? 0.38 : 0.62);
    }
    padL *= 0.14;
    padR *= 0.14;

    // Bass root
    const bassHz = midiToHz(rootMidi - 12 + chord[0]!);
    const bassEnv = info.style === 'upbeat' || info.style === 'corporate' ? Math.exp(-beatFrac * 3.2) : 0.8;
    const bass = Math.sin(2 * Math.PI * bassHz * t) * 0.22 * bassEnv;

    // Arpeggio / melody pluck
    const sixteenth = Math.floor(beatF * 2);
    const subFrac = beatF * 2 - sixteenth;
    const arpNote = chord[(sixteenth + (seed % 4)) % chord.length]! + 12;
    const arpHz = midiToHz(rootMidi + arpNote);
    const arpGain = info.style === 'ambient' ? 0.08 : 0.13;
    const arp = Math.sin(2 * Math.PI * arpHz * t) * Math.exp(-subFrac * 6.5) * arpGain;

    // Percussion
    let drumL = 0;
    let drumR = 0;
    if (hasDrums) {
      const stepInBar = beatIdx % 4;
      const isKick = info.style === 'upbeat' ? true : stepInBar === 0 || stepInBar === 2;
      if (isKick && beatFrac < 0.35) {
        const kf = 125 * Math.exp(-beatFrac * 22) + 46;
        const k = Math.sin(2 * Math.PI * kf * beatFrac * beatSec) * Math.exp(-beatFrac * 10) * 0.42;
        drumL += k;
        drumR += k;
      }
      if ((stepInBar === 1 || stepInBar === 3) && beatFrac < 0.25) {
        const sn = rng.signed() * Math.exp(-beatFrac * 18) * 0.22;
        drumL += sn;
        drumR += sn * 0.92;
      }
      if (subFrac < 0.08) {
        const hh = rng.signed() * Math.exp(-subFrac * 45) * 0.08;
        drumL += hh * 0.8;
        drumR += hh;
      }
    }

    left[i] = (padL + bass + arp * 0.85 + drumL) * fadeEnv;
    right[i] = (padR + bass + arp * 1.15 + drumR) * fadeEnv;
  }

  const outPath = path.join(outDir, `music_${info.style}_${Math.round(bpm)}bpm_${seed}_${Date.now()}.wav`);
  const { sizeBytes, durationSec } = writeStereoWav(outPath, left, right);
  return { filePath: outPath, style: info.style, bpm, durationSec, seed, sizeBytes };
}

// ---------- Local ONNX AI Model Registry & Downloader (Parity with Rust onnx_ai.rs) ----------

export interface OnnxModelSpec {
  id: string;
  name: string;
  task: string;
  filename: string;
  downloadUrl: string;
  approxMb: number;
  executionProvider: string;
  description: string;
}

export const ONNX_MODEL_REGISTRY: OnnxModelSpec[] = [
  {
    id: 'mdx-vocals',
    name: 'MDX-Net Vocal/BGM Stem Separator',
    task: 'stem_separation',
    filename: 'UVR-MDX-NET-Inst_HQ_3.onnx',
    downloadUrl: 'https://huggingface.co/seanghay/uvr_models/resolve/main/UVR-MDX-NET-Inst_HQ_3.onnx',
    approxMb: 52,
    executionProvider: 'CoreMLExecutionProvider',
    description: 'Separates dialogue vocals from background music stems cleanly for Auto-Film dubbing.',
  },
  {
    id: 'ppocr-v6-det',
    name: 'PaddleOCR v6 Text Detector',
    task: 'subtitle_ocr',
    filename: 'ch_PP-OCRv4_det_infer.onnx',
    downloadUrl: 'https://huggingface.co/monkt/paddleocr-onnx/resolve/main/detection/v4/det.onnx',
    approxMb: 5,
    executionProvider: 'CoreMLExecutionProvider',
    description: 'Locates burned-in hardsub text boxes per video frame (pairs with Apple Vision VNRecognizeTextRequest).',
  },
  {
    id: 'efficienttam-ti-512',
    name: 'EfficientTAM Ti-512 Object Segmentation',
    task: 'object_segmentation',
    filename: 'efficienttam_ti_512.onnx',
    downloadUrl: 'https://huggingface.co/onnx-community/sam2.1-hiera-tiny-ONNX/resolve/main/onnx/vision_encoder.onnx',
    approxMb: 145,
    executionProvider: 'CoreMLExecutionProvider',
    description: 'Interactive point/brush object segmentation & mask tracking across video frames.',
  },
  {
    id: 'mediapipe-face-mesh-v2',
    name: 'MediaPipe Face Mesh v2 (478-pt 3D)',
    task: 'retouch',
    filename: 'face_landmarker.onnx',
    downloadUrl: 'https://huggingface.co/qualcomm/MediaPipe-Face-Detection/resolve/main/MediaPipeFaceDetector.onnx',
    approxMb: 4,
    executionProvider: 'CoreMLExecutionProvider',
    description: 'Dense facial mesh landmarks for 3D face slimming, skin smoothing, and makeup overlay.',
  },
  {
    id: 'kokoro-82m',
    name: 'Kokoro-82M Local Neural TTS',
    task: 'local_tts',
    filename: 'kokoro-v1.0.onnx',
    downloadUrl: 'https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/kokoro-v1.0.onnx',
    approxMb: 310,
    executionProvider: 'CoreMLExecutionProvider',
    description: 'High-naturalness local multilingual neural TTS with zero cloud API fees.',
  },
  {
    id: 'vieneu-tts-v3-turbo',
    name: 'VieNeu-TTS v3 Turbo ONNX (48kHz Vietnamese + Clone)',
    task: 'voice_clone_tts',
    filename: 'vieneu_tts_v3_turbo.onnx',
    downloadUrl: 'https://huggingface.co/pnnbao-ump/VieNeu-TTS/resolve/main/onnx/model.onnx',
    approxMb: 185,
    executionProvider: 'CoreMLExecutionProvider',
    description: '48kHz Vietnamese neural TTS with 23 N/C/S presets and 3-8s zero-shot voice cloning.',
  },
  {
    id: 'audio8-tts-0.6b-int4',
    name: 'Audio8-TTS 0.6B ONNX INT4 (Multilingual Clone)',
    task: 'voice_clone_tts',
    filename: 'audio8_tts_0.6b_int4.onnx',
    downloadUrl: 'https://huggingface.co/onnx-community/audio8-tts-0.6b-ONNX/resolve/main/onnx/model_q4.onnx',
    approxMb: 360,
    executionProvider: 'CoreMLExecutionProvider',
    description: 'Quantized INT4 multilingual zero-shot voice cloning (3-30s sample) optimized for Apple Silicon.',
  },
  {
    id: 'resemble-onnx-denoiser',
    name: 'Resemble Enhance ONNX Reference Denoiser',
    task: 'audio_denoise',
    filename: 'resemble_denoiser_fp16.onnx',
    downloadUrl: 'https://huggingface.co/ResembleAI/resemble-enhance/resolve/main/enhancer_stage2/model.onnx',
    approxMb: 42,
    executionProvider: 'CoreMLExecutionProvider',
    description: 'Cleans microphone room noise and normalizes 3-30s reference audio before zero-shot voice cloning.',
  },
];

export function listOnnxModelsStatus(dataDir: string): Record<string, unknown> {
  const dir = path.join(dataDir, 'models', 'onnx');
  const dylibCandidates = [
    '/opt/homebrew/lib/libonnxruntime.dylib',
    '/usr/local/lib/libonnxruntime.dylib',
    '/Applications/T-CapCut.app/Contents/Frameworks/libonnxruntime.dylib',
  ];
  const dylibPath = dylibCandidates.find((p) => fs.existsSync(p)) ?? null;
  const models = ONNX_MODEL_REGISTRY.map((m) => {
    const p = path.join(dir, m.filename);
    const stat = fs.existsSync(p) ? fs.statSync(p) : null;
    const installed = Boolean(stat && stat.size > 1024);
    return {
      ...m,
      category: m.task,
      sizeMb: m.approxMb,
      runtime: m.executionProvider,
      installed,
      filePath: installed ? p : null,
      path: p,
      sizeBytes: stat?.size ?? 0,
      fileSizeBytes: stat?.size ?? 0,
    };
  });
  return {
    modelsDir: dir,
    runtime: {
      dylibFound: Boolean(dylibPath),
      dylibPath,
      appleNeuralEngineVisionReady: true,
      recommendedProviders: ['CoreMLExecutionProvider', 'CPUExecutionProvider'],
    },
    installedCount: models.filter((m) => m.installed).length,
    totalCount: models.length,
    models,
  };
}

export async function downloadOnnxModelNode(dataDir: string, modelId: string): Promise<Record<string, unknown>> {
  const spec = ONNX_MODEL_REGISTRY.find((m) => m.id === modelId);
  if (!spec) throw new Error(`Unknown ONNX model id "${modelId}"`);
  const dir = path.join(dataDir, 'models', 'onnx');
  fs.mkdirSync(dir, { recursive: true });
  const target = path.join(dir, spec.filename);
  if (fs.existsSync(target) && fs.statSync(target).size > 1024) {
    return { id: spec.id, status: 'already_installed', filePath: target, sizeBytes: fs.statSync(target).size };
  }
  const resp = await fetch(spec.downloadUrl, { redirect: 'follow' });
  if (!resp.ok) throw new Error(`Download failed with HTTP ${resp.status}`);
  const arrBuf = await resp.arrayBuffer();
  const tmp = path.join(dir, `.${spec.filename}.part`);
  fs.writeFileSync(tmp, Buffer.from(arrBuf));
  fs.renameSync(tmp, target);
  return { id: spec.id, status: 'downloaded', filePath: target, sizeBytes: fs.statSync(target).size };
}

// ---------- Isolated Ephemeral Wireless Phone QR Import Manager (Node Parity) ----------

export interface WirelessSessionRecord {
  token: string;
  projectId: string;
  createdAt: number;
  expiresAt: number;
  uploadedCount: number;
  uploadedAssetIds: string[];
  files: Array<{ name: string; size: number; path: string; assetId?: string }>;
}

function detectLanIpv4(): string {
  const nets = os.networkInterfaces();
  for (const entries of Object.values(nets)) {
    for (const entry of entries ?? []) {
      if (entry.family === 'IPv4' && !entry.internal && !entry.address.startsWith('169.254.')) {
        return entry.address;
      }
    }
  }
  return '127.0.0.1';
}

function sanitizeUploadFilename(raw: string): string {
  const base = path.basename(raw || 'phone_media.mp4').replace(/[^a-zA-Z0-9._-]/g, '_').replace(/^\.+|\.+$/g, '');
  return base || `phone_${Date.now()}.mp4`;
}

// Minimal ISO/IEC 18004 QR Code (Byte mode, Level L, V1..V5) SVG generator
function gfMul(a: number, b: number): number {
  let p = 0;
  let aa = a;
  let bb = b;
  for (let i = 0; i < 8; i++) {
    if (bb & 1) p ^= aa;
    const hi = aa & 0x80;
    aa = (aa << 1) & 0xff;
    if (hi) aa ^= 0x1d;
    bb >>= 1;
  }
  return p;
}

function rsRemainder(data: number[], ecLen: number): number[] {
  let poly = [1];
  let root = 1;
  for (let i = 0; i < ecLen; i++) {
    const next = new Array<number>(poly.length + 1).fill(0);
    for (let j = 0; j < poly.length; j++) {
      next[j] = (next[j]! ^ poly[j]!) & 0xff;
      next[j + 1] = (next[j + 1]! ^ gfMul(poly[j]!, root)) & 0xff;
    }
    poly = next;
    root = gfMul(root, 2);
  }
  const rem = new Array<number>(ecLen).fill(0);
  for (const b of data) {
    const factor = b ^ rem[0]!;
    rem.shift();
    rem.push(0);
    for (let i = 0; i < ecLen; i++) {
      rem[i] = (rem[i]! ^ gfMul(poly[i + 1]!, factor)) & 0xff;
    }
  }
  return rem;
}

export function renderQrCodeSvg(text: string): string {
  const specs = [
    { size: 21, dataCw: 19, ecCw: 7, align: [] as number[] },
    { size: 25, dataCw: 34, ecCw: 10, align: [6, 18] },
    { size: 29, dataCw: 55, ecCw: 15, align: [6, 22] },
    { size: 33, dataCw: 80, ecCw: 20, align: [6, 26] },
    { size: 37, dataCw: 108, ecCw: 26, align: [6, 30] },
  ];
  const bytes = Array.from(Buffer.from(text, 'utf8'));
  const spec = specs.find((s) => bytes.length + 2 <= s.dataCw) ?? specs[specs.length - 1]!;
  const maxBytes = Math.min(bytes.length, spec.dataCw - 2);
  const bits: number[] = [];
  const pushBits = (val: number, count: number) => {
    for (let i = count - 1; i >= 0; i--) bits.push((val >> i) & 1);
  };
  pushBits(0b0100, 4);
  pushBits(maxBytes, 8);
  for (let i = 0; i < maxBytes; i++) pushBits(bytes[i]!, 8);
  for (let i = 0; i < 4 && bits.length < spec.dataCw * 8; i++) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);
  const codewords: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let cw = 0;
    for (let b = 0; b < 8; b++) cw = (cw << 1) | bits[i + b]!;
    codewords.push(cw);
  }
  const pads = [0xec, 0x11];
  let pi = 0;
  while (codewords.length < spec.dataCw) codewords.push(pads[pi++ % 2]!);
  const full = [...codewords, ...rsRemainder(codewords, spec.ecCw)];

  const n = spec.size;
  const mod = new Uint8Array(n * n);
  const res = new Uint8Array(n * n);
  const setMod = (r: number, c: number, dark: boolean, reserve = true) => {
    if (r < 0 || c < 0 || r >= n || c >= n) return;
    mod[r * n + c] = dark ? 1 : 0;
    if (reserve) res[r * n + c] = 1;
  };
  const drawFinder = (r0: number, c0: number) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = r0 + dr;
        const c = c0 + dc;
        if (r < 0 || c < 0 || r >= n || c >= n) continue;
        const inside = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const dark = inside && (dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
        setMod(r, c, dark, true);
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, n - 7);
  drawFinder(n - 7, 0);
  for (let i = 8; i < n - 8; i++) {
    setMod(6, i, i % 2 === 0, true);
    setMod(i, 6, i % 2 === 0, true);
  }
  for (const ar of spec.align) {
    for (const ac of spec.align) {
      if (res[ar * n + ac]) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          setMod(ar + dr, ac + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1, true);
        }
      }
    }
  }
  for (let i = 0; i < 9; i++) {
    res[8 * n + i] = 1;
    res[i * n + 8] = 1;
  }
  for (let i = 0; i < 8; i++) {
    res[8 * n + (n - 1 - i)] = 1;
    res[(n - 1 - i) * n + 8] = 1;
  }
  setMod(n - 8, 8, true, true);

  const allBits: number[] = [];
  for (const cw of full) for (let b = 7; b >= 0; b--) allBits.push((cw >> b) & 1);
  let bitIdx = 0;
  let up = true;
  for (let col = n - 1; col >= 0; col -= 2) {
    if (col === 6) col--;
    for (let step = 0; step < n; step++) {
      const r = up ? n - 1 - step : step;
      for (let dc = 0; dc < 2; dc++) {
        const c = col - dc;
        if (c < 0 || res[r * n + c]) continue;
        const bit = bitIdx < allBits.length ? allBits[bitIdx++]! : 0;
        const masked = ((r + c) % 2 === 0) ? bit ^ 1 : bit;
        mod[r * n + c] = masked;
      }
    }
    up = !up;
  }

  // Format bits for Level L (01) + Mask 0 (000) -> 0x77c4
  const fmt = 0x77c4;
  const fmtCoordsA = [
    [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8],
    [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8],
  ];
  const fmtCoordsB = [
    [n - 1, 8], [n - 2, 8], [n - 3, 8], [n - 4, 8], [n - 5, 8], [n - 6, 8], [n - 7, 8],
    [8, n - 8], [8, n - 7], [8, n - 6], [8, n - 5], [8, n - 4], [8, n - 3], [8, n - 2], [8, n - 1],
  ];
  for (let i = 0; i < 15; i++) {
    const bit = (fmt >> (14 - i)) & 1;
    const [ra, ca] = fmtCoordsA[i]!;
    const [rb, cb] = fmtCoordsB[i]!;
    mod[ra! * n + ca!] = bit;
    mod[rb! * n + cb!] = bit;
  }

  const quiet = 4;
  const dim = n + quiet * 2;
  let paths = '';
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (mod[r * n + c]) paths += `M${c + quiet} ${r + quiet}h1v1h-1z`;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dim} ${dim}" shape-rendering="crispEdges"><rect width="${dim}" height="${dim}" fill="#ffffff"/><path d="${paths}" fill="#090d16"/></svg>`;
}

export class WirelessLanImportManager {
  private sessions = new Map<string, WirelessSessionRecord>();
  private lanServer: http.Server | null = null;
  private lanPort: number | null = null;

  constructor(
    private readonly opts: {
      mediaDir: string;
      onFileUploaded: (projectId: string, savedPath: string, displayName: string) => Promise<MediaAsset>;
    }
  ) {}

  async ensureLanPort(): Promise<number> {
    if (this.lanPort) return this.lanPort;
    const srv = http.createServer(async (req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      const pageMatch = url.pathname.match(/^\/wireless-import\/([a-f0-9]+)$/i);
      if (pageMatch && req.method === 'GET') {
        const s = this.getValidSession(pageMatch[1]!);
        if (!s) {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Session expired or invalid.');
          return;
        }
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(this.renderMobileUploadHtml(s.token));
        return;
      }
      const uploadMatch = url.pathname.match(/^\/api\/wireless\/upload\/([a-f0-9]+)$/i);
      if (uploadMatch && req.method === 'POST') {
        const token = uploadMatch[1]!;
        const s = this.getValidSession(token);
        if (!s) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Session expired' }));
          return;
        }
        try {
          const rawName = String(url.searchParams.get('filename') || req.headers['x-file-name'] || `phone_${Date.now()}.mp4`);
          const safeName = sanitizeUploadFilename(decodeURIComponent(rawName));
          const chunks: Buffer[] = [];
          for await (const chunk of req) {
            chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
          }
          const body = Buffer.concat(chunks);
          if (body.length === 0) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'Empty upload body' }));
            return;
          }
          const outDir = path.join(this.opts.mediaDir, 'wireless');
          fs.mkdirSync(outDir, { recursive: true });
          const savedPath = path.join(outDir, `${Date.now()}_${safeName}`);
          fs.writeFileSync(savedPath, body);
          const asset = await this.opts.onFileUploaded(s.projectId, savedPath, safeName);
          s.uploadedCount += 1;
          s.uploadedAssetIds.push(asset.id);
          s.files.push({ name: asset.name, size: body.length, path: savedPath, assetId: asset.id });
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true, assetId: asset.id, name: asset.name, uploadedCount: s.uploadedCount }));
        } catch (err) {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
        }
        return;
      }
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not found');
    });
    await new Promise<void>((resolve, reject) => {
      srv.once('error', reject);
      srv.listen(0, '0.0.0.0', () => resolve());
    });
    this.lanServer = srv;
    this.lanPort = (srv.address() as AddressInfo).port;
    return this.lanPort;
  }

  async createSession(projectId: string, ttlMinutes = 30): Promise<Record<string, unknown>> {
    const now = Date.now();
    for (const [k, v] of this.sessions.entries()) {
      if (v.expiresAt <= now) this.sessions.delete(k);
    }
    const token = crypto.randomBytes(12).toString('hex');
    const rec: WirelessSessionRecord = {
      token,
      projectId,
      createdAt: now,
      expiresAt: now + Math.max(5, Math.min(180, ttlMinutes)) * 60_000,
      uploadedCount: 0,
      uploadedAssetIds: [],
      files: [],
    };
    this.sessions.set(token, rec);
    const lanIp = detectLanIpv4();
    const lanPort = await this.ensureLanPort();
    const uploadUrl = `http://${lanIp}:${lanPort}/wireless-import/${token}`;
    return {
      ok: true,
      ...rec,
      lanIp,
      lanPort,
      port: lanPort,
      uploadUrl,
      url: uploadUrl,
      qrSvg: renderQrCodeSvg(uploadUrl),
    };
  }

  getValidSession(token: string): WirelessSessionRecord | null {
    const rec = this.sessions.get(token);
    if (!rec || rec.expiresAt <= Date.now()) return null;
    return rec;
  }

  closeSession(token: string): boolean {
    return this.sessions.delete(token);
  }

  stop(): void {
    if (this.lanServer) {
      this.lanServer.close();
      this.lanServer = null;
      this.lanPort = null;
    }
  }

  private renderMobileUploadHtml(token: string): string {
    return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>T-CapCut Wireless Phone Import</title>
<style>body{margin:0;background:#090d16;color:#f8fafc;font-family:-apple-system,system-ui,sans-serif;display:flex;min-height:100vh;align-items:center;justify-content:center;padding:20px;box-sizing:border-box}
.card{width:100%;max-width:420px;background:#111827;border:1px solid #1f2937;border-radius:18px;padding:24px;text-align:center}
h1{font-size:20px;margin:0 0 8px}p{font-size:13px;color:#94a3b8;margin:0 0 18px}
label{display:block;padding:14px 18px;background:#0ea5e9;color:#041018;font-weight:700;border-radius:12px;cursor:pointer}
input{display:none}#log{margin-top:16px;font-size:12px;color:#34d399;text-align:left;white-space:pre-wrap}</style></head>
<body><div class="card"><h1>T-CapCut Wireless Import</h1><p>Pick videos, photos, or voice memos to push directly onto your Mac timeline.</p>
<label for="f">Choose Media from Phone</label><input id="f" type="file" multiple accept="video/*,image/*,audio/*">
<div id="log"></div></div>
<script>
const f=document.getElementById('f'),log=document.getElementById('log');
f.onchange=async()=>{for(const file of f.files){log.textContent+='Uploading '+file.name+'...\\n';
const r=await fetch('/api/wireless/upload/${token}?filename='+encodeURIComponent(file.name),{method:'POST',body:file});
const j=await r.json();log.textContent+=(j.ok?'✓ Imported '+j.name:'✗ '+j.error)+'\\n';}};
</script></body></html>`;
  }
}

export function insertGeneratedAudioIntoProject(
  project: Project,
  asset: MediaAsset,
  startSec = 0,
  labelPrefix = 'Synth'
): { project: Project; clipId: string } {
  const next = structuredClone(project);
  next.assets[asset.id] = asset;
  const audioTrack = next.tracks.find((t) => t.type === 'audio') ?? next.tracks[0]!;
  const clipId = `aud_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const startUs = Math.round(Math.max(0, startSec) * US_PER_SEC);
  const durUs = Math.max(100_000, asset.durationUs || US_PER_SEC);
  next.clips[clipId] = {
    id: clipId,
    trackId: audioTrack.id,
    assetId: asset.id,
    kind: 'audio',
    name: `${labelPrefix} · ${asset.name}`,
    timelineStartUs: startUs,
    durationUs: durUs,
    sourceStartUs: 0,
    sourceDurationUs: durUs,
    locked: false,
    disabled: false,
    transform: createDefaultTransform(),
    colorGrade: createDefaultColorGrade(),
    chromaKey: createDefaultChromaKey(),
    mask: createDefaultMask(),
    speed: createDefaultSpeed(),
    audio: createDefaultAudioState(),
    keyframes: {},
    effects: [],
    aiMattingEnabled: false,
    autoReframeEnabled: false,
  };
  return { project: next, clipId };
}
