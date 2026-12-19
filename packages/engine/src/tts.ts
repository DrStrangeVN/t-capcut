import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import https from 'node:https';
import path from 'node:path';
import { promisify } from 'node:util';
import { US_PER_SEC, type TranscriptSegment, type WordTimestamp } from '@t-capcut/schema';

const execFileAsync = promisify(execFile);
const EXEC_OPTS = { maxBuffer: 64 * 1024 * 1024 };

export type TtsProvider = 'edge-tts' | 'openai' | 'elevenlabs' | 'kokoro' | 'f5-tts' | 'macos-say' | 'auto';

export interface TtsVoiceOption {
  id: string;
  name: string;
  language: 'vi' | 'en';
  gender: 'female' | 'male';
  provider: Exclude<TtsProvider, 'auto'>;
  style?: string;
}

export interface TtsConfig {
  provider?: TtsProvider;
  voice?: string;
  language?: 'vi' | 'en';
  rate?: string; // e.g. '+0%', '+12%', '-8%'
  pitch?: string; // e.g. '+0Hz'
  apiKey?: string;
  endpoint?: string;
  model?: string;
  refAudioPath?: string; // for F5-TTS voice cloning
  refText?: string;
  fetchImpl?: typeof fetch;
}

export interface NeuralTtsResult {
  audioPath: string;
  durationUs: number;
  segment: TranscriptSegment;
  providerUsed: Exclude<TtsProvider, 'auto'>;
  voiceUsed: string;
  fallbackNotice?: string;
}

export const NEURAL_TTS_VOICES: TtsVoiceOption[] = [
  // Microsoft Edge Neural TTS (Free, high quality Vietnamese & English)
  { id: 'vi-VN-HoaiMyNeural', name: 'Hoài My (Edge Neural · Nữ Miền Nam/Chuẩn)', language: 'vi', gender: 'female', provider: 'edge-tts', style: 'Tự nhiên, truyền cảm' },
  { id: 'vi-VN-NamMinhNeural', name: 'Nam Minh (Edge Neural · Nam Trầm Ấm)', language: 'vi', gender: 'male', provider: 'edge-tts', style: 'Tin tức, Review, Podcast' },
  { id: 'en-US-AriaNeural', name: 'Aria (Edge Neural · US Female)', language: 'en', gender: 'female', provider: 'edge-tts', style: 'Expressive Creator' },
  { id: 'en-US-GuyNeural', name: 'Guy (Edge Neural · US Male)', language: 'en', gender: 'male', provider: 'edge-tts', style: 'Documentary & Tech' },
  { id: 'en-US-AndrewMultilingualNeural', name: 'Andrew Multilingual (Edge Neural)', language: 'en', gender: 'male', provider: 'edge-tts', style: 'Warm Narrator' },
  { id: 'en-US-EmmaMultilingualNeural', name: 'Emma Multilingual (Edge Neural)', language: 'en', gender: 'female', provider: 'edge-tts', style: 'Bright Vlog' },
  // OpenAI TTS BYOK
  { id: 'coral', name: 'Coral (OpenAI gpt-4o-mini-tts · Warm)', language: 'vi', gender: 'female', provider: 'openai', style: 'Đa ngôn ngữ, tự nhiên' },
  { id: 'nova', name: 'Nova (OpenAI TTS · Energetic)', language: 'vi', gender: 'female', provider: 'openai', style: 'Shorts & Quảng cáo' },
  { id: 'onyx', name: 'Onyx (OpenAI TTS · Deep Male)', language: 'vi', gender: 'male', provider: 'openai', style: 'Phim tài liệu' },
  { id: 'alloy', name: 'Alloy (OpenAI TTS · Neutral)', language: 'en', gender: 'female', provider: 'openai', style: 'Clean Balanced' },
  { id: 'echo', name: 'Echo (OpenAI TTS · Male)', language: 'en', gender: 'male', provider: 'openai', style: 'Podcast' },
  // ElevenLabs BYOK (Multilingual v2 supports crisp Vietnamese)
  { id: '21m00Tcm4TlvDq8ikWAM', name: 'Rachel (ElevenLabs Multilingual v2)', language: 'vi', gender: 'female', provider: 'elevenlabs', style: 'Studio Narrative' },
  { id: 'pNInz6obpgDQGcFmaJgB', name: 'Adam (ElevenLabs Multilingual v2)', language: 'vi', gender: 'male', provider: 'elevenlabs', style: 'Viral Shorts Deep' },
  { id: 'EXAVITQu4vr4xnSDxMaL', name: 'Bella (ElevenLabs Multilingual v2)', language: 'en', gender: 'female', provider: 'elevenlabs', style: 'Soft Conversational' },
  // Offline Kokoro-82M / F5-TTS local bridges
  { id: 'af_heart', name: 'Heart (Kokoro Local · US Female)', language: 'en', gender: 'female', provider: 'kokoro', style: 'Offline 82M Neural' },
  { id: 'am_michael', name: 'Michael (Kokoro Local · US Male)', language: 'en', gender: 'male', provider: 'kokoro', style: 'Offline 82M Neural' },
  { id: 'f5_default', name: 'F5-TTS Voice Clone (Local Offline)', language: 'vi', gender: 'female', provider: 'f5-tts', style: 'Clone giọng mẫu Offline' },
  // Built-in macOS Speech (zero-dependency fallback)
  { id: 'Linh', name: 'Linh (macOS Offline Say · Tiếng Việt)', language: 'vi', gender: 'female', provider: 'macos-say', style: '100% Offline macOS' },
  { id: 'Samantha', name: 'Samantha (macOS Offline Say · English)', language: 'en', gender: 'female', provider: 'macos-say', style: '100% Offline macOS' },
];

