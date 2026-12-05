// Đọc cả đoạn văn cho tự nhiên: tách theo dấu câu, đọc từng cụm rồi ghép lại với khoảng nghỉ đúng chỗ.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ffmpeg, probe } from './ffmpeg.js';
import { DATA, HttpError, newId, projectDir } from './store.js';
import { register } from './media.js';
import * as voice from './voice.js';

const PAUSE = { comma: 0.25, colon: 0.35, sentence: 0.5, line: 0.65 };
const MAX_CHARS = 20000;
const SPEAKABLE = /[\p{L}\p{N}]/u;
const wordsOf = (text) => text.trim().split(/\s+/);

export function splitPhrases(text) {
  const out = [];
  for (const line of String(text || '').normalize('NFC').split(/\n+/)) {
    if (!SPEAKABLE.test(line)) continue;
    // Chỉ ngắt ở dấu câu có khoảng trắng theo sau, nên "1,5" hay "10:30" vẫn liền.
    const parts = [];
    let carry = '';
    for (const piece of line.trim().split(/(?<=[.!?…,;:]["”’')\]]?)\s+/)) {
      const joined = carry ? `${carry} ${piece}` : piece;
      // Cụm chỉ một từ đọc riêng nghe rất gượng nên ghép vào cụm sau.
      if (wordsOf(joined).length < 2 || !SPEAKABLE.test(joined)) carry = joined;
      else { parts.push(joined); carry = ''; }
    }
    if (carry) parts.push(parts.length ? `${parts.pop()} ${carry}` : carry);
    parts.forEach((part, i) => {
      const mark = part.replace(/["”’')\]]+$/, '').at(-1);
      const pause = i === parts.length - 1 ? PAUSE.line : mark === ',' ? PAUSE.comma : ';:'.includes(mark) ? PAUSE.colon : PAUSE.sentence;
      out.push({ text: part, pause });
    });
  }
  if (out.length) out.at(-1).pause = 0;
  return out;
}

// Bỏ im lặng đầu và cuối do bộ đọc tự sinh, để khoảng nghỉ chỉ còn theo dấu câu.
const TRIM = 'silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.04';

// Chia thời gian của một cụm cho từng từ.
function spread(text, from, to) {
  const words = wordsOf(text);
  const weights = words.map((w) => w.length + 1);
  const total = weights.reduce((a, b) => a + b, 0);
  let t = from;
  return weights.map((w) => {
    const start = t;
    t += ((to - from) * w) / total;
    return [start, t];
  });
}

// fit: số giây tối đa; đọc dài hơn thì tăng tốc cho vừa (không quá 2x), ngắn hơn thì giữ nguyên.
export async function narrate(text, voiceId, speed, onProgress, fit) {
  if (String(text || '').length > MAX_CHARS) throw new HttpError(400, `Nội dung tối đa ${MAX_CHARS} ký tự mỗi lần`);
  const phrases = splitPhrases(text);
  if (!phrases.length) throw new HttpError(400, 'Chưa có nội dung để đọc');
  const wanted = Math.min(2, Math.max(0.5, Number(speed) || 1));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'narrate-'));
  try {
    const spans = [];
    const list = [];
    let offset = 0;
    for (const [i, { text: phrase, pause }] of phrases.entries()) {
      onProgress?.(i, phrases.length);
      const raw = path.join(dir, `${i}.audio`);
      const wav = path.join(dir, `${i}.wav`);
      fs.writeFileSync(raw, await voice.speak(phrase, voiceId));
      await ffmpeg(['-i', raw, '-af', `aresample=48000,${TRIM},areverse,${TRIM},areverse${pause ? `,apad=pad_dur=${pause}` : ''}`, '-ac', '1', '-c:a', 'pcm_s16le', wav]);
      const { duration } = await probe(wav);
      spans.push([phrase, offset, offset + Math.max(0.05, duration - pause)]);
      offset += duration;
      list.push(`file '${i}.wav'`);
    }
    // Chừa một khoảng nhỏ vì file mp3 thường dài thêm vài phần trăm giây.
    const limit = Number(fit) > 0.5 ? Number(fit) - 0.08 : Infinity;
    const rate = Math.max(wanted, Math.min(2, offset / limit));
    const words = spans.flatMap(([phrase, from, to]) => spread(phrase, from / rate, to / rate));
    const listFile = path.join(dir, 'list.txt');
    const out = path.join(dir, 'out.mp3');
    fs.writeFileSync(listFile, list.join('\n'));
    await ffmpeg(['-f', 'concat', '-safe', '0', '-i', listFile, ...(Math.abs(rate - 1) < 0.01 ? [] : ['-af', `atempo=${rate}`]), '-b:a', '160k', out]);
    onProgress?.(phrases.length, phrases.length);
    return {
      audio: fs.readFileSync(out),
      rate: Math.round(rate * 100) / 100,
      fitted: rate > wanted + 0.005,
      duration: (await probe(out)).duration,
      words,
      // Số từ của từng cụm, để phụ đề ngắt dòng đúng chỗ giọng nghỉ.
      breaks: phrases.map((p) => wordsOf(p.text).length),
      text: phrases.map((p) => p.text).join(' '),
    };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function addMedia(projectId, audio, { text, words, breaks }, notify) {
  const dir = path.join(projectDir(projectId), 'media');
  const id = newId();
  const file = `${id}.mp3`;
  fs.writeFileSync(path.join(dir, file), audio);
  // Bộ đọc không trả mốc từng từ: mốc theo cụm là chính xác, trong cụm thì ước lượng.
  return register(projectId, { id, name: `Giọng: ${text.slice(0, 40)}`, type: 'audio', file, voice: true, words, breaks, exactWords: false }, notify);
}

export async function speakToMedia(projectId, text, voiceId, speed, notify) {
  projectDir(projectId);
  const result = await narrate(text, voiceId, speed);
  return addMedia(projectId, result.audio, result, notify);
}

/* ---------- Bản nháp: nghe trước, ưng mới đưa vào dự án ---------- */
const DRAFTS = path.join(DATA, 'drafts');
const KEEP = 12;

export function draftFile(id, ext = 'mp3') {
  if (!/^[a-f0-9]{12}$/.test(id)) throw new HttpError(400, 'Mã bản nháp không hợp lệ');
  return path.join(DRAFTS, `${id}.${ext}`);
}

export async function createDraft(text, voiceId, speed, onProgress, fit) {
  const { audio, ...info } = await narrate(text, voiceId, speed, onProgress, fit);
  fs.mkdirSync(DRAFTS, { recursive: true });
  const id = newId();
  fs.writeFileSync(draftFile(id), audio);
  fs.writeFileSync(draftFile(id, 'json'), JSON.stringify(info));
  const old = fs.readdirSync(DRAFTS).filter((f) => f.endsWith('.mp3'))
    .map((f) => [fs.statSync(path.join(DRAFTS, f)).mtimeMs, f.slice(0, -4)]).sort((a, b) => b[0] - a[0]).slice(KEEP);
  for (const [, name] of old) for (const ext of ['mp3', 'json']) fs.rmSync(path.join(DRAFTS, `${name}.${ext}`), { force: true });
  return { id, ...info };
}

export function useDraft(projectId, id, notify) {
  let audio;
  let info;
  try {
    audio = fs.readFileSync(draftFile(id));
    info = JSON.parse(fs.readFileSync(draftFile(id, 'json'), 'utf8'));
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(404, 'Bản giọng này không còn, hãy bấm Tạo giọng lại');
  }
  return addMedia(projectId, audio, info, notify);
}
