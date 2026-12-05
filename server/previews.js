// Đoạn nghe thử: lưu lại trên đĩa và đọc sẵn các giọng Việt, để bấm là nghe được ngay.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA } from './store.js';
import { narrate } from './narrate.js';
import * as vieneu from './vieneu.js';

const DIR = path.join(DATA, 'previews');
const KEEP = 400; // số đoạn giữ lại
// Câu mẫu để nghe thử giọng (giao diện dùng đúng câu này). Đoạn đã đọc nằm trong thư mục dữ liệu nên cập nhật
// phần mềm không mất; đừng đổi câu hay cách đặt tên file, nếu không mọi giọng phải đọc lại.
export const SAMPLE = 'Xin chào, đây là giọng đọc thử của tôi.';

const clean = (text) => String(text || '').normalize('NFC').trim();
const fileOf = (text, voiceId) => path.join(DIR, `${crypto.createHash('sha1').update(`v2\n${voiceId}\n${clean(text)}`).digest('hex')}.mp3`);

const rendering = new Map();

export function get(text, voiceId) {
  const file = fileOf(text, voiceId);
  if (fs.existsSync(file)) return Promise.resolve(fs.readFileSync(file));
  if (!rendering.has(file)) {
    rendering.set(file, (async () => {
      const { audio } = await narrate(text, voiceId, 1);
      fs.mkdirSync(DIR, { recursive: true });
      fs.writeFileSync(file, audio);
      prune();
      return audio;
    })().finally(() => rendering.delete(file)));
  }
  return rendering.get(file);
}

function prune() {
  const files = fs.readdirSync(DIR).map((f) => path.join(DIR, f)).map((f) => [fs.statSync(f).mtimeMs, f]).sort((a, b) => b[0] - a[0]);
  for (const [, f] of files.slice(KEEP)) fs.rmSync(f, { force: true });
}

/* ---------- Đọc sẵn ---------- */
let job = { text: '', queue: [], error: '' };
let looping = false;

// Chỉ đọc sẵn giọng VieNeu (chạy trên máy); mẫu VoiceStudio thì phải tạo hồ sơ nên để lúc bấm mới đọc.
const localVoices = () => vieneu.listVoices().map((v) => v.id);
const ready = (text, id) => fs.existsSync(fileOf(text, id));

export function status() {
  const ids = job.text ? localVoices() : [];
  return { total: ids.length, ready: ids.filter((id) => ready(job.text, id)).length, working: job.queue.length > 0, error: job.error };
}

// Câu mới hoặc giọng mới được chọn thì xếp lại hàng, giọng đang chọn đọc trước.
export function prefetch(text, selected) {
  const sentence = clean(text).slice(0, 400);
  if (!sentence) return status();
  const ids = localVoices();
  if (ids.includes(selected)) ids.unshift(...ids.splice(ids.indexOf(selected), 1));
  job = { text: sentence, queue: ids.filter((id) => !ready(sentence, id)), error: '' };
  run();
  return status();
}

async function run() {
  if (looping) return;
  looping = true;
  let rendered = 0;
  while (job.queue.length) {
    const current = job;
    try {
      await get(current.text, current.queue[0]);
      current.queue.shift();
      rendered++;
    } catch (e) {
      current.error = e.message;
      current.queue.length = 0;
    }
  }
  looping = false;
  if (rendered > 3) vieneu.releaseSoon();
}
