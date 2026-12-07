// Kiểu phụ đề tự chỉnh ở tab Giọng nói, có khung xem trước. Dùng cho phụ đề theo giọng đọc và phụ đề lấy từ video.
import { $, SIZES, state, on, emit, api, commit, toast, textClip, mediaUrl, end, isSub } from './core.js';
import { ENTRANCES, VOICE_FX, PRESETS, TEXT_LOOK, drawText, layoutText, customFonts, loadFonts, fontOptions, fontOf, ensureFont } from './text.js';
import { el, field } from './controls.js';
import { fxPicker } from './fxlist.js';
import { requestDraw, setPreviewOverride } from './preview.js';

const DEFAULT = { ...TEXT_LOOK, size: 60, x: 0, py: 0.78, perLine: 8 };
let style = { ...DEFAULT };
try { Object.assign(style, JSON.parse(localStorage.getItem('subStyle') || '{}')); } catch { /* dùng mặc định */ }

export const subStyle = () => {
  const { perLine, ...look } = style;
  return { look, perLine };
};
// Các kiểu có sẵn vẫn dùng cho tab Chữ.
export const presetStyle = (key) => ({
  look: { ...TEXT_LOOK, ...PRESETS[key]?.[1], size: 60, py: 0.78 },
  perLine: key === 'single' || key === 'popword' ? 5 : 8,
});
export const captionClip = (text, start, dur, look) => Object.assign(textClip('sub', text, start, dur), look, { track: 'sub' });

const box = $('#subStyle');
const canvas = el('canvas', { id: 'subCanvas' });
const controls = el('div');
const hint = el('p', { className: 'muted', textContent: 'Kéo chữ trên khung để dời chỗ. Kéo 4 chấm ở góc hoặc lăn chuột để phóng to, thu nhỏ.' });
box.append(canvas, hint, controls);

// Chế độ soạn riêng cho một dự án (trang Video AI): kiểu chữ chỉnh trên bản sao, không đụng vào kiểu chung ở tab Giọng nói.
let alone = null; // { image, ratio, text }

function set(key, value, rebuild) {
  style[key] = value;
  if (!alone) localStorage.setItem('subStyle', JSON.stringify(style));
  if (rebuild) build();
}

function range(key, label, min, max, step, format) {
  const out = el('b', { textContent: format(style[key]) });
  const input = el('input', { type: 'range', min, max, step });
  input.value = style[key];
  input.oninput = () => { set(key, Number(input.value)); out.textContent = format(style[key]); };
  return field(label, input, out);
}
function picker(key, title) {
  const input = el('input', { type: 'color', value: style[key], title });
  input.oninput = () => set(key, input.value);
  return input;
}
function tick(key, label, rebuild) {
  const input = el('input', { type: 'checkbox', checked: !!style[key] });
  input.onchange = () => set(key, input.checked, rebuild);
  return el('label', { className: 'check' }, input, label);
}
const list = (key, label, options) => fxPicker({
  id: `setup-${key}`, key, label, options, value: style[key], look: () => subStyle().look, onPick: (value) => set(key, value, true),
});
// Ô bật / tắt kèm ô chọn màu trên cùng một dòng.
const toggled = (key, label, colorKey) => el('div', { className: 'styleRow' }, tick(key, label, true), ...(style[key] ? [picker(colorKey, `Màu: ${label}`)] : []));
const percent = (v) => `${Math.round(v * 100)}%`;

function fontField() {
  const select = el('select', { className: 'grow' }, ...fontOptions());
  select.value = fontOf(style.font);
  select.onchange = async () => { set('font', select.value); await ensureFont(select.value); };
  const file = el('input', { type: 'file', accept: '.ttf,.otf', hidden: true });
  file.onchange = async () => {
    const f = file.files[0];
    if (!f) return;
    try {
      const { name } = await api(`/api/fonts?name=${encodeURIComponent(f.name)}`, { method: 'POST', body: f });
      await loadFonts();
      if (!customFonts.includes(name)) throw new Error('Không đọc được file font này');
      set('font', name, true);
    } catch (e) { toast(e.message, true); }
  };
  const add = el('button', { type: 'button', textContent: '+ Font', title: 'Tải font Việt hóa của bạn (.ttf, .otf)' });
  add.onclick = () => file.click();
  return field('Font chữ', el('div', { className: 'row' }, select, add, file));
}

