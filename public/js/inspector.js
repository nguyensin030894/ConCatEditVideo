// Bảng chỉnh thuộc tính của clip đang chọn.
import { $, state, on, selectedClip, selectedClips, select, removeClip, mediaOf, commit, changed, clamp, end, snapFrame, toast, previousClip, applyTransitionToAll, TRANSITIONS, canDetach, detachAudio, textGroup, selectMany, speedGroup, isSub, emit, speakJob } from './core.js';
import { previewRange } from './preview.js';
import { el, field, slider, choice, group, percent, seconds } from './controls.js';
import { GRADE_DEFAULT, isGraded } from './grade.js';
import { MOTIONS } from './motion.js';
import { textFields, groupStyleFields } from './textinspector.js';
import { makeCaptions } from './captions.js';

const panel = $('#inspector');

const FILTERS = {
  'Gốc': [1, 1, 1], 'Tươi sáng': [1.08, 1.08, 1.25], 'Điện ảnh': [0.95, 1.18, 0.85],
  'Nhạt hoài cổ': [1.1, 0.85, 0.7], 'Đen trắng': [1, 1.1, 0],
};

/* ---------- Chỉnh màu và làm đẹp da, cho một hoặc nhiều đoạn ---------- */
const signed = (v) => `${v > 0 ? '+' : ''}${Math.round(v * 100)}`;
const BASIC = ['brightness', 'contrast', 'saturation'];
const isVisual = (c) => c.type === 'video' || c.type === 'image';
const everyVisual = () => state.project.clips.filter(isVisual);

// Chép toàn bộ màu và da của một đoạn sang mọi đoạn video, ảnh.
function applyColorToAll(source) {
  const all = everyVisual();
  for (const c of all) {
    for (const key of BASIC) c[key] = source[key];
    c.grade = source.grade && { ...source.grade };
  }
  commit();
  toast(`Đã áp dụng màu cho ${all.length} đoạn (Ctrl+Z để hoàn tác)`);
}

function colorFields(clips) {
  const lead = clips[0];
  const single = clips.length === 1;
  const button = (text, action, className = 'wide') => Object.assign(el('button', { type: 'button', className, textContent: text }), { onclick: action });
  const done = () => { commit(); render(); };
  // Mỗi lần đổi thì tạo bộ giá trị mới, để hai nửa của clip đã cắt không dính chung.
  const regrade = (changes) => { for (const c of clips) c.grade = { ...GRADE_DEFAULT, ...c.grade, ...changes }; };
  const basic = Object.fromEntries(BASIC.map((k) => [k, lead[k]]));
  const plain = (key, label, min, max) => slider(basic, key, label, min, max, 0.01, percent, () => { for (const c of clips) c[key] = basic[key]; });
  const value = { ...GRADE_DEFAULT, ...lead.grade };
  const bar = (key, label, min = -1) => slider(value, key, label, min, 1, 0.05, min < 0 ? signed : percent, () => regrade({ [key]: value[key] }));
  const preset = el('select', {}, new Option('— chọn bộ lọc —', ''), ...Object.keys(FILTERS).map((n) => new Option(n, n)));
  preset.onchange = () => {
    if (!preset.value) return;
    for (const c of clips) [c.brightness, c.contrast, c.saturation] = FILTERS[preset.value];
    done();
  };
  const toAll = () => button('✔ Áp dụng màu này cho toàn bộ các đoạn', () => applyColorToAll(lead), 'primary wide');
  const graded = clips.some((c) => isGraded(c.grade));

  return [
    el('h3', { textContent: single ? 'Màu video' : `Màu video (${clips.length} đoạn)` }),
    ...(single
      ? [el('div', { className: 'field' }, toAll()), el('div', { className: 'field' }, button('Chọn toàn bộ các đoạn để chỉnh chung', () => selectMany(everyVisual().map((c) => c.id))))]
      : [el('p', { className: 'muted', textContent: 'Kéo thanh nào thì mục đó đổi cho tất cả đoạn đang chọn.' })]),
    field('Bộ lọc', preset),
    plain('brightness', 'Độ sáng', 0.3, 1.7),
    plain('contrast', 'Tương phản', 0.3, 1.7),
    plain('saturation', 'Bão hòa', 0, 2.5),
    group('Chỉnh màu', graded,
      bar('temperature', 'Nhiệt độ màu (lạnh ↔ ấm)'),
      bar('tint', 'Ám màu (xanh lá ↔ tím hồng)'),
      bar('shadows', 'Vùng tối'),
      bar('highlights', 'Vùng sáng'),
      bar('vibrance', 'Độ rực màu')),
    group('Làm đẹp da', graded,
      button('✨ Làm đẹp nhanh', () => { regrade({ smooth: 0.6, blemish: 0.6, skinLight: 0.25, skinTone: 0.1 }); done(); }),
      bar('smooth', 'Mịn da', 0),
      bar('blemish', 'Xóa mụn, vết thâm', 0),
      bar('skinLight', 'Sáng da (ngăm ↔ trắng)'),
      bar('skinTone', 'Tông da (vàng ↔ hồng)'),
      el('p', { className: 'muted', textContent: 'Chỉ tác động vùng có màu da; đồ vật cùng màu da cũng bị ảnh hưởng nhẹ. Mụn to hoặc sẹo chỉ mờ bớt.' })),
    el('div', { className: 'field' }, toAll()),
    el('div', { className: 'field' }, button('Đặt lại màu và da', () => {
      for (const c of clips) Object.assign(c, { brightness: 1, contrast: 1, saturation: 1, grade: undefined });
      done();
    })),
  ];
}

