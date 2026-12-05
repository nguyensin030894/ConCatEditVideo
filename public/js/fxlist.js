// Danh sách xổ xuống chọn hiệu ứng chữ: mỗi dòng tự diễn đúng kiểu của nó. Dùng ở cả khung trái và phải.
import { textClip } from './core.js';
import { TEXT_LOOK, drawText } from './text.js';
import { el, field } from './controls.js';

const MINI = { W: 520, H: 88, size: 500 };

function drawMini(node, now) {
  const { key, value, look } = node.fx;
  const style = look();
  const base = Object.fromEntries(Object.keys(TEXT_LOOK).map((k) => [k, style[k] ?? TEXT_LOOK[k]]));
  const k = MINI.size / (style.size || 60); // bóng đổ giữ đúng tỉ lệ với cỡ chữ
  const clip = Object.assign(textClip('sub', 'Xin chào các bạn', 0, 2.4), base, {
    size: MINI.size, x: 0, py: 0.5, wrap: 0.98, anim: 'none', voiceFx: 'none', shadowBlur: base.shadowBlur * k, shadowDist: base.shadowDist * k, [key]: value,
  });
  const g = node.getContext('2d');
  g.clearRect(0, 0, MINI.W, MINI.H);
  // Hiệu ứng xuất hiện chỉ dài vài phần mười giây nên lặp nhanh hơn.
  drawText(g, clip, MINI.W, MINI.H, Math.min(2.39, now % (key === 'anim' ? 1.6 : 3)));
}

const open = new Set(); // nhớ danh sách đang mở khi bảng được vẽ lại

// look() trả về kiểu chữ hiện tại để các dòng xem trước dùng đúng font, màu, viền.
export function fxPicker({ id, key, label, options, value, look, onPick }) {
  const rows = el('div', { className: 'fxList', hidden: !open.has(id) });
  rows.dataset.picker = id;
  const row = (choice, extra = '') => {
    const canvas = el('canvas', { className: 'fxCanvas', width: MINI.W, height: MINI.H });
    canvas.fx = { key, value: choice, look };
    const button = el('button', { type: 'button', className: 'fxRow' }, canvas, el('span', { textContent: `${options[choice]}${extra}` }));
    button.dataset.value = choice;
    return button;
  };
  const current = row(value, ' ▾');
  current.classList.add('current');
  current.onclick = () => {
    const show = rows.hidden;
    close();
    if (!show) return;
    open.add(id);
    rows.hidden = false;
    rows.scrollIntoView({ block: 'nearest' });
  };
  for (const choice of Object.keys(options)) {
    const button = row(choice);
    if (choice === value) button.classList.add('chosen');
    button.onclick = () => { open.delete(id); onPick(choice); };
    rows.append(button);
  }
  return el('div', { className: 'field fxField' }, el('span', { textContent: label }), current, rows);
}

function close() {
  open.clear();
  for (const rows of document.querySelectorAll('.fxList')) rows.hidden = true;
}
addEventListener('pointerdown', (e) => { if (open.size && !e.target.closest?.('.fxField')) close(); }, true);

setInterval(() => {
  if (document.hidden) return;
  const now = performance.now() / 1000;
  for (const node of document.querySelectorAll('.fxCanvas')) if (node.offsetParent) drawMini(node, now);
}, 40);