/* ---------- Đưa thêm phụ đề vào timeline, kể cả khi đã có hay chưa có gì ---------- */
// Tạo một lần để chữ đang gõ không mất khi bảng kiểu được vẽ lại.
const addText = el('textarea', { id: 'subText', rows: 3, placeholder: 'Để trống thì lấy "Nội dung cần đọc" ở trên' });
const addStart = el('select', { id: 'subStart' }, new Option('Đầu video', '0'), new Option('Vị trí con trỏ', 'playhead'));
const addButton = el('button', { type: 'button', id: 'subAdd', className: 'primary wide', textContent: '＋ Thêm phụ đề kiểu này vào timeline' });
addButton.onclick = () => emit('addSubtitle', { text: addText.value.trim() || $('#voiceText').value.trim(), at: addStart.value });
const addBox = el('div', { className: 'step' }, field('Nội dung phụ đề muốn thêm', addText), field('Bắt đầu từ', addStart), addButton,
  el('p', { className: 'muted', textContent: 'Timeline đã có phụ đề thì phần mới nằm ở một hàng phụ đề khác.' }));
on('project', () => { addText.value = ''; });

function build() {
  const apply = el('button', { type: 'button', className: 'wide', textContent: 'Áp dụng cho phụ đề đang có trên timeline' });
  apply.onclick = () => {
    const subs = state.project.clips.filter((c) => isSub(c.track));
    if (!subs.length) return toast('Timeline chưa có phụ đề. Bấm "Thêm phụ đề kiểu này vào timeline" ở trên.', true);
    for (const c of subs) Object.assign(c, subStyle().look);
    commit();
    toast(`Đã đổi kiểu ${subs.length} phụ đề (Ctrl+Z để hoàn tác)`);
  };
  const reset = el('button', { type: 'button', className: 'wide ghost', textContent: 'Về kiểu mặc định' });
  reset.onclick = () => { style = { ...DEFAULT }; if (!alone) localStorage.removeItem('subStyle'); build(); };
  controls.replaceChildren(
    fontField(),
    range('size', 'Cỡ chữ', 20, 220, 1, (v) => v),
    el('div', { className: 'styleRow' }, el('span', { textContent: 'Màu chữ' }), picker('color', 'Màu chữ')),
    el('div', { className: 'row' }, tick('bold', 'Đậm'), tick('italic', 'Nghiêng'), tick('upper', 'VIẾT HOA')),
    toggled('strokeOn', 'Viền chữ', 'stroke'),
    ...(style.strokeOn ? [range('strokeWidth', 'Độ dày viền', 0.02, 0.45, 0.01, percent)] : []),
    toggled('box', 'Nền chữ', 'boxColor'),
    ...(style.box ? [range('boxOpacity', 'Độ đậm nền', 0.05, 1, 0.05, percent), range('boxRadius', 'Bo góc nền', 0, 0.65, 0.01, percent)] : []),
    toggled('shadow', 'Bóng đổ', 'shadowColor'),
    ...(style.shadow ? [range('shadowBlur', 'Độ nhòe bóng', 0, 60, 1, (v) => v), range('shadowDist', 'Khoảng cách bóng', 0, 30, 1, (v) => v)] : []),
    list('voiceFx', 'Kiểu chạy theo giọng', VOICE_FX),
    el('div', { className: 'styleRow' }, el('span', { textContent: 'Màu chữ đang đọc' }), picker('accent', 'Màu chữ đang đọc')),
    list('anim', 'Hiệu ứng lúc xuất hiện', ENTRANCES),
    range('x', 'Vị trí ngang', -0.5, 0.5, 0.01, percent),
    range('py', 'Vị trí dọc', 0.02, 0.98, 0.01, percent),
    range('perLine', 'Số chữ mỗi dòng phụ đề', 1, 14, 1, (v) => v),
    ...(alone ? [] : [addBox, apply]),
    reset,
  );
}

/* ---------- Khung xem trước ---------- */
// Khi đang nghe bản giọng nháp thì hàm này trả về phụ đề thật của nó.
let source = () => null;
export const setPreviewSource = (fn) => { source = fn; };