function transitionFields(c) {
  const box = el('div', { className: 'field', id: 'transitionBox' });
  if (!previousClip(c)) {
    box.append(el('span', { textContent: 'Chuyển cảnh' }), el('p', { className: 'muted', textContent: 'Đặt clip này sát ngay sau một clip khác để thêm chuyển cảnh.' }));
    return box;
  }
  const type = el('select', {}, new Option('Không', ''), ...Object.entries(TRANSITIONS).map(([value, text]) => new Option(text, value)));
  type.value = c.transition?.type || '';
  type.onchange = () => {
    if (type.value) c.transition = { type: type.value, dur: c.transition?.dur || 0.5 };
    else delete c.transition;
    commit();
    render();
    // Phát thử đoạn nối để thấy ngay hiệu ứng.
    if (type.value) previewRange(c.start - 0.5, c.start + c.transition.dur + 0.5);
  };
  box.append(field('Chuyển cảnh từ clip trước', type));
  if (c.transition) {
    box.append(slider(c.transition, 'dur', 'Thời lượng chuyển', 0.2, 2, 0.1, seconds));
    const replay = el('button', { textContent: '▶ Xem thử' });
    replay.onclick = () => previewRange(c.start - 0.5, c.start + c.transition.dur + 0.5);
    box.append(replay);
  }
  const all = el('button', { className: 'wide', textContent: 'Áp dụng cho mọi điểm nối' });
  all.onclick = () => { applyTransitionToAll(c); toast('Đã áp dụng cho mọi điểm nối'); };
  box.append(all);
  return box;
}

// Chỉnh cỡ và vị trí của mọi dòng chữ trong nhóm, kể cả dòng chưa hiện trên khung hình.
function groupText(texts) {
  if (!texts.length) return [];
  const lead = texts[0];
  const group = textGroup(texts);
  const start = { x: lead.x, py: lead.py, scale: lead.scale };
  const value = { ...start };
  const apply = () => {
    group.zoom(value.scale / start.scale);
    group.move(value.x, value.py);
  };
  return [el('div', { id: 'groupText' },
    el('p', { className: 'muted', textContent: `${texts.length} dòng chữ: kéo trên khung video để dời, kéo 4 góc hoặc lăn chuột để phóng to, thu nhỏ.` }),
    slider(value, 'scale', 'Phóng to, thu nhỏ', 0.1, 4, 0.01, percent, apply),
    slider(value, 'x', 'Vị trí ngang', -0.5, 0.5, 0.01, percent, apply),
    slider(value, 'py', 'Vị trí dọc', 0, 1, 0.01, percent, apply))];
}

function groupSpeed(clips) {
  if (!clips.length) return [];
  const value = { speed: clips[0].speed };
  let apply = null;
  const box = slider(value, 'speed', `Tốc độ (${clips.length} đoạn)`, 0.25, 4, 0.05, (v) => `${v.toFixed(2)}x`, () => (apply ||= speedGroup(clips))(value.speed));
  box.querySelector('input').onchange = () => { apply = null; commit(); render(); };
  const mixed = clips.some((c) => c.speed !== value.speed);
  return [box, el('p', { className: 'muted', textContent: `${mixed ? 'Các đoạn đang khác tốc độ, kéo thanh để đặt chung. ' : ''}Clip phía sau cùng hàng tự dồn theo; chữ và phụ đề giữ nguyên vị trí.` })];
}

function groupPanel(clips) {
  const texts = clips.filter((c) => c.type === 'text');
  const visuals = clips.filter(isVisual);
  const sounding = clips.filter((c) => c.type !== 'text' && mediaOf(c)?.hasAudio);
  const button = (text, action, className = 'wide') => Object.assign(el('button', { className, textContent: text }), { onclick: action });
  const total = clips.reduce((n, c) => n + c.dur, 0);
  return [
    el('h3', { textContent: `Đã chọn ${clips.length} clip` }),
    el('p', { className: 'muted', textContent: `Tổng độ dài ${seconds(total)}` }),
    ...groupText(texts),
    ...(texts.length ? groupStyleFields(texts, render) : []),
    ...groupSpeed(clips.filter((c) => c.type === 'video' || c.type === 'audio')),
    ...(visuals.length ? colorFields(visuals) : []),
    ...(texts.some((c) => isSub(c.track)) ? [el('div', { className: 'field' }, (() => { const name = `🎙 Tạo giọng theo ${texts.filter((c) => isSub(c.track)).length} phụ đề đã chọn`; const b = button(name, () => { if (!speakJob.label) emit('speakSubs', { clips: texts }); }, 'primary wide'); b.dataset.speak = name; if (speakJob.label) { b.disabled = true; b.textContent = speakJob.label; } return b; })())] : []),
    el('div', { className: 'field' }, Object.assign(button(`📝 Tạo phụ đề cho ${sounding.length} đoạn`, () => makeCaptions(sounding), 'primary wide'), { disabled: !sounding.length })),
    el('div', { className: 'field' }, button('🗑 Xóa các clip đã chọn', () => removeClip($('#ripple').checked))),
    el('div', { className: 'field' }, button('Bỏ chọn (Esc)', () => select(null))),
    el('p', { className: 'muted', textContent: 'Shift + bấm để thêm hoặc bỏ từng clip. Kéo một clip trong nhóm để dời cả nhóm.' }),
  ];
}