function findBin(name: string): string | null {
  const dirs = [
    ...(process.env.PATH || '').split(path.delimiter).filter(Boolean),
    '/opt/homebrew/bin',
    '/usr/local/bin',
    '/usr/bin',
  ];
  for (const d of dirs) {
    const p = path.join(d, name);
    if (fs.existsSync(p)) return p;
  }
  return null;
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

const EDGE_TRUSTED_CLIENT_TOKEN = '6A5AA1D4EAFF4E9FB37E23D68491D6F4';
const EDGE_CHROMIUM_FULL_VERSION = '143.0.3650.75';
const EDGE_CHROMIUM_MAJOR = '143';
const EDGE_SEC_MS_GEC_VERSION = `2-${EDGE_CHROMIUM_FULL_VERSION}`;

const SHA256_INITIAL = [
  0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
  0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
];
const SHA256_STATE = [
  0xfd9fbea2, 0x91243ce7, 0xbe499094, 0xcd2e1e0a,
  0x6c006f49, 0x04bd35ab, 0xfeb0a7e4, 0x03effbd2,
];
const SHA256_SCHEDULE = [
  0xeb24bf9e, 0x1558691f, 0xa0c09ee2, 0x0cfa32ba,
  0xa622ee8c, 0xd1dd9491, 0xc0dd25a0, 0xf9e70ab6,
  0xf0c31573, 0x7058ce4e, 0x7188e606, 0x00e5ab33,
  0xd258b060, 0x72766564,
];
const SHA256_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];
const SHA256_ADJ = 0xc9dc06a7;
const SHA256_BLOCK_K = [...SHA256_K.slice(0, 14), SHA256_ADJ, ...SHA256_K.slice(15)];
const SHA256_S0_ADJ = 0x059c0b80;
const SHA256_S1_ADJ = 0x000b92c0;
const CS64_COEFFS: Array<[number, number]> = [
  [0xe82e91b1, 0xb32700d0], [0x44de24c6, 0x88dff51d],
  [0x3beb65bc, 0x29514038], [0xc89c5933, 0xb328cbdf],
  [0x8d1ec211, 0xd405b4d5], [0x314ef5d5, 0x26e55f3c],
  [0xe92491b1, 0x607801c6], [0xf0a5b9d5, 0x82b2c1fb],
  [0x06064cf3, 0xfa51a3da], [0xda79fa60, 0x207cc464],
  [0xbed20560, 0x3c3c74f3], [0x89f9c9f8, 0xd2d14b61],
  [0x35fa38c6, 0xbb04a2c1], [0xcb49e3c6, 0xc5626167],
];

function rol16(v: number): number {
  return ((v << 16) | (v >>> 16)) >>> 0;
}
function rotr(v: number, n: number): number {
  return ((v >>> n) | (v << (32 - n))) >>> 0;
}
function smallSigma0(v: number): number {
  return (rotr(v, 7) ^ rotr(v, 18) ^ (v >>> 3)) >>> 0;
}
function smallSigma1(v: number): number {
  return (rotr(v, 17) ^ rotr(v, 19) ^ (v >>> 10)) >>> 0;
}

function sha256Rounds(state: number[], words: number[], firstRound = 0): number[] {
  let [a, b, c, d, e, f, g, h] = state;
  const K = firstRound === 14 ? SHA256_BLOCK_K : SHA256_K;
  for (let i = firstRound; i < 64; i++) {
    const s1 = (rotr(e!, 6) ^ rotr(e!, 11) ^ rotr(e!, 25)) >>> 0;
    const ch = (g! ^ (e! & (f! ^ g!))) >>> 0;
    const t1 = (h! + s1 + ch + K[i]! + words[i]!) >>> 0;
    const s0 = (rotr(a!, 2) ^ rotr(a!, 13) ^ rotr(a!, 22)) >>> 0;
    const maj = ((a! & b!) | (c! & (a! | b!))) >>> 0;
    const t2 = (s0 + maj) >>> 0;
    h = g;
    g = f;
    f = e;
    e = (d! + t1) >>> 0;
    d = c;
    c = b;
    b = a;
    a = (t1 + t2) >>> 0;
  }
  return [a!, b!, c!, d!, e!, f!, g!, h!];
}

function expandSha256Schedule(words: number[], firstWord = 16): void {
  for (let i = firstWord; i < 64; i++) {
    const w = (smallSigma1(words[i - 2]!) + words[i - 7]! + smallSigma0(words[i - 15]!) + words[i - 16]!) >>> 0;
    words.push(w);
  }
}

