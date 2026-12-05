import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { ffmpeg, probe, videoEncoder } from './ffmpeg.js';
import { HttpError, newId, projectDir, putMedia, listMedia, listProjects } from './store.js';

const TYPES = {
  video: ['.mp4', '.mov', '.mkv', '.webm', '.avi', '.m4v'],
  audio: ['.mp3', '.wav', '.m4a', '.aac', '.ogg', '.flac', '.opus'],
  image: ['.jpg', '.jpeg', '.png', '.webp', '.bmp'],
};
const typeOf = (ext) => Object.keys(TYPES).find((t) => TYPES[t].includes(ext));

// Xử lý lần lượt từng file để không ngốn RAM khi tải lên nhiều video.
let queue = Promise.resolve();
let pending = 0;
export const isProcessing = () => pending > 0;
function enqueue(projectId, media, dir, notify) {
  pending++;
  queue = queue.then(() => prepare(projectId, media, dir, notify)).catch((e) => console.error(e.message)).finally(() => { pending--; });
}
// Làm tiếp những file còn dang dở từ lần chạy trước.
export function resumePending(notify) {
  for (const { id } of listProjects()) {
    for (const media of listMedia(id)) {
      if (media.status === 'processing') enqueue(id, media, path.join(projectDir(id), 'media'), notify);
    }
  }
}

export async function importUpload(projectId, req, name, notify) {
  const ext = path.extname(name).toLowerCase();
  const type = typeOf(ext);
  if (!type) throw new HttpError(400, `Định dạng ${ext || '(không có)'} chưa được hỗ trợ`);
  const id = newId();
  const file = id + ext;
  const full = path.join(projectDir(projectId), 'media', file);
  try {
    await pipeline(req, fs.createWriteStream(full));
  } catch (e) {
    fs.rmSync(full, { force: true });
    throw e;
  }
  return register(projectId, { id, name, type, file }, notify);
}

export async function register(projectId, base, notify) {
  const dir = path.join(projectDir(projectId), 'media');
  const full = path.join(dir, base.file);
  let info;
  try {
    info = await probe(full);
  } catch {
    fs.rmSync(full, { force: true });
    throw new HttpError(400, `Không đọc được file "${base.name}"`);
  }
  const media = {
    ...base,
    duration: base.type === 'image' ? 0 : info.duration,
    width: info.width,
    height: info.height,
    hasAudio: base.type !== 'image' && info.hasAudio,
    status: base.type === 'image' ? 'ready' : 'processing',
  };
  putMedia(projectId, media);
  if (media.status === 'processing') {
    enqueue(projectId, media, dir, notify);
  }
  return media;
}

async function drawWave(src, dir, id) {
  const file = `${id}.wave.png`;
  await ffmpeg(['-i', src, '-filter_complex', '[0:a:0]aformat=channel_layouts=mono,showwavespic=s=800x80:colors=#7ee7d6', '-frames:v', '1', path.join(dir, file)]);
  return file;
}

// Cho video tải lên từ trước, chưa có hình sóng âm.
export async function ensureWave(projectId, mediaId) {
  const find = () => listMedia(projectId).find((m) => m.id === mediaId);
  const media = find();
  if (!media?.hasAudio) throw new HttpError(400, 'File này không có âm thanh');
  if (media.wave || media.type !== 'video') return media;
  const dir = path.join(projectDir(projectId), 'media');
  const wave = await drawWave(path.join(dir, media.file), dir, media.id);
  const next = { ...(find() || media), wave };
  putMedia(projectId, next);
  return next;
}

// Tạo bản xem trước nhẹ (proxy) và ảnh thu nhỏ; bản gốc chỉ dùng khi xuất video.
async function prepare(projectId, media, dir, notify) {
  const src = path.join(dir, media.file);
  const done = { ...media, status: 'ready' };
  try {
    if (media.type === 'video') {
      const proxy = `${media.id}.proxy.mp4`;
      const enc = await videoEncoder();
      await ffmpeg(['-i', src, '-map', '0:v:0', '-map', '0:a:0?',
        '-vf', "scale='if(gt(iw,ih),-2,min(540,iw))':'if(gt(iw,ih),min(540,ih),-2)',fps=30",
        ...enc.args, '-pix_fmt', 'yuv420p', '-g', '15', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', path.join(dir, proxy)]);
      done.proxy = proxy;
      const thumb = `${media.id}.jpg`;
      await ffmpeg(['-ss', String(Math.min(1, media.duration / 2)), '-i', src, '-frames:v', '1', '-vf', 'scale=240:-2', path.join(dir, thumb)]);
      done.thumb = thumb;
      if (media.hasAudio) done.wave = await drawWave(src, dir, media.id);
    } else {
      done.thumb = await drawWave(src, dir, media.id);
    }
  } catch (e) {
    done.status = 'error';
    done.error = e.message;
  }
  // File có thể đã bị xóa trong lúc đang xử lý.
  if (!listMedia(projectId).some((m) => m.id === media.id)) return;
  putMedia(projectId, done);
  notify({ type: 'media', projectId, media: done });
}