function render() {
  if (state.project && state.multi.length) return panel.replaceChildren(...groupPanel(selectedClips()));
  const c = state.project && selectedClip();
  if (!c) {
    panel.replaceChildren(el('h3', { textContent: 'Thuộc tính' }), el('p', { className: 'muted', textContent: 'Chọn một clip trên dòng thời gian để chỉnh.' }),
      el('p', { className: 'muted', textContent: 'Chọn nhiều clip: kéo một khung trên chỗ trống, Shift + bấm, hoặc bấm tên hàng (VD: Video chính) để chọn cả hàng.' }),
      el('p', { className: 'muted', textContent: 'Phím tắt: Space phát/dừng · S cắt · Delete xóa · Ctrl+Z hoàn tác · Ctrl+C / Ctrl+V sao chép, dán · Ctrl+D nhân đôi · ←/→ lùi/tới 1 khung hình · ↑/↓ nhảy tới điểm cắt ·Ctrl+lăn chuột thu phóng.' }));
    return;
  }
  const parts = [];
  const media = c.mediaId && mediaOf(c);
  parts.push(el('h3', { textContent: c.type === 'text' ? 'Chữ' : media?.name || 'Clip' }));

  if (c.type === 'text') parts.push(...textFields(c, render));

  if (c.track === 'main') parts.push(transitionFields(c));

  if (c.type === 'video' || c.type === 'image') {
    const full = el('button', { className: 'wide', textContent: '⤢ Lấp đầy màn hình' });
    full.onclick = () => { Object.assign(c, { fit: 'cover', scale: 1, x: 0, y: 0 }); commit(); render(); };
    parts.push(el('div', { className: 'field' }, full));
    parts.push(choice(c, 'fit', 'Khung hình', [['cover', 'Lấp đầy (cắt mép)'], ['contain', 'Vừa khung'], ['blur', 'Vừa khung + nền mờ'], ['stretch', 'Kéo giãn (méo hình)']]));
    if (c.type === 'image') {
      c.motion ||= '';
      parts.push(choice(c, 'motion', 'Chuyển động ảnh', Object.entries(MOTIONS)));
    }
    parts.push(slider(c, 'scale', 'Phóng to', 0.1, 4, 0.01, percent));
    parts.push(slider(c, 'x', 'Vị trí ngang', -1, 1, 0.01, percent));
    parts.push(slider(c, 'y', 'Vị trí dọc', -1, 1, 0.01, percent));
    parts.push(slider(c, 'opacity', 'Độ hiện', 0, 1, 0.05, percent));
    parts.push(...colorFields([c]));
  }

  if (c.type === 'video' || c.type === 'audio') {
    // Đổi tốc độ thì độ dài clip đổi theo, không đè lên clip phía sau.
    const source = c.dur * c.speed;
    parts.push(slider(c, 'speed', 'Tốc độ', 0.25, 4, 0.05, (v) => `${v.toFixed(2)}x`, () => {
      const next = Math.min(Infinity, ...state.project.clips.filter((x) => x.track === c.track && x !== c && x.start >= c.start).map((x) => x.start));
      c.dur = clamp(snapFrame(source / c.speed), 0.1, next - c.start);
    }));
    if (media?.hasAudio) {
      parts.push(slider(c, 'volume', 'Âm lượng', 0, 2, 0.05, percent));
      const mute = el('input', { type: 'checkbox', checked: c.muted });
      mute.onchange = () => { c.muted = mute.checked; commit(); };
      parts.push(el('label', { className: 'check' }, mute, 'Tắt tiếng'));
      if (canDetach(c)) {
        const detach = el('button', { className: 'wide', textContent: '🎵 Tách âm thanh' });
        detach.onclick = () => detachAudio(c);
        parts.push(el('div', { className: 'field' }, detach));
      }
    }
  }

  if (c.type !== 'text') {
    parts.push(slider(c, 'fadeIn', 'Hiện dần (đầu)', 0, 3, 0.1, seconds));
    parts.push(slider(c, 'fadeOut', 'Mờ dần (cuối)', 0, 3, 0.1, seconds));
  }
  parts.push(el('p', { className: 'muted', textContent: `Bắt đầu ${seconds(c.start)} · kết thúc ${seconds(end(c))}` }));
  panel.replaceChildren(...parts);
}

on('select', render);
on('transition', () => $('#transitionBox')?.scrollIntoView({ block: 'nearest' }));