const images = new Map();
function backdrop(g, W, H) {
  const media = alone ? null : state.project.media.find((m) => (m.type === 'video' && m.thumb) || m.type === 'image');
  const url = alone?.image || (media && mediaUrl(media.type === 'image' ? media.file : media.thumb));
  if (url) {
    if (!images.has(url)) images.set(url, Object.assign(new Image(), { src: url }));
    const image = images.get(url);
    if (image.complete && image.naturalWidth) {
      const k = Math.max(W / image.naturalWidth, H / image.naturalHeight);
      g.drawImage(image, (W - image.naturalWidth * k) / 2, (H - image.naturalHeight * k) / 2, image.naturalWidth * k, image.naturalHeight * k);
      return;
    }
  }
  const fill = g.createLinearGradient(0, 0, W, H);
  fill.addColorStop(0, '#3b4a63');
  fill.addColorStop(1, '#8a6d5a');
  g.fillStyle = fill;
  g.fillRect(0, 0, W, H);
}

function sample(now) {
  const line = alone ? alone.text : String(state.project.voiceText || '').split('\n').find((l) => l.trim()) || 'Đây là phụ đề xem trước của bạn';
  const text = line.trim().split(/\s+/).slice(0, style.perLine).join(' ');
  const dur = 2.6;
  return { clips: [captionClip(text, 0, dur, subStyle().look)], time: Math.min(dur - 0.01, now % 3.2) };
}

// Vẽ một khung xem trước lên g với kích thước W x H (đơn vị "nhỏ" = 1/3 khung xuất).
function paint(g, W, H) {
  g.clearRect(0, 0, W, H);
  backdrop(g, W, H);
  const { clips, time } = (!alone && source()) || sample(performance.now() / 1000);
  let shown = null;
  for (const c of clips) {
    if (time < c.start || time >= end(c)) continue;
    drawText(g, c, W, H, time);
    shown = c;
  }
  if (shown) frame = measure(g, shown, W, H);
  if (frame) drawHandles(g, frame);
}

function draw() {
  if (!state.project || document.hidden || !canvas.offsetParent) return;
  const [W, H] = SIZES[alone?.ratio || state.project.ratio].map((n) => n / 3);
  if (canvas.width !== W || canvas.height !== H) Object.assign(canvas, { width: W, height: H });
  paint(canvas.getContext('2d'), W, H);
}

/* ---------- Kéo và phóng chữ ngay trên khung xem trước ---------- */
let frame = null; // khung bao của dòng chữ đang hiện
function measure(g, clip, W, H) {
  g.save();
  const L = layoutText(g, clip, W, H);
  g.restore();
  // Chữ tràn ra ngoài thì khung vẫn nằm trong hình để 4 chấm luôn nắm được.
  const inside = (v, size) => clampTo(v, 7, size - 7);
  return { left: inside(L.cx - L.width / 2, W), right: inside(L.cx + L.width / 2, W), top: inside(L.cy - L.height / 2, H), bottom: inside(L.cy + L.height / 2, H) };
}
const corners = (f) => [[f.left, f.top], [f.right, f.top], [f.left, f.bottom], [f.right, f.bottom]];
function drawHandles(g, f) {
  g.save();
  g.strokeStyle = '#22d3c5';
  g.lineWidth = 1.5;
  g.setLineDash([6, 4]);
  g.strokeRect(f.left, f.top, f.right - f.left, f.bottom - f.top);
  g.setLineDash([]);
  g.fillStyle = '#fff';
  for (const [x, y] of corners(f)) {
    g.beginPath();
    g.arc(x, y, 6, 0, Math.PI * 2);
    g.fill();
    g.stroke();
  }
  g.restore();
}
const onCorner = ([x, y]) => frame && corners(frame).some(([a, b]) => Math.hypot(x - a, y - b) < 18);
const clampTo = (v, a, b) => Math.min(b, Math.max(a, v));
const resize = (size) => set('size', Math.round(clampTo(size, 20, 220)));

