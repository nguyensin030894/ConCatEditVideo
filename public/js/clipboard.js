// Ctrl+C / Ctrl+X / Ctrl+V cho clip trên dòng thời gian.
// Dán vào dòng thời gian: giữ đúng thứ tự và khoảng cách. Dán vào ô chữ: ra các dòng theo thứ tự.
import { $, state, uid, end, snapFrame, selectedClips, selectMany, seek, commit, removeClip, mediaOf, normalizeClip, formatTime, toast } from './core.js';

const TYPE = 'application/x-tooledit-clips';

// Đang gõ trong ô nhập, đang mở hộp thoại hoặc đang bôi đen chữ thì để trình duyệt tự xử lý.
const native = () => !state.project || document.querySelector('dialog[open]')
  || document.activeElement?.matches('textarea, input:not([type=range]):not([type=checkbox])')
  || !getSelection().isCollapsed;

function copy(e) {
  if (native()) return false;
  const clips = selectedClips().sort((a, b) => a.start - b.start);
  if (!clips.length) return false;
  e.preventDefault();
  e.clipboardData.setData(TYPE, JSON.stringify(clips));
  const text = clips.filter((c) => c.type === 'text').map((c) => c.text).join('\n');
  e.clipboardData.setData('text/plain', text || `${clips.length} clip`);
  return clips.length;
}

addEventListener('copy', (e) => {
  const count = copy(e);
  if (count) toast(`Đã sao chép ${count} clip. Ctrl+V để dán.`);
});
addEventListener('cut', (e) => {
  if (copy(e)) removeClip($('#ripple').checked);
});

// Mốc sớm nhất tính từ con trỏ mà cả nhóm đặt vừa, không đè lên clip nào.
function place(group, from) {
  const others = state.project.clips;
  const fits = (at) => group.every((c) => others.every((x) => x.track !== c.track
    || at + c.offset + c.dur <= x.start + 1e-3 || at + c.offset >= end(x) - 1e-3));
  const after = group.flatMap((c) => others.filter((x) => x.track === c.track).map((x) => end(x) - c.offset));
  return [from, ...after.filter((at) => at > from).sort((a, b) => a - b)].find(fits) ?? from;
}

function paste(clips) {
  // Dán sang dự án khác: chữ dùng được ngay, còn clip video / âm thanh cần file của dự án đó.
  const usable = clips.filter((c) => c.type === 'text' || mediaOf(c));
  if (!usable.length) return toast('Các clip này dùng file không có trong dự án đang mở', true);
  const first = Math.min(...usable.map((c) => c.start));
  const group = usable.map((c) => ({ ...c, offset: c.start - first }));
  const wanted = snapFrame(state.time);
  const at = place(group, wanted);
  const ids = new Map(group.map((c) => [c.id, uid()]));
  const captions = uid();
  const made = group.map(({ offset, ...c }) => {
    const clip = normalizeClip({ ...c, id: ids.get(c.id), start: at + offset });
    // Chỉ giữ liên kết giữa những clip được dán cùng nhau; bỏ "auto" để tạo lại giọng không xóa bản dán.
    for (const key of ['linked', 'speaks', 'captionOf']) {
      if (ids.has(clip[key])) clip[key] = ids.get(clip[key]); else delete clip[key];
    }
    if (clip.captionGroup) clip.captionGroup = captions;
    delete clip.auto;
    return clip;
  });
  state.project.clips.push(...made);
  commit();
  seek(at);
  selectMany(made.map((c) => c.id));
  const moved = at - wanted > 0.05 ? ` tại ${formatTime(at)} (chỗ con trỏ đã có clip)` : '';
  const skipped = clips.length - usable.length;
  toast(`Đã dán ${made.length} clip${moved}${skipped ? `, bỏ qua ${skipped} clip thiếu file` : ''}`);
}

addEventListener('paste', (e) => {
  if (native()) return;
  const data = e.clipboardData.getData(TYPE);
  if (!data) return;
  e.preventDefault();
  try { paste(JSON.parse(data)); } catch { toast('Không dán được nội dung này', true); }
});

// Bấm xuống vùng dòng thời gian thì bỏ phần chữ đang bôi đen, để Ctrl+C chép clip.
$('footer').addEventListener('pointerdown', () => getSelection().removeAllRanges(), true);
