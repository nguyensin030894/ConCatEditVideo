// Giọng Việt VieNeu-TTS, dùng bản đã cài sẵn trong iContent Studio trên máy (không tải thêm gì).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ffmpeg, probe } from './ffmpeg.js';
import { DATA, HttpError, newId } from './store.js';
import * as pyvoice from './voicesetup.js';

// Giọng VieNeu chạy từ một trong hai nơi: bộ Python tool tự cài cho người dùng (xem voicesetup.js),
// hoặc venv có sẵn trên máy (dành cho máy phát triển, trỏ qua biến môi trường TOOL_VIENEU_DIR).
const LEGACY_HOME = process.env.TOOL_VIENEU_DIR || 'D:\\iContent\\iContent';
const LEGACY_PYTHON = path.join(LEGACY_HOME, '.venv', 'Scripts', 'python.exe');
const LEGACY_PRESETS = path.join(LEGACY_HOME, '.venv', 'Lib', 'site-packages', 'vieneu', 'assets', 'voices_v3_turbo.json');
const legacyAvailable = () => fs.existsSync(LEGACY_PYTHON);
const PYTHON = () => (pyvoice.isInstalled() ? pyvoice.PYTHON : LEGACY_PYTHON);
export const pythonPath = () => PYTHON(); // Video Agent dùng chung bộ giọng này
const PRESETS = () => (pyvoice.isInstalled() ? pyvoice.PRESETS : LEGACY_PRESETS);
const WORKER = path.join(path.dirname(fileURLToPath(import.meta.url)), 'vieneu_worker.py');
const PREFIX = 'vn:';
const FIRST = ['Adam', 'Adam bựa'];

// "Giọng của tôi": đoạn ghi âm mẫu lấy từ video hoặc file của người dùng.
const MINE = 'my:';
const MY_DIR = path.join(DATA, 'voices');
const SAMPLE_SECONDS = 8; // VieNeu chỉ nghe 8 giây đầu của mẫu

export const isVieneu = (voiceId) => voiceId.startsWith(PREFIX) || voiceId.startsWith(MINE);
export const isAvailable = () => pyvoice.isInstalled() || legacyAvailable();

const sampleOf = (voiceId) => {
  const id = voiceId.slice(MINE.length);
  return /^[a-f0-9]{12}$/.test(id) ? path.join(MY_DIR, `${id}.wav`) : null;
};

function myVoices() {
  let files = [];
  try { files = fs.readdirSync(MY_DIR).filter((f) => f.endsWith('.json')); } catch { return []; }
  return files.flatMap((f) => {
    try {
      const { name, created } = JSON.parse(fs.readFileSync(path.join(MY_DIR, f), 'utf8'));
      return [{ id: MINE + f.slice(0, -5), name: `★ ${name}`, created }];
    } catch { return []; }
  }).sort((a, b) => b.created - a.created).map(({ id, name }) => ({ id, name }));
}

export async function addVoice(name, source, start = 0) {
  if (!isAvailable()) throw new HttpError(400, 'Chưa có giọng đọc tiếng Việt, hãy bấm "Cài giọng đọc" ở banner phía trên trước.');
  fs.mkdirSync(MY_DIR, { recursive: true });
  const id = newId();
  const file = path.join(MY_DIR, `${id}.wav`);
  await ffmpeg(['-ss', String(Math.max(0, Number(start) || 0)), '-t', String(SAMPLE_SECONDS), '-i', source, '-vn',
    '-af', 'highpass=f=60,loudnorm=I=-18:TP=-2', '-ac', '1', '-ar', '44100', file]);
  const { duration } = await probe(file).catch(() => ({ duration: 0 }));
  if (!(duration >= 3)) {
    fs.rmSync(file, { force: true });
    throw new HttpError(400, 'Đoạn mẫu phải có ít nhất 3 giây tiếng nói. Hãy chọn mốc bắt đầu sớm hơn.');
  }
  fs.writeFileSync(path.join(MY_DIR, `${id}.json`), JSON.stringify({ name: String(name || '').trim().slice(0, 60) || 'Giọng của tôi', created: Date.now() }));
  return MINE + id;
}

export function removeVoice(voiceId) {
  const file = voiceId.startsWith(MINE) && sampleOf(voiceId);
  if (!file) throw new HttpError(400, 'Chỉ xóa được giọng của tôi');
  fs.rmSync(file, { force: true });
  fs.rmSync(file.replace(/\.wav$/, '.json'), { force: true });
}