function edgeSha256Init(prefix7: Buffer): number[] {
  const words = new Array<number>(14).fill(0);
  words.push(((prefix7[0]! << 16) | (prefix7[1]! << 8) | prefix7[2]!) >>> 0);
  words.push(prefix7.readUInt32BE(3));
  for (let i = 16; i < 30; i++) {
    let v = SHA256_SCHEDULE[i - 16]!;
    if (i - 2 >= 14) {
      const s1 = smallSigma1(words[i - 2]!);
      v = (v + (i === 16 ? (s1 ^ SHA256_S1_ADJ) >>> 0 : s1)) >>> 0;
    }
    if (i - 7 >= 14) v = (v + words[i - 7]!) >>> 0;
    if (i - 15 >= 14) {
      const s0 = smallSigma0(words[i - 15]!);
      v = (v + (i === 29 ? (s0 ^ SHA256_S0_ADJ) >>> 0 : s0)) >>> 0;
    }
    words.push(v >>> 0);
  }
  words.push(
    (smallSigma1(words[28]!) + words[23]! + smallSigma0(words[15]!) + words[14]! + SHA256_ADJ - SHA256_K[14]!) >>> 0
  );
  expandSha256Schedule(words, 31);
  const working = sha256Rounds(SHA256_STATE, words, 14);
  return SHA256_INITIAL.map((x, idx) => (x + working[idx]!) >>> 0);
}

function edgeSha256Digest(data: Buffer): Buffer {
  const length = 57 + data.length;
  const padZeroLen = (((55 - length) % 64) + 64) % 64;
  const tail = Buffer.alloc(8);
  tail.writeBigUInt64BE(BigInt(length) * 8n, 0);
  const padded = Buffer.concat([data.subarray(7), Buffer.from([0x80]), Buffer.alloc(padZeroLen), tail]);
  let state = edgeSha256Init(data.subarray(0, 7));
  for (let off = 0; off < padded.length; off += 64) {
    const words: number[] = [];
    for (let j = 0; j < 16; j++) words.push(padded.readUInt32BE(off + j * 4));
    expandSha256Schedule(words, 16);
    const working = sha256Rounds(state, words, 0);
    state = state.map((x, idx) => (x + working[idx]!) >>> 0);
  }
  const out = Buffer.alloc(32);
  for (let i = 0; i < 8; i++) out.writeUInt32BE(state[i]!, i * 4);
  return out;
}

function edgeCs64Digest(data: Buffer, digest: Buffer): [number, number] {
  const keyA = (digest.readUInt32LE(0) | 1) >>> 0;
  const keyB = (digest.readUInt32LE(4) | 1) >>> 0;
  const factorA = Math.imul(keyA, 0x82893933) >>> 0;
  const factorB = Math.imul(keyB, 0x82893933) >>> 0;
  const terms: number[] = [];
  const offsets: number[] = [];
  for (let i = 0; i < CS64_COEFFS.length; i++) {
    const [coeff, off] = CS64_COEFFS[i]!;
    terms.push(Math.imul(coeff, i % 2 === 0 ? factorA : factorB) >>> 0);
    offsets.push(off);
  }
  const prefixed = Buffer.concat([Buffer.from([0x00]), data]);
  const pad4 = (4 - (prefixed.length % 4)) % 4;
  const padded = pad4 > 0 ? Buffer.concat([prefixed, Buffer.alloc(pad4)]) : prefixed;
  const words: number[] = [];
  for (let off = 0; off < padded.length; off += 4) words.push(padded.readUInt32LE(off));
  if (words.length % 2 !== 0) words.push(0);
  for (let i = 0; i < words.length; i++) {
    const w = words[i]!;
    let term = Math.imul(w, i % 2 === 0 ? keyA : keyB) >>> 0;
    let off = Math.imul(rol16(w), i % 2 === 0 ? 0xef0569fb : 0xc31713db) >>> 0;
    if (i === 0) {
      term = (term + (Math.imul(0xf2f90b1a, factorA) >>> 0)) >>> 0;
      off = (off + 0x0b1a0000) >>> 0;
    }
    terms.push(term);
    offsets.push(off);
  }
  let swapAcc = 0;
  let swapLast = 0;
  let state = 0;
  let acc = 0;
  for (let i = 0; i < terms.length; i += 2) {
    const x = terms[i]!;
    const y = terms[i + 1]!;
    let t = rol16((offsets[i]! + x) >>> 0);
    let q = Math.imul(t, 0x76f50f34) >>> 0;
    swapAcc = (swapAcc + (((Math.imul(rol16(q), 0xc3efea97) >>> 0) + q) >>> 0)) >>> 0;
    t = rol16((offsets[i + 1]! + y) >>> 0);
    q = Math.imul(t, 0x1881ce3c) >>> 0;
    swapLast = (((Math.imul(rol16(q), 0x35bd1ec9) >>> 0) + q) >>> 0);
    swapAcc = (swapAcc + swapLast) >>> 0;

    state = ((Math.imul(state, keyA) >>> 0) + x) >>> 0;
    state = Math.imul(rol16(state), 0xcf98b111) >>> 0;
    state = Math.imul(rol16(state), 0x87085b9f) >>> 0;
    state = Math.imul(rol16(state), 0x12ceb96d) >>> 0;
    state = Math.imul(rol16(state), 0x257e1d83) >>> 0;
    acc = (acc + state) >>> 0;

    t = ((Math.imul(state, keyB) >>> 0) + y) >>> 0;
    t = Math.imul(rol16(t), 0xa27416f5) >>> 0;
    t = Math.imul(rol16(t), 0xd38396ff) >>> 0;
    state = Math.imul(rol16(Math.imul(rol16(t), 0x7c932b89) >>> 0), 0xbfa49f69) >>> 0;
    acc = (acc + state) >>> 0;
  }
  return [(swapLast ^ state) >>> 0, (swapAcc ^ acc) >>> 0];
}

