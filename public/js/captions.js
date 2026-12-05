// Tạo phụ đề từ tiếng nói có sẵn trong một clip và đặt vào hàng Phụ đề.
import { state, $, api, toast, uid, end, commit, select, snapFrame, mediaOf } from './core.js';
import { subStyle, captionClip } from './substyle.js';
import { pause } from './preview.js';

let running = false;

// Gộp từ thành từng dòng: ngắt ở cuối câu, chỗ nghỉ, hoặc khi dòng đã dài.
function lines(words, maxWords) {
  const out = [];
  let line = [];
  words.forEach((w, i) => {
    line.push(w);
    const next = words[i + 1];
    const chars = line.reduce((n, x) => n + x.text.length + 1, 0);
    const stop = !next || w.last || /[.!?…]$/.test(w.text) || next.start - w.end >= 0.5 || line.length >= maxWords || chars + next.text.length > 40
      || (/[,;:]$/.test(w.text) && line.length >= maxWords / 2);
    if (stop) { out.push(line); line = []; }
  });
  return out;
}

function build(source, heard, { look, perLine }) {
  // Đổi mốc trong file gốc sang mốc trên dòng thời gian, chỉ lấy phần clip đang dùng.
  const words = heard
    .map(([a, b, text, last]) => ({ start: source.start + (a - source.in) / source.speed, end: source.start + (b - source.in) / source.speed, text, last }))
    .filter((w) => (w.start + w.end) / 2 >= source.start && (w.start + w.end) / 2 < end(source));
  const groups = lines(words, perLine);
  const clips = [];
  let free = source.start;
  groups.forEach((group, i) => {
    const start = Math.max(free, snapFrame(group[0].start));
    const following = groups[i + 1] ? snapFrame(groups[i + 1][0].start) : end(source);
    const stop = Math.min(end(source), following, snapFrame(group.at(-1).end + 0.4));
    if (stop - start < 0.1) return;
    const clip = captionClip(group.map((w) => w.text).join(' '), start, stop - start, look);
    Object.assign(clip, {
      captionOf: source.id,
      words: group.map((w) => [Math.max(0, w.start - start), Math.max(0, Math.min(stop, w.end) - start)]),
    });
    clips.push(clip);
    free = stop;
  });
  return clips;
}

// Nhiều đoạn cùng một file thì chỉ nghe một lần trên khoảng bao trùm.
function ranges(sources) {
  const byMedia = new Map();
  for (const c of sources) {
    const r = byMedia.get(c.mediaId) || { from: Infinity, to: 0, clips: [] };
    r.from = Math.min(r.from, c.in);
    r.to = Math.max(r.to, c.in + c.dur * c.speed);
    r.clips.push(c);
    byMedia.set(c.mediaId, r);
  }
  return [...byMedia];
}

const overlap = (a, b) => a.start < end(b) - 1e-3 && end(a) > b.start + 1e-3;

export async function makeCaptions(clips) {
  if (running) return toast('Đang tạo phụ đề, đợi một chút');
  // Tiếng đã tách mà chọn cùng hình của nó thì chỉ tính một lần.
  const picked = new Set(clips.map((c) => c.id));
  const sources = clips.filter((c) => mediaOf(c)?.hasAudio && !(c.linked && picked.has(c.linked))).sort((a, b) => a.start - b.start);
  if (!sources.length) return toast('Các clip đã chọn không có tiếng', true);
  running = true;
  pause();
  const project = state.project;
  const notice = Object.assign(document.createElement('div'), { className: 'toast', textContent: '📝 Đang nghe và tạo phụ đề… có thể mất một lúc' });
  $('#toasts').append(notice);
  try {
    const heard = new Map();
    const groups = ranges(sources);
    for (const [i, [mediaId, r]] of groups.entries()) {
      if (groups.length > 1) notice.textContent = `📝 Đang nghe file ${i + 1}/${groups.length}…`;
      const { words } = await api(`/api/projects/${project.id}/captions`, { method: 'POST', json: { mediaId, start: r.from, duration: r.to - r.from } });
      heard.set(mediaId, words);
    }
    // Trong lúc chờ có thể đã đổi dự án, xóa hoặc dời clip.
    if (state.project !== project) return;
    const alive = sources.filter((c) => project.clips.includes(c));
    const made = [];
    for (const source of alive) {
      // Hai đoạn chạy cùng lúc thì chỉ giữ phụ đề của đoạn đứng trước.
      made.push(...build(source, heard.get(source.mediaId), subStyle()).filter((c) => !made.some((m) => overlap(m, c))));
    }
    if (!made.length) return toast('Không nghe thấy lời nói nào trong các đoạn này', true);
    const old = project.clips.filter((c) => c.track === 'sub' && alive.some((s) => overlap(c, s)));
    if (old.length && !confirm(`Các đoạn này đã có ${old.length} phụ đề. Thay bằng phụ đề mới? (Ctrl+Z để lấy lại)`)) return;
    const group = uid();
    project.clips = project.clips.filter((c) => !old.includes(c));
    // Không gắn "auto": tạo lại giọng đọc sẽ không xóa phụ đề lấy từ video.
    project.clips.push(...made.map((c) => ({ ...c, captionGroup: group })));
    commit();
    select(null);
    toast(`Đã thêm ${made.length} dòng phụ đề vào hàng Phụ đề`);
  } catch (e) {
    toast(e.message, true);
  } finally {
    notice.remove();
    running = false;
  }
}
