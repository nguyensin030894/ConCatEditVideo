// Menu chuột phải trên clip trong dòng thời gian.
import { $, state, clipById, selectedClips, commit, emit, select, mediaOf, canDetach, detachAudio, toggleMute, splitClip, duplicateClip, removeClip, end } from './core.js';
import { pause } from './preview.js';
import { makeCaptions } from './captions.js';

let menu = null;
export function closeMenu() {
  menu?.remove();
  menu = null;
}

function openMenu(x, y, items) {
  closeMenu();
  menu = Object.assign(document.createElement('div'), { id: 'menu' });
  for (const [label, action, enabled = true] of items) {
    const button = Object.assign(document.createElement('button'), { textContent: label, disabled: !enabled });
    button.onclick = () => { closeMenu(); action(); };
    menu.append(button);
  }
  document.body.append(menu);
  // Mở lên trên hoặc sang trái nếu sát mép cửa sổ.
  menu.style.left = `${Math.max(4, Math.min(x, innerWidth - menu.offsetWidth - 4))}px`;
  menu.style.top = `${y + menu.offsetHeight > innerHeight ? Math.max(4, y - menu.offsetHeight) : y}px`;
}

function groupItems(clips) {
  const sounding = clips.filter((c) => c.type !== 'text' && mediaOf(c)?.hasAudio);
  const mute = (muted) => () => {
    for (const c of sounding) c.muted = muted;
    commit();
    emit('select');
  };
  return [
    [`📝 Tạo phụ đề cho ${sounding.length} đoạn`, () => makeCaptions(sounding), sounding.length > 0],
    ['🔇 Tắt tiếng', mute(true), sounding.some((c) => !c.muted)],
    ['🔊 Bật tiếng', mute(false), sounding.some((c) => c.muted)],
    ['⧉ Nhân đôi cả nhóm', duplicateClip],
    [`🗑 Xóa ${clips.length} clip`, () => removeClip($('#ripple').checked)],
  ];
}

$('#tracks').addEventListener('contextmenu', (e) => {
  e.preventDefault();
  const target = e.target.closest('.clip');
  if (!target) return closeMenu();
  pause();
  // Chuột phải vào một clip trong nhóm đang chọn thì menu áp dụng cho cả nhóm.
  if (state.multi.includes(target.dataset.id)) return openMenu(e.clientX, e.clientY, groupItems(selectedClips()));
  select(target.dataset.id);
  const c = clipById(target.dataset.id);
  const items = [];
  if (c.type === 'video' || c.type === 'audio') {
    items.push(['📝 Tạo phụ đề', () => makeCaptions([c]), !!mediaOf(c)?.hasAudio]);
  }
  if (c.type === 'video') {
    const hasAudio = !!mediaOf(c)?.hasAudio;
    items.push(['🎵 Tách âm thanh', () => detachAudio(c), canDetach(c)]);
    items.push([c.muted ? '🔊 Bật lại tiếng của video' : '🔇 Tắt tiếng video', () => toggleMute(c), hasAudio]);
  } else if (c.type === 'audio') {
    items.push([c.muted ? '🔊 Bật tiếng' : '🔇 Tắt tiếng', () => toggleMute(c)]);
  }
  items.push(['✂ Cắt tại con trỏ', splitClip, state.time > c.start + 0.05 && state.time < end(c) - 0.05]);
  items.push(['⧉ Nhân đôi', duplicateClip]);
  items.push(['🗑 Xóa', () => removeClip($('#ripple').checked)]);
  openMenu(e.clientX, e.clientY, items);
});

addEventListener('pointerdown', (e) => { if (menu && !menu.contains(e.target)) closeMenu(); }, true);
addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenu(); });
addEventListener('blur', closeMenu);
addEventListener('resize', closeMenu);
$('#tracksScroll').addEventListener('scroll', closeMenu);