let edgeClockSkewMs = 0;

/**
 * Compute Microsoft Edge Speech Sec-MS-GEC v2 token (`<16-hex-CS64>-<64-hex-SHA256>`).
 */
export function generateEdgeSecMsGec(nowMs = Date.now()): string {
  const WIN_EPOCH_SEC = 11644473600;
  let ticks = Math.floor((nowMs + edgeClockSkewMs) / 1000) + WIN_EPOCH_SEC;
  ticks -= ticks % 300;
  const ticks100ns = BigInt(ticks) * 10_000_000n;
  const buf = Buffer.from(`${ticks100ns.toString()}${EDGE_TRUSTED_CLIENT_TOKEN}`, 'ascii');
  const digest = edgeSha256Digest(buf);
  const [c0, c1] = edgeCs64Digest(buf, digest);
  const csBuf = Buffer.alloc(8);
  csBuf.writeUInt32LE(c0, 0);
  csBuf.writeUInt32LE(c1, 4);
  return `${csBuf.toString('hex').toUpperCase()}-${digest.toString('hex').toUpperCase()}`;
}

function parseVttWordTimestamps(vttContent: string): WordTimestamp[] {
  const words: WordTimestamp[] = [];
  const toUs = (ts: string): number => {
    const m = ts.trim().match(/(?:(\d+):)?(\d+):(\d+)[.,](\d+)/);
    if (!m) return 0;
    const h = Number(m[1] || 0);
    const min = Number(m[2] || 0);
    const sec = Number(m[3] || 0);
    const ms = Number((m[4] || '0').padEnd(3, '0').slice(0, 3));
    return Math.round(((h * 3600 + min * 60 + sec) * 1000 + ms) * 1000);
  };
  const blocks = vttContent.split(/\r?\n\r?\n/);
  for (const blk of blocks) {
    const lines = blk.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const arrowIdx = lines.findIndex((l) => l.includes('-->'));
    if (arrowIdx < 0) continue;
    const parts = lines[arrowIdx]!.split('-->');
    if (parts.length < 2) continue;
    const startUs = toUs(parts[0]!);
    const endUs = Math.max(startUs + 50_000, toUs(parts[1]!.split(/\s+/)[0]!));
    const txt = lines.slice(arrowIdx + 1).join(' ').replace(/<[^>]+>/g, '').trim();
    if (!txt) continue;
    const tokens = txt.split(/\s+/).filter(Boolean);
    const step = Math.max(40_000, Math.floor((endUs - startUs) / Math.max(1, tokens.length)));
    tokens.forEach((tok, idx) => {
      words.push({
        text: tok,
        startUs: startUs + idx * step,
        endUs: idx === tokens.length - 1 ? endUs : startUs + (idx + 1) * step,
      });
    });
  }
  return words;
}

function encodeWsClientFrame(opcode: number, payload: Buffer): Buffer {
  const maskKey = crypto.randomBytes(4);
  const len = payload.length;
  let header: Buffer;
  if (len < 126) {
    header = Buffer.alloc(6);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 0x80 | len;
    maskKey.copy(header, 2);
  } else if (len < 65536) {
    header = Buffer.alloc(8);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 0x80 | 126;
    header.writeUInt16BE(len, 2);
    maskKey.copy(header, 4);
  } else {
    header = Buffer.alloc(14);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 0x80 | 127;
    header.writeBigUInt64BE(BigInt(len), 2);
    maskKey.copy(header, 10);
  }
  const masked = Buffer.allocUnsafe(len);
  for (let i = 0; i < len; i++) masked[i] = payload[i]! ^ maskKey[i & 3]!;
  return Buffer.concat([header, masked]);
}