export function listVoices() {
  if (!isAvailable()) return [];
  // Giọng của tôi đặt tên "Adam …" đứng chung nhóm Adam, ngay sau các giọng Adam có sẵn.
  const mine = myVoices().map((v) => ({ ...v, adam: /^adam/i.test(v.name.slice(2)) }));
  const presets = presetVoices();
  const adams = mine.filter((v) => v.adam).map(({ id, name }) => ({ id, name: name.slice(2) }));
  return [
    ...mine.filter((v) => !v.adam).map(({ id, name }) => ({ id, name })),
    ...presets.filter((v) => !v.group), ...adams, ...presets.filter((v) => v.group),
  ];
}

function presetVoices() {
  let presets;
  try {
    presets = JSON.parse(fs.readFileSync(PRESETS(), 'utf8')).presets;
  } catch { return []; }
  const rank = (name) => (FIRST.includes(name) ? FIRST.indexOf(name) : FIRST.length);
  return Object.entries(presets)
    .sort(([a], [b]) => rank(a) - rank(b))
    .map(([name, v]) => ({
      id: PREFIX + name,
      // Mô tả gốc dạng "Nam · Bắc · Phong cách…": ghi rõ phần thứ hai là vùng miền.
      name: [name, ...String(v.description || '').split(' · ').map((part, i) => (i === 1 ? `miền ${part}` : part))].join(' · '),
      group: FIRST.includes(name) ? undefined : 'Giọng Việt (VieNeu)',
    }));
}

// Model chiếm RAM nên để rảnh vài phút thì tắt.
const IDLE = 3 * 60 * 1000;
let worker = null;
const waiting = new Map();
let idleTimer = null;

function startWorker() {
  const child = spawn(PYTHON(), ['-I', '-u', '-X', 'utf8', WORKER], {
    stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, env: { ...process.env, HF_HUB_OFFLINE: '1' },
  });
  let log = '';
  child.stderr.on('data', (d) => { log = (log + d).slice(-2000); });
  child.stdin.on('error', () => {});
  readline.createInterface({ input: child.stdout }).on('line', (line) => {
    let r;
    try { r = JSON.parse(line); } catch { return; }
    const job = waiting.get(r.id);
    if (!job) return;
    waiting.delete(r.id);
    if (r.error?.startsWith('LocalEntryNotFoundError')) job.reject(new HttpError(500, 'Bộ giọng VieNeu còn thiếu file model để bắt chước giọng (speaker_encoder.onnx). Cần tải file này về một lần.'));
    else if (r.error) job.reject(new HttpError(500, `VieNeu báo lỗi: ${r.error.slice(0, 300)}`));
    else job.resolve();
    restartIdle();
  });
  const dead = () => {
    if (worker !== child) return;
    worker = null;
    waiting.forEach((job) => job.reject(new HttpError(500, `Bộ giọng VieNeu bị dừng. ${log.trim().split('\n').at(-1) || ''}`.slice(0, 300))));
    waiting.clear();
  };
  child.on('error', dead);
  child.on('close', dead);
  return child;
}

function stopWorker() {
  const child = worker;
  if (!child) return;
  worker = null;
  child.kill();
}

function restartIdle(delay = IDLE) {
  clearTimeout(idleTimer);
  if (!waiting.size) idleTimer = setTimeout(stopWorker, delay).unref();
}
// Vừa đọc hàng loạt thì model phình bộ nhớ: không dùng tiếp ngay thì giải phóng sớm.
export const releaseSoon = () => restartIdle(20000);

function render(job) {
  worker ||= startWorker();
  clearTimeout(idleTimer);
  const id = newId();
  return new Promise((resolve, reject) => {
    const limit = setTimeout(() => {
      reject(new HttpError(504, 'VieNeu đọc quá lâu'));
      waiting.delete(id);
      stopWorker();
    }, 600000);
    waiting.set(id, {
      resolve: () => { clearTimeout(limit); resolve(); },
      reject: (e) => { clearTimeout(limit); reject(e); },
    });
    worker.stdin.write(`${JSON.stringify({ id, ...job })}\n`);
  });
}

export async function speak(text, voiceId) {
  if (!listVoices().some((v) => v.id === voiceId)) throw new HttpError(400, 'Không tìm thấy giọng này. Hãy bấm ⟳ để tải lại danh sách.');
  const who = voiceId.startsWith(MINE) ? { ref: sampleOf(voiceId) } : { voice: voiceId.slice(PREFIX.length) };
  const base = path.join(os.tmpdir(), `vieneu-${newId()}`);
  try {
    await render({ text, ...who, out: `${base}.wav` });
    await ffmpeg(['-i', `${base}.wav`, '-b:a', '160k', `${base}.mp3`]);
    return fs.readFileSync(`${base}.mp3`);
  } finally {
    for (const ext of ['.wav', '.mp3']) fs.rmSync(base + ext, { force: true });
  }
}
