// Hiệu ứng âm thanh tự tạo bằng ffmpeg (không cần tải gì): vút chuyển cảnh, chuông, chiêng. Tạo một lần rồi ghép vào dự án như nhạc nền.
import fs from 'node:fs';
import path from 'node:path';
import { ffmpeg } from './ffmpeg.js';
import { register } from './media.js';
import { DATA, HttpError, newId, projectDir, listMedia } from './store.js';

const DIR = path.join(DATA, 'sfx');
const EXPR = 'aevalsrc';
// name -> [nhãn, độ dài giây, bộ lọc/nguồn ffmpeg]
const KINDS = {
  whoosh: ['Vút chuyển cảnh', 0.7, ['-f', 'lavfi', '-i', 'anoisesrc=d=0.7:c=pink:a=0.6', '-af', 'bandpass=f=900:w=1.6,highpass=f=300,lowpass=f=5200,afade=t=in:d=0.3,afade=t=out:st=0.3:d=0.4,volume=2.2']],
  chime: ['Chuông ngân', 2.4, ['-f', 'lavfi', '-i', `${EXPR}='0.45*sin(2*PI*1046*t)*exp(-2.2*t)+0.3*sin(2*PI*1568*t)*exp(-3*t)+0.2*sin(2*PI*2093*t)*exp(-4*t)':d=2.4:s=44100`, '-af', 'aecho=0.6:0.5:120:0.35']],
  gong: ['Chiêng trầm', 3.2, ['-f', 'lavfi', '-i', `${EXPR}='0.55*sin(2*PI*110*t)*exp(-1.1*t)+0.3*sin(2*PI*221*t)*exp(-1.6*t)+0.18*sin(2*PI*334*t)*exp(-2.2*t)':d=3.2:s=44100`, '-af', 'lowpass=f=1800,aecho=0.7:0.6:90:0.4']],
};

export async function fileOf(name) {
  const kind = KINDS[name];
  if (!kind) throw new HttpError(404, 'Không có hiệu ứng âm thanh này');
  fs.mkdirSync(DIR, { recursive: true });
  const file = path.join(DIR, `${name}.wav`);
  if (!fs.existsSync(file)) await ffmpeg([...kind[2], '-ar', '44100', '-ac', '2', file]);
  return file;
}

// Đưa hiệu ứng vào dự án (mỗi hiệu ứng một media, dùng lại cho mọi chỗ cần).
export async function addToProject(projectId, name, notify) {
  const had = listMedia(projectId).find((m) => m.sfx === name);
  if (had) return had;
  const source = await fileOf(name);
  const mediaId = newId();
  const file = `${mediaId}.wav`;
  fs.copyFileSync(source, path.join(projectDir(projectId), 'media', file));
  return register(projectId, { id: mediaId, name: `Hiệu ứng: ${KINDS[name][0]}`, type: 'audio', file, sfx: name }, notify);
}