async function runEdgeTtsWebSocketOnce(
  text: string,
  voice: string,
  rate: string,
  pitch: string
): Promise<{ audio: Buffer; words: WordTimestamp[] }> {
  const reqId = crypto.randomBytes(16).toString('hex');
  const muid = crypto.randomBytes(16).toString('hex').toUpperCase();
  const secMsGec = generateEdgeSecMsGec();
  const wsPath =
    `/consumer/speech/synthesize/readaloud/edge/v1` +
    `?TrustedClientToken=${EDGE_TRUSTED_CLIENT_TOKEN}` +
    `&ConnectionId=${reqId}` +
    `&Sec-MS-GEC=${secMsGec}` +
    `&Sec-MS-GEC-Version=${EDGE_SEC_MS_GEC_VERSION}`;

  const audioChunks: Buffer[] = [];
  const words: WordTimestamp[] = [];

  await new Promise<void>((resolve, reject) => {
    let settled = false;
    const finish = (err?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (err) reject(err);
      else resolve();
    };

    const req = https.request({
      hostname: 'speech.platform.bing.com',
      port: 443,
      path: wsPath,
      method: 'GET',
      headers: {
        Connection: 'Upgrade',
        Upgrade: 'websocket',
        'Sec-WebSocket-Version': '13',
        'Sec-WebSocket-Key': crypto.randomBytes(16).toString('base64'),
        Pragma: 'no-cache',
        'Cache-Control': 'no-cache',
        Origin: 'chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold',
        'User-Agent': `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${EDGE_CHROMIUM_MAJOR}.0.0.0 Safari/537.36 Edg/${EDGE_CHROMIUM_MAJOR}.0.0.0`,
        'Accept-Encoding': 'gzip, deflate, br',
        'Accept-Language': 'en-US,en;q=0.9',
        Cookie: `muid=${muid};`,
      },
    });

    const timer = setTimeout(() => {
      req.destroy();
      finish(new Error('Edge-TTS timed out after 15s'));
    }, 15_000);

    req.on('response', (res) => {
      const serverDate = res.headers.date;
      if (res.statusCode === 403 && typeof serverDate === 'string') {
        const parsed = Date.parse(serverDate);
        if (Number.isFinite(parsed)) {
          edgeClockSkewMs = parsed - Date.now();
        }
      }
      res.resume();
      const err = new Error(`Edge-TTS HTTP ${res.statusCode ?? 'error'}`) as Error & { statusCode?: number };
      err.statusCode = res.statusCode;
      finish(err);
    });

    req.on('error', (err) => finish(err));

    req.on('upgrade', (_res, socket, head) => {
      let rxBuf = head.length > 0 ? Buffer.from(head) : Buffer.alloc(0);
      let fragOpcode = 0;
      let fragChunks: Buffer[] = [];

      const handleMessage = (opcode: number, payload: Buffer) => {
        if (opcode === 0x1) {
          const txt = payload.toString('utf8');
          if (txt.includes('Path:turn.end')) {
            try {
              socket.write(encodeWsClientFrame(0x8, Buffer.alloc(0)));
              socket.end();
            } catch {
              // ignore
            }
            finish();
            return;
          }
          if (txt.includes('Path:audio.metadata')) {
            const bodyIdx = txt.indexOf('\r\n\r\n');
            if (bodyIdx >= 0) {
              try {
                const meta = JSON.parse(txt.slice(bodyIdx + 4)) as {
                  Metadata?: Array<{ Type?: string; Data?: { Offset?: number; Duration?: number; text?: { Text?: string } } }>;
                };
                for (const m of meta.Metadata ?? []) {
                  if (m.Type === 'WordBoundary' && m.Data?.text?.Text) {
                    const startUs = Math.round((m.Data.Offset ?? 0) / 10);
                    const durUs = Math.max(40_000, Math.round((m.Data.Duration ?? 0) / 10));
                    words.push({
                      text: m.Data.text.Text,
                      startUs,
                      endUs: startUs + durUs,
                    });
                  }
                }
              } catch {
                // ignore malformed metadata chunk
              }
            }
          }
        } else if (opcode === 0x2) {
          if (payload.length > 2) {
            const headerLen = payload.readUInt16BE(0);
            const payloadStart = 2 + headerLen;
            if (payloadStart < payload.length) {
              audioChunks.push(Buffer.from(payload.subarray(payloadStart)));
            }
          }
        }
      };

      const parseFrames = () => {
        while (rxBuf.length >= 2) {
          const b0 = rxBuf[0]!;
          const b1 = rxBuf[1]!;
          const fin = (b0 & 0x80) !== 0;
          const opcode = b0 & 0x0f;
          const masked = (b1 & 0x80) !== 0;
          let payloadLen = b1 & 0x7f;
          let off = 2;
          if (payloadLen === 126) {
            if (rxBuf.length < 4) break;
            payloadLen = rxBuf.readUInt16BE(2);
            off = 4;
          } else if (payloadLen === 127) {
            if (rxBuf.length < 10) break;
            payloadLen = Number(rxBuf.readBigUInt64BE(2));
            off = 10;
          }
          const maskLen = masked ? 4 : 0;
          if (rxBuf.length < off + maskLen + payloadLen) break;
          const payload = Buffer.from(rxBuf.subarray(off + maskLen, off + maskLen + payloadLen));
          if (masked) {
            const mask = rxBuf.subarray(off, off + 4);
            for (let i = 0; i < payload.length; i++) payload[i] = payload[i]! ^ mask[i & 3]!;
          }
          rxBuf = rxBuf.subarray(off + maskLen + payloadLen);

          if (opcode === 0x9) {
            socket.write(encodeWsClientFrame(0xa, payload));
            continue;
          }
          if (opcode === 0xa) continue;
          if (opcode === 0x8) {
            socket.end();
            if (audioChunks.length > 0) finish();
            else finish(new Error('Edge-TTS closed without audio'));
            return;
          }
          if (opcode !== 0x0) {
            if (fin) {
              handleMessage(opcode, payload);
            } else {
              fragOpcode = opcode;
              fragChunks = [payload];
            }
          } else if (fragOpcode !== 0) {
            fragChunks.push(payload);
            if (fin) {
              handleMessage(fragOpcode, Buffer.concat(fragChunks));
              fragOpcode = 0;
              fragChunks = [];
            }
          }
        }
      };

      socket.on('data', (chunk: Buffer) => {
        rxBuf = Buffer.concat([rxBuf, chunk]);
        parseFrames();
      });
      socket.on('error', (err) => finish(err));
      socket.on('close', () => {
        if (audioChunks.length > 0) finish();
        else finish(new Error('Edge-TTS socket closed without audio'));
      });

      const nowDate = new Date();
      const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      const pad2 = (n: number) => String(n).padStart(2, '0');
      const ts = `${days[nowDate.getUTCDay()]} ${months[nowDate.getUTCMonth()]} ${pad2(nowDate.getUTCDate())} ${nowDate.getUTCFullYear()} ${pad2(nowDate.getUTCHours())}:${pad2(nowDate.getUTCMinutes())}:${pad2(nowDate.getUTCSeconds())} GMT+0000 (Coordinated Universal Time)`;

      // Convert short voice ID (e.g. vi-VN-HoaiMyNeural) to Microsoft Edge full SSML voice name
      const vm = voice.match(/^([a-z]{2,}(?:-[A-Z][a-z]{3})?)-([A-Z]{2,})-(.+Neural)$/);
      const fullVoice = vm
        ? `Microsoft Server Speech Text to Speech Voice (${vm[1]}-${vm[2]}, ${vm[3]})`
        : voice;

      const cfg =
        `X-Timestamp:${ts}\r\n` +
        `Content-Type:application/json; charset=utf-8\r\n` +
        `Path:speech.config\r\n\r\n` +
        JSON.stringify({
          context: {
            synthesis: {
              audio: {
                metadataoptions: { sentenceBoundaryEnabled: 'false', wordBoundaryEnabled: 'true' },
                outputFormat: 'audio-24khz-48kbitrate-mono-mp3',
              },
            },
          },
        }) +
        `\r\n`;
      const ssml =
        `<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='en-US'>` +
        `<voice name='${fullVoice}'><prosody pitch='${pitch}' rate='${rate}' volume='+0%'>${escapeXml(text)}</prosody></voice></speak>`;
      const reqMsg =
        `X-RequestId:${reqId}\r\n` +
        `Content-Type:application/ssml+xml\r\n` +
        `X-Timestamp:${ts}Z\r\n` +
        `Path:ssml\r\n\r\n` +
        ssml;
      socket.write(encodeWsClientFrame(0x1, Buffer.from(cfg, 'utf8')));
      socket.write(encodeWsClientFrame(0x1, Buffer.from(reqMsg, 'utf8')));
      if (rxBuf.length > 0) parseFrames();
    });

    req.end();
  });

  const merged = Buffer.concat(audioChunks);
  if (merged.byteLength < 200) {
    throw new Error('Edge-TTS returned empty audio buffer');
  }
  return { audio: merged, words };
}

