// Bảng chỉnh chữ: nội dung, kiểu có sẵn, font, màu, viền, nền, bóng, hiệu ứng.
import { state, api, commit, changed, toast, emit, end, isSub, selectMany } from './core.js';
import { previewRange } from './preview.js';
import { fxPicker } from './fxlist.js';
import { el, field, slider, check, color, group, percent } from './controls.js';
import { ENTRANCES, VOICE_FX, PRESETS, TEXT_LOOK, applyPreset, customFonts, loadFonts, splitWords, fontOptions, fontOf, ensureFont } from './text.js';

const STYLE_KEYS = [...Object.keys(TEXT_LOOK), 'size', 'scale', 'py', 'x', 'opacity'];

function fontField(c, rerender) {
  const select = el('select', {}, ...fontOptions());
  select.value = fontOf(c.font);
  select.onchange = async () => {
    c.font = select.value;
    await ensureFont(c.font);
    commit();
  };
  const file = el('input', { type: 'file', accept: '.ttf,.otf', hidden: true });
  file.onchange = async () => {
    const f = file.files[0];
    if (!f) return;
    try {
      const { name } = await api(`/api/fonts?name=${encodeURIComponent(f.name)}`, { method: 'POST', body: f });
      await loadFonts();
      if (!customFonts.includes(name)) throw new Error('Không đọc được file font này');
      c.font = name;
      commit();
      rerender();
    } catch (e) { toast(e.message, true); }
  };
  const add = el('button', { textContent: '+ Font', title: 'Tải font Việt hóa của bạn (.ttf, .otf)' });
  add.onclick = () => file.click();
  return field('Font chữ', el('div', { className: 'row' }, select, add, file));
}

export function textFields(c, rerender) {
  const area = el('textarea', { rows: 3, value: c.text });
  area.oninput = () => {
    // Đổi số từ thì mốc theo giọng không còn đúng, chuyển sang ước lượng.
    if (splitWords(area.value).length !== splitWords(c.text).length) delete c.words;
    c.text = area.value;
    changed();
  };
  area.onchange = commit;

  const speak = el('button', { className: 'primary wide', textContent: '🎙 Đọc chữ này thành giọng' });
  speak.onclick = () => emit('speakText', { clip: c, button: speak });

  const all = el('button', { className: 'wide', textContent: 'Áp dụng kiểu này cho mọi chữ cùng hàng' });
  all.onclick = () => {
    for (const x of state.project.clips.filter((y) => y.track === c.track && y !== c)) {
      for (const k of STYLE_KEYS) x[k] = c[k];
    }
    commit();
    toast('Đã áp dụng cho cả hàng');
  };

  const everySub = el('button', { className: 'wide', textContent: 'Chọn toàn bộ phụ đề để sửa chung' });
  everySub.onclick = () => selectMany(state.project.clips.filter((x) => isSub(x.track)).map((x) => x.id));

  return [
    field('Nội dung', area),
    speak,
    ...(isSub(c.track) ? [everySub] : []),
    all,
    ...styleFields(c, rerender, [c]),
  ];
}

// Phát thử đoạn đầu của dòng đang xem (hoặc dòng đầu tiên) để thấy hiệu ứng vừa chọn.
function replay(clips) {
  const shown = clips.find((c) => state.time >= c.start && state.time < end(c)) || [...clips].sort((a, b) => a.start - b.start)[0];
  previewRange(shown.start, shown.start + Math.min(shown.dur, 2.5));
}

// Chỉnh nhiều dòng một lượt: đọc theo dòng đầu, ghi vào tất cả.
export function groupStyleFields(texts, rerender) {
  const all = new Proxy(texts[0], {
    set(_, key, value) {
      for (const c of texts) c[key] = value;
      return true;
    },
  });
  return styleFields(all, rerender, texts);
}

function styleFields(c, rerender, clips) {
  const single = clips.length === 1;
  const toggle = (key, label) => check(c, key, label, rerender);
  const preset = el('select', {}, new Option('— chọn kiểu —', ''), ...Object.entries(PRESETS).map(([k, [label]]) => new Option(label, k)));
  preset.onchange = () => {
    if (!preset.value) return;
    applyPreset(c, preset.value);
    commit();
    rerender();
  };
  const effect = (key, label, options) => fxPicker({
    id: `edit-${key}`, key, label, options, value: c[key], look: () => c,
    onPick: (value) => { c[key] = value; commit(); rerender(); replay(clips); },
  });

  return [
    field('Kiểu có sẵn', preset),
    group('Hiệu ứng', true,
      effect('anim', 'Lúc xuất hiện', ENTRANCES),
      effect('voiceFx', 'Chạy theo giọng đọc', VOICE_FX),
      color(c, 'accent', 'Màu nhấn')),
    group('Font và cỡ', true,
      fontField(c, rerender),
      slider(c, 'size', 'Cỡ chữ', 20, 220, 1, (v) => v),
      ...(single ? [slider(c, 'scale', 'Thu phóng (hoặc kéo 4 góc)', 0.1, 4, 0.01, percent)] : []),
      toggle('bold', 'Đậm'), toggle('italic', 'Nghiêng'), toggle('upper', 'VIẾT HOA'),
      slider(c, 'spacing', 'Giãn chữ', -0.05, 0.4, 0.01, percent),
      slider(c, 'lineHeight', 'Giãn dòng', 0.9, 2, 0.02, (v) => v.toFixed(2)),
      slider(c, 'wrap', 'Bề rộng dòng', 0.3, 1, 0.01, percent)),
    group('Vị trí', false,
      // Nhóm thì vị trí chỉnh ở các thanh riêng để giữ khoảng cách giữa các dòng.
      ...(single ? [slider(c, 'x', 'Ngang', -0.6, 0.6, 0.01, percent), slider(c, 'py', 'Dọc', 0, 1, 0.01, percent)] : []),
      slider(c, 'opacity', 'Độ hiện', 0, 1, 0.05, percent)),
    group('Màu và viền', true,
      color(c, 'color', 'Màu chữ'),
      toggle('strokeOn', 'Viền chữ'),
      ...(c.strokeOn ? [color(c, 'stroke', 'Màu viền'), slider(c, 'strokeWidth', 'Độ dày viền', 0.02, 0.45, 0.01, percent)] : [])),
    group('Nền chữ', c.box,
      toggle('box', 'Có nền'),
      ...(c.box ? [color(c, 'boxColor', 'Màu nền'), slider(c, 'boxOpacity', 'Độ đậm nền', 0.05, 1, 0.05, percent), slider(c, 'boxRadius', 'Bo góc', 0, 0.65, 0.01, percent)] : [])),
    group('Bóng đổ', c.shadow,
      toggle('shadow', 'Có bóng'),
      ...(c.shadow ? [color(c, 'shadowColor', 'Màu bóng'), slider(c, 'shadowBlur', 'Độ nhòe', 0, 60, 1, (v) => v), slider(c, 'shadowDist', 'Khoảng cách', 0, 30, 1, (v) => v)] : [])),
  ];
}
