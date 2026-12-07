// Video động: Flow tự nói nên chỉ khi có clip mới biết lời nằm ở đâu. Nghe từng clip, ghép mốc nghe được
// vào đúng từng chữ của kịch bản (để phụ đề khớp) và tìm chỗ bắt đầu / kết thúc lời (để cắt khoảng lặng).
import path from 'node:path';
import * as asr from './asr.js';
import { listMedia, projectDir, putMedia } from './store.js';

const split = (text) => String(text || '').split(/\s+/).filter(Boolean); // cùng cách tách chữ với giao diện
const plain = (word) => String(word).normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

// heard: [[bắt đầu, kết thúc, chữ]]. Trả về mốc [bắt đầu, kết thúc] cho từng chữ của kịch bản.
export function align(text, heard) {
  const words = split(text);
  const a = words.map(plain);
  const b = heard.map((w) => plain(w[2]));
  // Chuỗi con chung dài nhất: những chữ nghe được trùng với kịch bản làm mốc.
  const best = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) best[i][j] = a[i] && a[i] === b[j] ? best[i + 1][j + 1] + 1 : Math.max(best[i + 1][j], best[i][j + 1]);
  }
  const times = new Array(words.length).fill(null);
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    if (a[i] && a[i] === b[j] && best[i][j] === best[i + 1][j + 1] + 1) times[i++] = [heard[j][0], heard[j++][1]];
    else if (best[i + 1][j] >= best[i][j + 1]) i++;
    else j++;
  }
  // Chữ không trùng (số đọc thành chữ, nghe nhầm) được chia đều theo độ dài vào khoảng giữa hai mốc.
  for (let i = 0; i < words.length;) {
    if (times[i]) { i++; continue; }
    let end = i;
    while (end < words.length && !times[end]) end++;
    const from = i ? times[i - 1][1] : heard[0][0];
    const to = Math.max(from, end < words.length ? times[end][0] : heard.at(-1)[1]);
    const total = words.slice(i, end).reduce((n, w) => n + w.length + 1, 0);
    let t = from;
    for (; i < end; i++) {
      const next = t + ((to - from) * (words[i].length + 1)) / total;
      times[i] = [t, next];
      t = next;
    }
  }
  return times.map(([x, y]) => [Math.round(x * 1000) / 1000, Math.round(y * 1000) / 1000]);
}

// Nghe các clip của job (đã nghe rồi thì dùng lại). Trả về { available, media: [clip có thêm .speech] }.
export async function listenClips(id, scenes) {
  if (!asr.isAvailable()) return { available: false, media: [] };
  const out = [];
  for (const scene of scenes) {
    let media = listMedia(id).find((m) => m.id === scene.clip);
    if (!media?.hasAudio || !split(scene.text).length) continue;
    if (media.speech?.text !== scene.text) {
      const heard = (await asr.fileWords(path.join(projectDir(id), 'media', media.file), 60)).words;
      media = listMedia(id).find((m) => m.id === scene.clip); // trong lúc nghe, danh sách media có thể đã đổi
      if (!media || !heard.length) continue;
      media.speech = { text: scene.text, from: heard[0][0], to: heard.at(-1)[1], words: align(scene.text, heard) };
      putMedia(id, media);
    }
    out.push(media);
  }
  return { available: true, media: out };
}