function buildProportionalSegment(id: string, text: string, durationUs: number): TranscriptSegment {
  const rawWords = text.trim().split(/\s+/).filter(Boolean);
  const perWordUs = Math.max(60_000, Math.floor(durationUs / Math.max(1, rawWords.length)));
  return {
    id: `seg_${id}`,
    startUs: 0,
    endUs: durationUs,
    text: text.trim(),
    words: rawWords.map((w, idx) => ({
      text: w,
      startUs: idx * perWordUs,
      endUs: idx === rawWords.length - 1 ? durationUs : (idx + 1) * perWordUs,
    })),
  };
}

async function probeAudioDurationUs(filePath: string): Promise<number> {
  const { stdout } = await execFileAsync(
    'ffprobe',
    ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', filePath],
    EXEC_OPTS
  );
  const durSec = Math.max(0.35, Number.parseFloat(stdout.trim()) || 1.5);
  return Math.round(durSec * US_PER_SEC);
}

async function transcodeToM4a(inputPath: string, m4aPath: string): Promise<number> {
  await execFileAsync(
    'ffmpeg',
    ['-y', '-i', inputPath, '-vn', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2', m4aPath],
    EXEC_OPTS
  );
  return probeAudioDurationUs(m4aPath);
}

/**
 * Pure Node.js Edge Neural TTS client (Sec-MS-GEC v2 + native TLS WebSocket or `edge-tts` CLI if installed).
 * Captures real WordBoundary timestamps from Microsoft Neural TTS!
 */
async function synthesizeEdgeTts(
  text: string,
  voice: string,
  outMp3Path: string,
  rate = '+0%',
  pitch = '+0Hz'
): Promise<{ words: WordTimestamp[] }> {
  // Option A: If local `edge-tts` CLI is installed, use it directly and parse real VTT word timestamps
  const cli = findBin('edge-tts');
  if (cli) {
    const vttPath = `${outMp3Path}.vtt`;
    try {
      await execFileAsync(
        cli,
        ['--voice', voice, '--rate', rate, '--pitch', pitch, '--text', text, '--write-media', outMp3Path, '--write-subtitles', vttPath],
        { ...EXEC_OPTS, timeout: 30_000 }
      );
      if (fs.existsSync(outMp3Path) && fs.statSync(outMp3Path).size > 200) {
        const words = fs.existsSync(vttPath) ? parseVttWordTimestamps(fs.readFileSync(vttPath, 'utf8')) : [];
        return { words };
      }
    } catch {
      // Fall through to built-in Sec-MS-GEC v2 WebSocket client
    } finally {
      if (fs.existsSync(vttPath)) fs.unlinkSync(vttPath);
    }
  }

  // Option B: Pure Node TLS WebSocket with Sec-MS-GEC v2 + automatic 1-time clock-skew retry on 403
  try {
    const res = await runEdgeTtsWebSocketOnce(text, voice, rate, pitch);
    fs.writeFileSync(outMp3Path, res.audio);
    return { words: res.words };
  } catch (err) {
    if ((err as { statusCode?: number }).statusCode === 403) {
      const retry = await runEdgeTtsWebSocketOnce(text, voice, rate, pitch);
      fs.writeFileSync(outMp3Path, retry.audio);
      return { words: retry.words };
    }
    throw err;
  }
}

async function synthesizeOpenAiTts(
  text: string,
  voice: string,
  outMp3Path: string,
  cfg: TtsConfig
): Promise<void> {
  const apiKey = cfg.apiKey || process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error('OpenAI TTS yêu cầu API Key (apiKey hoặc OPENAI_API_KEY)');
  const endpoint = (cfg.endpoint || 'https://api.openai.com/v1').replace(/\/$/, '');
  const fetchFn = cfg.fetchImpl ?? fetch;
  const res = await fetchFn(`${endpoint}/audio/speech`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: cfg.model || 'gpt-4o-mini-tts',
      voice: voice || 'coral',
      input: text,
      response_format: 'mp3',
    }),
  });
  if (!res.ok) {
    const errTxt = await res.text().catch(() => '');
    throw new Error(`OpenAI TTS HTTP ${res.status}: ${errTxt.slice(0, 200)}`);
  }
  const arr = Buffer.from(await res.arrayBuffer());
  if (arr.byteLength < 100) throw new Error('OpenAI TTS returned empty audio');
  fs.writeFileSync(outMp3Path, arr);
}

