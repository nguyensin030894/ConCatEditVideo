// Thư viện âm thanh của người dùng: lấy tiếng từ link TikTok, YouTube… rồi ghép vào video.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ffmpeg, probe } from './ffmpeg.js';
import { register } from './media.js';
import { DATA, HttpError, newId, projectDir, listMedia, readJson, writeJson } from './store.js';
import { cleanLinks, download } from './reference.js';

// Lấy âm thanh từ link bằng yt-dlp, dùng venv riêng trên máy phát triển (xem ghi chú trong asr.js).
const HOME = process.env.TOOL_VIENEU_DIR || 'D:\\iContent\\iContent';
const PYTHON = path.join(HOME, '.venv', 'Scripts', 'python.exe');

const DIR = path.join(DATA, 'music');
const LIBRARY = path.join(DIR, 'library.json');
const library = () => readJson(LIBRARY, []);
const store = (list) => { fs.mkdirSync(DIR, { recursive: true }); writeJson(LIBRARY, list); };

export const list = () => library().filter((t) => fs.existsSync(path.join(DIR, t.file)));

export function fileOf(id) {
  const found = list().find((t) => t.id === id);
  if (!found) throw new HttpError(404, 'Âm thanh này không còn trong thư viện');
  return path.join(DIR, found.file);
}

// Tải lần lượt từng link để không ngốn mạng và RAM.
let queue = Promise.resolve();
export function addLink(link) {
  const [url] = cleanLinks([link]);
  if (!url) throw new HttpError(400, 'Hãy dán link video');
  if (!fs.existsSync(PYTHON)) throw new HttpError(400, `Lấy âm thanh từ link cần iContent Studio ở ${HOME}`);
  const job = queue.then(() => extract(url));
  queue = job.catch(() => {});
  return job;
}

async function extract(url) {
  const had = list().find((t) => t.url === url);
  if (had) return had;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sound-'));
  try {
    let got;
    try { got = await download(url, dir); }
    catch (e) { throw new HttpError(502, `Không lấy được âm thanh. ${e.message}`); }
    const id = newId();
    const file = `${id}.mp3`;
    const out = path.join(dir, 'sound.mp3');
    // Cân âm lượng để các bản to ngang nhau.
    try { await ffmpeg(['-i', got.file, '-vn', '-af', 'loudnorm=I=-16:TP=-1.5:LRA=11', '-ar', '44100', '-b:a', '192k', out]); }
    catch { throw new HttpError(502, 'Video ở link này không có âm thanh'); }
    const { duration } = await probe(out);
    fs.mkdirSync(DIR, { recursive: true });
    fs.copyFileSync(out, path.join(DIR, file));
    const name = String(got.info.track || got.info.title || '').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Âm thanh từ link';
    const item = { id, name, url, duration, file };
    store([item, ...list()]);
    return item;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

export function rename(id, name) {
  const clean = String(name || '').trim().slice(0, 80);
  if (!clean) throw new HttpError(400, 'Tên không được để trống');
  fileOf(id);
  store(list().map((t) => (t.id === id ? { ...t, name: clean } : t)));
}

// Chỉ xóa khỏi thư viện; video đã ghép âm thanh này vẫn giữ bản riêng của dự án.
export function remove(id) {
  const file = fileOf(id);
  store(list().filter((t) => t.id !== id));
  fs.rmSync(file, { force: true });
}

// Bản 1.20 tự tạo nhạc bằng mã; người dùng không dùng nữa nên dọn các file đó.
export function removeGenerated() {
  if (!fs.existsSync(DIR)) return;
  for (const f of fs.readdirSync(DIR)) if (/^v1-[a-z-]+\.mp3(\.tmp)?$/.test(f)) fs.rmSync(path.join(DIR, f), { force: true });
}

export async function addToProject(projectId, id, notify) {
  const dir = path.join(projectDir(projectId), 'media');
  const had = listMedia(projectId).find((m) => m.music === id);
  if (had) return had;
  const source = fileOf(id);
  const { name } = list().find((t) => t.id === id);
  const mediaId = newId();
  const file = `${mediaId}.mp3`;
  fs.copyFileSync(source, path.join(dir, file));
  return register(projectId, { id: mediaId, name: `Nhạc: ${name}`, type: 'audio', file, music: id }, notify);
}