// Gắn thao tác kéo, phóng chữ vào một canvas. dims() là kích thước "nhỏ" W x H của khung đang vẽ trên canvas đó.
function attach(el, dims) {
  let drag = null;
  const point = (e) => {
    const r = el.getBoundingClientRect();
    const [W, H] = dims();
    return [((e.clientX - r.left) / r.width) * W, ((e.clientY - r.top) / r.height) * H];
  };
  const down = (e) => {
    e.preventDefault();
    const [W, H] = dims();
    const [x, y] = point(e);
    const center = [(0.5 + style.x) * W, style.py * H];
    drag = { x, y, scaling: onCorner([x, y]), center, distance: Math.max(8, Math.hypot(x - center[0], y - center[1])), start: { ...style } };
    el.setPointerCapture(e.pointerId);
  };
  const move = (e) => {
    const [W, H] = dims();
    const [x, y] = point(e);
    if (!drag) {
      el.style.cursor = onCorner([x, y]) ? 'nwse-resize' : 'move';
      return;
    }
    if (drag.scaling) return resize((drag.start.size * Math.hypot(x - drag.center[0], y - drag.center[1])) / drag.distance);
    const left = clampTo(drag.start.x + (x - drag.x) / W, -0.5, 0.5);
    set('x', Math.abs(left) < 0.02 ? 0 : Math.round(left * 100) / 100); // gần giữa thì hút vào giữa
    set('py', Math.round(clampTo(drag.start.py + (y - drag.y) / H, 0.02, 0.98) * 100) / 100);
  };
  const up = () => {
    if (!drag) return;
    drag = null;
    build(); // cho các thanh kéo bên dưới khớp vị trí mới
  };
  let wheelTimer = null;
  const wheel = (e) => {
    e.preventDefault();
    resize(style.size - Math.sign(e.deltaY) * 3);
    clearTimeout(wheelTimer);
    wheelTimer = setTimeout(build, 200);
  };
  el.addEventListener('pointerdown', down);
  el.addEventListener('pointermove', move);
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  el.addEventListener('wheel', wheel, { passive: false });
  return () => {
    el.removeEventListener('pointerdown', down);
    el.removeEventListener('pointermove', move);
    el.removeEventListener('pointerup', up);
    el.removeEventListener('pointercancel', up);
    el.removeEventListener('wheel', wheel);
    el.style.cursor = '';
  };
}
attach(canvas, () => [canvas.width, canvas.height]);

on('project', () => { frame = null; build(); });
setInterval(draw, 40);

/* ---------- Soạn kiểu chữ riêng cho dự án: khung chỉnh bên phải, xem trước ngay trên khung xem trước chính kèm ảnh mẫu ---------- */
// look/perLine: kiểu hiện có của dự án (hoặc kiểu chung nếu chưa đặt). Trả về { look, perLine } khi bấm Lưu, null khi đóng.
export function editProjectStyle({ look, perLine, image, text }) {
  if (alone) return Promise.resolve(null);
  return new Promise((resolve) => {
    const saved = { style };
    style = { ...DEFAULT, ...look, perLine: perLine || DEFAULT.perLine };
    alone = { image, text: text || 'Đây là phụ đề xem trước của bạn' };
    const main = $('#preview');
    const logical = () => SIZES[state.project.ratio].map((n) => n / 3);
    const detach = attach(main, logical);
    const timer = setInterval(requestDraw, 40);
    // Khung xem trước chính vẽ ảnh mẫu và chữ thay cho timeline; tọa độ nhỏ (1/3) nhân 3 lên khung xuất.
    setPreviewOverride((g, W, H) => {
      g.save();
      g.scale(3, 3);
      paint(g, W / 3, H / 3);
      g.restore();
    });

    const inspector = $('#inspector').getBoundingClientRect();
    const panel = el('div', { id: 'subEdit' });
    Object.assign(panel.style, { left: `${inspector.left}px`, top: `${inspector.top}px`, width: `${inspector.width}px`, height: `${inspector.height}px` });

    const finish = (value) => {
      clearInterval(timer);
      detach();
      setPreviewOverride(null);
      panel.remove();
      box.replaceChildren(canvas, hint, controls);
      style = saved.style;
      frame = null;
      alone = null;
      build();
      requestDraw();
      resolve(value);
    };
    const save = el('button', { type: 'button', className: 'primary', textContent: 'Lưu cho dự án' });
    save.onclick = async () => {
      await ensureFont(style.font).catch(() => {});
      const { perLine: per, ...rest } = style;
      finish({ look: rest, perLine: per });
    };
    const cancel = el('button', { type: 'button', textContent: 'Đóng' });
    cancel.onclick = () => finish(null);
    panel.append(
      el('h3', { textContent: 'Thiết lập phụ đề chữ' }),
      el('p', { className: 'muted', textContent: 'Xem trước ngay trên khung xem trước, kèm ảnh mẫu. Kéo chữ để dời chỗ, kéo 4 chấm hoặc lăn chuột để đổi cỡ. Lưu xong, mọi video trong dự án dùng kiểu chữ này.' }),
      controls,
      el('div', { className: 'row subEditEnd' }, cancel, el('span', { className: 'grow' }), save));
    document.body.append(panel);
    build();
    requestDraw();
  });
}