async function synthesizeElevenLabsTts(
  text: string,
  voiceId: string,
  outMp3Path: string,
  cfg: TtsConfig
): Promise<void> {
  const apiKey = cfg.apiKey || process.env.ELEVENLABS_API_KEY;
  if (!apiKey) throw new Error('ElevenLabs yêu cầu API Key (apiKey hoặc ELEVENLABS_API_KEY)');
  const endpoint = (cfg.endpoint || 'https://api.elevenlabs.io/v1').replace(/\/$/, '');
  const fetchFn = cfg.fetchImpl ?? fetch;
  const resolvedVoiceId = voiceId || '21m00Tcm4TlvDq8ikWAM';
  const res = await fetchFn(`${endpoint}/text-to-speech/${encodeURIComponent(resolvedVoiceId)}`, {
    method: 'POST',
    headers: {
      'xi-api-key': apiKey,
      'Content-Type': 'application/json',
      Accept: 'audio/mpeg',
    },
    body: JSON.stringify({
      text,
      model_id: cfg.model || 'eleven_multilingual_v2',
      voice_settings: { stability: 0.5, similarity_boost: 0.78 },
    }),
  });
  if (!res.ok) {
    const errTxt = await res.text().catch(() => '');
    throw new Error(`ElevenLabs TTS HTTP ${res.status}: ${errTxt.slice(0, 200)}`);
  }
  const arr = Buffer.from(await res.arrayBuffer());
  if (arr.byteLength < 100) throw new Error('ElevenLabs returned empty audio');
  fs.writeFileSync(outMp3Path, arr);
}

async function synthesizeKokoroOrF5(
  provider: 'kokoro' | 'f5-tts',
  text: string,
  voice: string,
  outAudioPath: string,
  cfg: TtsConfig
): Promise<void> {
  const fetchFn = cfg.fetchImpl ?? fetch;
  if (provider === 'kokoro') {
    const cli = findBin('kokoro-tts');
    if (cli && !cfg.endpoint) {
      await execFileAsync(cli, ['--text', text, '--voice', voice || 'af_heart', '--output', outAudioPath], EXEC_OPTS);
      return;
    }
    const endpoint = (cfg.endpoint || process.env.TCAPCUT_KOKORO_URL || 'http://127.0.0.1:8880/v1').replace(/\/$/, '');
    const res = await fetchFn(`${endpoint}/audio/speech`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: cfg.model || 'kokoro', voice: voice || 'af_heart', input: text, response_format: 'mp3' }),
    });
    if (!res.ok) throw new Error(`Kokoro Local HTTP ${res.status}`);
    fs.writeFileSync(outAudioPath, Buffer.from(await res.arrayBuffer()));
    return;
  }

  // F5-TTS local CLI or OpenAI/Gradio-compatible HTTP bridge
  const cli = findBin('f5-tts_infer-cli');
  if (cli && !cfg.endpoint) {
    const args = ['--gen_text', text, '--output_file', outAudioPath];
    if (cfg.refAudioPath) args.push('--ref_audio', cfg.refAudioPath);
    if (cfg.refText) args.push('--ref_text', cfg.refText);
    await execFileAsync(cli, args, EXEC_OPTS);
    return;
  }
  const endpoint = (cfg.endpoint || process.env.TCAPCUT_F5TTS_URL || 'http://127.0.0.1:7860/api/tts').replace(/\/$/, '');
  const res = await fetchFn(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, voice, ref_audio: cfg.refAudioPath, ref_text: cfg.refText }),
  });
  if (!res.ok) throw new Error(`F5-TTS Local HTTP ${res.status}`);
  fs.writeFileSync(outAudioPath, Buffer.from(await res.arrayBuffer()));
}

async function synthesizeMacOsSay(text: string, language: 'vi' | 'en', voice: string | undefined, outAiffPath: string): Promise<string> {
  const resolvedVoice = voice || (language === 'vi' ? 'Linh' : 'Samantha');
  try {
    await execFileAsync('say', ['-v', resolvedVoice, '-o', outAiffPath, text], EXEC_OPTS);
    return resolvedVoice;
  } catch {
    await execFileAsync('say', ['-o', outAiffPath, text], EXEC_OPTS);
    return 'default';
  }
}

