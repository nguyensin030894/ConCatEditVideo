// Thu âm trong phần mềm (gộp từ tool Trans Voice): nhận file micro, đổi giọng bằng FFmpeg rồi đưa vào dự án như một file âm thanh.
import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { ffmpeg } from './ffmpeg.js';
import { HttpError, newId, projectDir } from './store.js';
import { register } from './media.js';

const RATE = 48000;

// pitch: nửa cung (-12..12), gain: phần trăm (50..200), clean: lọc ồn nhẹ.
function filters({ pitch, gain, clean }) {
  const f = [];
  if (clean) f.push('highpass=f=80', 'afftdn=nf=-25');
  if (pitch) {
    const r = 2 ** (pitch / 12);
    // Đổi tốc độ mẫu để đổi cao độ, rồi kéo dài lại cho đúng thời lượng ban đầu.
    f.push(`asetrate=${Math.round(RATE * r)}`, `aresample=${RATE}`, `atempo=${(1 / r).toFixed(5)}`);
  }
  if (gain !== 1) f.push(`volume=${gain.toFixed(2)}`);
  return f;
}

export async function save(projectId, req, q, notify) {
  const pitch = Math.max(-12, Math.min(12, Math.round(Number(q.get('pitch')) || 0)));
  const gain = Math.max(0.5, Math.min(2, (Number(q.get('gain')) || 100) / 100));
  const clean = q.get('clean') === '1';
  const label = (q.get('name') || '').trim().slice(0, 60);
  const dir = path.join(projectDir(projectId), 'media');
  const id = newId();
  const raw = path.join(dir, `${id}.rec`);
  const file = `${id}.m4a`;
  try {
    await pipeline(req, fs.createWriteStream(raw));
    if (!fs.statSync(raw).size) throw new HttpError(400, 'Bản thu trống, hãy thu lại');
    const af = filters({ pitch, gain, clean });
    await ffmpeg(['-i', raw, '-vn', '-ac', '1', '-ar', String(RATE), ...(af.length ? ['-af', af.join(',')] : []), '-c:a', 'aac', '-b:a', '160k', path.join(dir, file)]);
  } catch (e) {
    fs.rmSync(path.join(dir, file), { force: true });
    throw e instanceof HttpError ? e : new HttpError(400, 'Không xử lý được bản thu: ' + e.message.split('\n')[0]);
  } finally {
    fs.rmSync(raw, { force: true });
  }
  const stamp = new Date().toTimeString().slice(0, 8).replace(/:/g, '');
  return register(projectId, { id, name: `${label || 'Thu âm'} ${stamp}.m4a`, type: 'audio', file }, notify);
}
