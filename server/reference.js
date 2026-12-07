// Đọc video mẫu từ link: tải phần tiếng bằng yt-dlp (có sẵn trong iContent Studio), chép lời bằng Whisper.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { DATA, HttpError } from './store.js';
import * as asr from './asr.js';

// Tải video mẫu bằng yt-dlp, dùng venv riêng trên máy phát triển (xem ghi chú tương tự trong asr.js).
const HOME = process.env.TOOL_VIENEU_DIR || 'D:\\iContent\\iContent';
const PYTHON = path.join(HOME, '.venv', 'Scripts', 'python.exe');

export const MAX_LINKS = 5;
const MAX_SECONDS = 20 * 60;
const CACHE = path.join(DATA, 'references');

export function cleanLinks(links) {
  const list = [...new Set((Array.isArray(links) ? links : []).map((l) => String(l || '').trim()).filter(Boolean))];
  if (list.length > MAX_LINKS) throw new HttpError(400, `Tối đa ${MAX_LINKS} link video mẫu mỗi lần`);
  return list.map((text) => {
    // Chia sẻ từ TikTok hay Facebook thường kèm chữ, chỉ lấy phần địa chỉ.
    const found = text.match(/https?:\/\/[^\s"'<>]+/i)?.[0];
    try { return new URL(found).href; }
    catch { throw new HttpError(400, `Link không hợp lệ: ${text.slice(0, 80)}`); }
  });
}

export function download(url, dir) {
  const args = ['-I', '-X', 'utf8', '-m', 'yt_dlp', '--ignore-config', '--no-playlist', '--no-warnings', '--no-progress', '--js-runtimes', `node:${process.execPath}`,
    '-f', 'bestaudio/best', '--max-filesize', '300M', '--match-filters', `duration <=? ${MAX_SECONDS}`,
    '--socket-timeout', '30', '--write-info-json', '-o', path.join(dir, 'video.%(ext)s'), '--', url];
  return new Promise((resolve, reject) => {
    execFile(PYTHON, args, { windowsHide: true, timeout: 8 * 60 * 1000, maxBuffer: 2e7 }, (error, stdout, stderr) => {
      const files = fs.readdirSync(dir);
      const media = files.find((f) => f.startsWith('video.') && !/\.(json|part|ytdl)$/.test(f));
      let info = {};
      try { info = JSON.parse(fs.readFileSync(path.join(dir, 'video.info.json'), 'utf8')); } catch { /* không có thông tin */ }
      if (media) return resolve({ file: path.join(dir, media), info });
      if (/does not pass filter/.test(stdout)) return reject(new Error(`Video dài hơn ${MAX_SECONDS / 60} phút`));
      if (/larger than max-filesize/.test(stdout)) return reject(new Error('File video quá lớn (trên 300 MB)'));
      const reason = String(stderr || error?.message || '').trim().split('\n').filter((l) => l.includes('ERROR')).at(-1);
      reject(new Error(reason?.replace(/^ERROR:\s*/, '').slice(0, 200) || 'Không tải được video từ link này'));
    });
  });
}

// Tìm video trên YouTube bằng yt-dlp: chạy ngầm, không cần đăng nhập, không tốn lượt ChoCode.
export async function searchYouTube(input) {
  const keyword = String(input || '').replace(/\s+/g, ' ').trim().slice(0, 100);
  if (!keyword) throw new HttpError(400, 'Nhập tên sản phẩm hoặc thương hiệu');
  if (!fs.existsSync(PYTHON)) throw new HttpError(400, `Tìm video YouTube cần iContent Studio ở ${HOME}`);
  const args = ['-I', '-X', 'utf8', '-m', 'yt_dlp', '--ignore-config', '--flat-playlist', '--no-warnings', '--socket-timeout', '30', '-J', '--', `ytsearch30:${keyword}`];
  const stdout = await new Promise((resolve, reject) => {
    execFile(PYTHON, args, { windowsHide: true, timeout: 90000, maxBuffer: 2e7 },
      (error, out) => (error ? reject(new HttpError(502, 'Không tìm được trên YouTube, kiểm tra mạng rồi thử lại')) : resolve(out)));
  });
  const videos = (JSON.parse(stdout).entries || []).filter((v) => /^[\w-]{11}$/.test(v?.id)).map((v) => ({
    url: `https://www.youtube.com/watch?v=${v.id}`,
    title: String(v.title || '').slice(0, 300),
    creator: String(v.channel || v.uploader || '').slice(0, 80),
    cover: `https://i.ytimg.com/vi/${v.id}/mqdefault.jpg`,
    seconds: Math.round(Number(v.duration) || 0),
    views: Math.max(0, Number(v.view_count) || 0),
  }));
  // Video đủ ngắn để đọc được lên trước, trong mỗi nhóm giữ thứ tự liên quan của YouTube.
  videos.sort((a, b) => (a.seconds > MAX_SECONDS) - (b.seconds > MAX_SECONDS));
  return { keyword, maxSeconds: MAX_SECONDS, videos: videos.slice(0, 20) };
}

async function readOne(url) {
  const saved = path.join(CACHE, `${crypto.createHash('sha1').update(url).digest('hex')}.json`);
  try { return JSON.parse(fs.readFileSync(saved, 'utf8')); } catch { /* chưa đọc lần nào */ }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reference-'));
  try {
    const { file, info } = await download(url, dir);
    const heard = await asr.fileWords(file, MAX_SECONDS);
    const result = {
      url,
      title: String(info.title || '').slice(0, 300),
      description: String(info.description || '').slice(0, 1500),
      transcript: heard.words.map((w) => w[2]).join(' '),
    };
    if (!result.transcript && !result.description) throw new Error('Video không có lời nói hay mô tả để phân tích');
    fs.mkdirSync(CACHE, { recursive: true });
    fs.writeFileSync(saved, JSON.stringify(result));
    return result;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// Đọc lần lượt từng link để không tốn RAM; link nào hỏng thì báo rõ và bỏ qua.
export async function readLinks(links, onStep) {
  const list = cleanLinks(links);
  if (!list.length) return { videos: [], failed: [] };
  if (!asr.isAvailable()) throw new HttpError(400, `Đọc video mẫu cần iContent Studio ở ${HOME}`);
  const videos = [];
  const failed = [];
  for (const [i, url] of list.entries()) {
    onStep?.(`Đang tải và nghe video mẫu ${i + 1}/${list.length}…`);
    try { videos.push(await readOne(url)); }
    catch (e) { failed.push({ url, reason: e.message }); }
  }
  if (!videos.length) throw new HttpError(502, `Không đọc được video mẫu nào. ${failed[0].reason}`);
  return { videos, failed };
}