export function detectLocalTtsCapabilities(): {
  edgeTtsBuiltIn: boolean;
  edgeTtsCli: string | null;
  kokoroCli: string | null;
  f5TtsCli: string | null;
  macOsSay: boolean;
} {
  return {
    edgeTtsBuiltIn: true,
    edgeTtsCli: findBin('edge-tts'),
    kokoroCli: findBin('kokoro-tts'),
    f5TtsCli: findBin('f5-tts_infer-cli'),
    macOsSay: Boolean(findBin('say')),
  };
}

/**
 * Unified Multi-Engine Neural TTS synthesizer:
 * Supports Microsoft Edge Neural TTS (Vietnamese HoaiMyNeural/NamMinhNeural + real word timestamps),
 * OpenAI TTS BYOK, ElevenLabs BYOK, local Kokoro / F5-TTS, and offline macOS `say` fallback.
 */
export async function generateNeuralTtsVoiceover(
  text: string,
  outDir: string,
  cfg: TtsConfig = {}
): Promise<NeuralTtsResult> {
  const cleanText = text.trim();
  if (!cleanText) throw new Error('Nội dung đọc TTS không được để trống');

  fs.mkdirSync(outDir, { recursive: true });
  const language: 'vi' | 'en' = cfg.language === 'en' ? 'en' : 'vi';
  const requestedProvider: TtsProvider = cfg.provider ?? 'edge-tts';
  const id = `tts_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const rawPath = path.join(outDir, `${id}.raw`);
  const m4aPath = path.join(outDir, `${id}.m4a`);

  const defaultVoiceFor = (prov: Exclude<TtsProvider, 'auto'>): string => {
    if (prov === 'edge-tts') return language === 'vi' ? 'vi-VN-HoaiMyNeural' : 'en-US-AriaNeural';
    if (prov === 'openai') return language === 'vi' ? 'coral' : 'alloy';
    if (prov === 'elevenlabs') return '21m00Tcm4TlvDq8ikWAM';
    if (prov === 'kokoro') return 'af_heart';
    if (prov === 'f5-tts') return 'f5_default';
    return language === 'vi' ? 'Linh' : 'Samantha';
  };

  let providerUsed: Exclude<TtsProvider, 'auto'> = requestedProvider === 'auto' ? 'edge-tts' : requestedProvider;
  let voiceUsed = cfg.voice?.trim() || defaultVoiceFor(providerUsed);
  let realWords: WordTimestamp[] = [];
  let fallbackNotice: string | undefined;

  const tryPrimary = async () => {
    if (providerUsed === 'macos-say') {
      const aiff = `${rawPath}.aiff`;
      try {
        voiceUsed = await synthesizeMacOsSay(cleanText, language, cfg.voice, aiff);
        const durationUs = await transcodeToM4a(aiff, m4aPath);
        return { durationUs };
      } finally {
        if (fs.existsSync(aiff)) fs.unlinkSync(aiff);
      }
    }
    const mp3 = `${rawPath}.mp3`;
    try {
      if (providerUsed === 'edge-tts') {
        const res = await synthesizeEdgeTts(cleanText, voiceUsed, mp3, cfg.rate || '+0%', cfg.pitch || '+0Hz');
        realWords = res.words;
      } else if (providerUsed === 'openai') {
        await synthesizeOpenAiTts(cleanText, voiceUsed, mp3, cfg);
      } else if (providerUsed === 'elevenlabs') {
        await synthesizeElevenLabsTts(cleanText, voiceUsed, mp3, cfg);
      } else if (providerUsed === 'kokoro' || providerUsed === 'f5-tts') {
        await synthesizeKokoroOrF5(providerUsed, cleanText, voiceUsed, mp3, cfg);
      }
      const durationUs = await transcodeToM4a(mp3, m4aPath);
      return { durationUs };
    } finally {
      if (fs.existsSync(mp3)) fs.unlinkSync(mp3);
    }
  };

  let durationUs = 0;
  try {
    const out = await tryPrimary();
    durationUs = out.durationUs;
  } catch (err) {
    // Graceful fallback to offline macOS `say` ONLY for 'auto' or 'edge-tts' (never swallow explicit BYOK errors silently unless desired)
    const msg = err instanceof Error ? err.message : String(err);
    if (requestedProvider === 'openai' || requestedProvider === 'elevenlabs' || requestedProvider === 'kokoro' || requestedProvider === 'f5-tts') {
      throw new Error(`TTS (${requestedProvider}) thất bại: ${msg}`);
    }
    const aiff = `${rawPath}_fb.aiff`;
    try {
      providerUsed = 'macos-say';
      voiceUsed = await synthesizeMacOsSay(cleanText, language, language === 'vi' ? 'Linh' : 'Samantha', aiff);
      durationUs = await transcodeToM4a(aiff, m4aPath);
      fallbackNotice = `Edge-TTS tạm không kết nối được (${msg}) — đã tự động chuyển sang macOS Offline Voice (${voiceUsed}).`;
    } finally {
      if (fs.existsSync(aiff)) fs.unlinkSync(aiff);
    }
  }

  const segment: TranscriptSegment =
    realWords.length > 0
      ? {
          id: `seg_${id}`,
          startUs: 0,
          endUs: durationUs,
          text: cleanText,
          words: realWords,
        }
      : buildProportionalSegment(id, cleanText, durationUs);

  return {
    audioPath: m4aPath,
    durationUs,
    segment,
    providerUsed,
    voiceUsed,
    ...(fallbackNotice ? { fallbackNotice } : {}),
  };
}
