// Chép lời trong video bằng Whisper đã cài sẵn trong iContent Studio (chạy trên máy, không tải thêm gì).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ffmpeg } from './ffmpeg.js';
import { HttpError, newId, projectDir, listMedia } from './store.js';

// Tạo phụ đề bằng faster-whisper, dùng venv riêng trên máy phát triển (tính năng này chưa tách ra
// để chạy không cần cài gì thêm; giọng đọc đã tách ra, xem voicesetup.js).
const HOME = process.env.TOOL_VIENEU_DIR || 'D:\\iContent\\iContent';
const PYTHON = path.join(HOME, '.venv', 'Scripts', 'python.exe');
const WORKER = path.join(path.dirname(fileURLToPath(import.meta.url)), 'asr_worker.py');

export const isAvailable = () => fs.existsSync(PYTHON);
export const pythonPath = () => PYTHON; // Video Agent dùng chung Whisper này để kiểm tra giọng đọc

// Chạy xong là thoát nên không chiếm RAM lâu. Mỗi lần chỉ nghe một đoạn.
let queue = Promise.resolve();
function listen(file) {
  const run = () => new Promise((resolve, reject) => {
    execFile(PYTHON, ['-I', '-X', 'utf8', WORKER, file], {
      windowsHide: true, timeout: 20 * 60 * 1000, maxBuffer: 3e7, env: { ...process.env, HF_HUB_OFFLINE: '1' },
    }, (error, stdout, stderr) => {
      if (!error) {
        try { return resolve(JSON.parse(stdout)); } catch { /* báo lỗi ở dưới */ }
      }
      const reason = String(stderr || error?.message || '').trim().split('\n').at(-1);
      reject(new HttpError(500, `Không nghe được lời trong video. ${reason}`.slice(0, 300)));
    });
  });
  const result = queue.then(run);
  queue = result.catch(() => {});
  return result;
}

// Chép lời một file âm thanh / video bất kỳ nằm trên máy.
export async function fileWords(file, maxSeconds) {
  const raw = path.join(os.tmpdir(), `asr-${newId()}.f32`);
  try {
    await ffmpeg(['-i', file, '-t', String(maxSeconds), '-vn', '-ac', '1', '-ar', '16000', '-f', 'f32le', raw]);
    return await listen(raw);
  } finally {
    fs.rmSync(raw, { force: true });
  }
}

// Trả về các từ [bắt đầu, kết thúc, chữ, hết câu] theo giây trong file gốc.
export async function words(projectId, mediaId, start = 0, duration) {
  if (!isAvailable()) throw new HttpError(400, `Tạo phụ đề cần iContent Studio ở ${HOME}`);
  const media = listMedia(projectId).find((m) => m.id === mediaId);
  if (!media?.hasAudio) throw new HttpError(400, 'File này không có âm thanh');
  const from = Math.max(0, Number(start) || 0);
  const length = Number(duration) > 0 ? ['-t', String(Number(duration))] : [];
  const raw = path.join(os.tmpdir(), `asr-${newId()}.f32`);
  try {
    await ffmpeg(['-ss', String(from), ...length, '-i', path.join(projectDir(projectId), 'media', media.file), '-vn', '-ac', '1', '-ar', '16000', '-f', 'f32le', raw]);
    const result = await listen(raw);
    return { language: result.language, words: result.words.map(([a, b, text, last]) => [a + from, b + from, text, last]) };
  } finally {
    fs.rmSync(raw, { force: true });
  }
}
