// Xem trước theo từng kênh: phủ mô phỏng giao diện lên khung hình và đưa chữ vào vùng không bị che.
// Lớp phủ chỉ để xem, không nằm trong video xuất ra.
import { $, SIZES, state, on, toast, commit, changed, selectedClips } from './core.js';
import { layoutText } from './text.js';
import { CHANNELS } from './channels.js';
import { mockSvg, LOGOS } from './mockups.js';

const buttons = Object.entries(CHANNELS).map(([id, c]) => Object.assign(document.createElement('button'), { className: 'logoButton', innerHTML: LOGOS[id], title: `Xem khung ${c.label} (bấm lần nữa để tắt)`, onclick: () => choose(id) }));
buttons.forEach((b, i) => { b.dataset.channel = Object.keys(CHANNELS)[i]; });
$('#channelIcons').append(...buttons);

const overlay = Object.assign(document.createElement('div'), { id: 'safeOverlay', hidden: true });
$('#stage').append(overlay);
const canvas = $('#preview');

const current = () => {
  const channel = CHANNELS[state.project?.platform];
  return channel && channel.ratio === state.project.ratio ? channel : null;
};

// Giao diện mô phỏng của kênh; khung nét đứt vùng an toàn chỉ hiện khi rê chuột vào nút đưa chữ vào.
function mock(id, channel) {
  const [W, H] = SIZES[channel.ratio];
  const { top, bottom, left, right } = channel.safe;
  const zone = `left:${(left / W) * 100}%;right:${(right / W) * 100}%;top:${(top / H) * 100}%;bottom:${(bottom / H) * 100}%`;
  return `${mockSvg(id, [W, H])}<div class="zone" style="${zone}"></div>`;
}

function place() {
  Object.assign(overlay.style, { left: `${canvas.offsetLeft}px`, top: `${canvas.offsetTop}px`, width: `${canvas.offsetWidth}px`, height: `${canvas.offsetHeight}px` });
}

let shown = '';
function show() {
  if (!state.project) return;
  const channel = current();
  for (const b of buttons) b.classList.toggle('active', !!channel && b.dataset.channel === state.project.platform);
  $('#safeFit').disabled = !channel;
  overlay.hidden = !channel;
  if (!channel) return;
  if (shown !== state.project.platform) {
    shown = state.project.platform;
    overlay.innerHTML = mock(shown, channel);
  }
  place();
}

function choose(id) {
  const on = current() && state.project.platform === id;
  state.project.platform = on ? '' : id;
  changed();
  const channel = CHANNELS[state.project.platform];
  if (channel && channel.ratio !== state.project.ratio) {
    $('#ratio').value = channel.ratio;
    $('#ratio').dispatchEvent(new Event('change'));
    toast(`Đã chuyển khung hình sang ${channel.ratio} cho ${channel.label}`);
  }
  show();
}
$('#safeFit').onmouseenter = () => overlay.classList.add('zoned');
$('#safeFit').onmouseleave = () => overlay.classList.remove('zoned');

// Thu hẹp và dời chữ cho nằm trọn trong vùng an toàn; chữ đã nằm trong thì giữ nguyên.
export function fitTexts(clips, channel) {
  const [W, H] = SIZES[channel.ratio];
  const { top, bottom, left, right } = channel.safe;
  const room = { w: W - left - right, h: H - top - bottom };
  const g = document.createElement('canvas').getContext('2d');
  const before = JSON.stringify(clips);
  const groups = new Map();
  for (const c of clips) {
    // Xuống dòng sớm hơn trước, chỉ thu nhỏ chữ khi một từ vẫn còn rộng quá.
    c.wrap = Math.min(c.wrap, Math.round((room.w / W / Math.max(1, c.scale)) * 1000) / 1000);
    for (let i = 0; i < 6; i++) {
      const box = layoutText(g, c, W, H);
      if (box.width <= room.w + 0.5 && box.height <= room.h) break;
      const k = Math.min(room.w / box.width, room.h / box.height);
      if (i < 3 && box.height <= room.h) c.wrap = Math.round(c.wrap * k * 970) / 1000;
      else c.scale = Math.round(c.scale * k * 990) / 1000;
    }
    // Phụ đề cùng hàng, cùng chỗ được dời như nhau để không nhảy lên xuống.
    const key = `${c.track}:${c.x}:${c.py}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(c);
  }
  for (const group of groups.values()) {
    const boxes = group.map((c) => layoutText(g, c, W, H));
    const width = Math.max(...boxes.map((b) => b.width));
    const height = Math.max(...boxes.map((b) => b.height));
    const cx = boxes[0].cx;
    const cy = boxes[0].cy;
    const toX = Math.max(left + width / 2, Math.min(W - right - width / 2, cx));
    const toY = Math.max(top + height / 2, Math.min(H - bottom - height / 2, cy));
    for (const c of group) {
      if (Math.abs(toX - cx) > 0.5) c.x = Math.round(((toX - W / 2) / W) * 10000) / 10000;
      if (Math.abs(toY - cy) > 0.5) c.py = Math.round((toY / H) * 10000) / 10000;
    }
  }
  const after = JSON.parse(before);
  return clips.filter((c, i) => JSON.stringify(c) !== JSON.stringify(after[i])).length;
}

$('#safeFit').onclick = () => {
  const channel = current();
  if (!channel) return;
  const chosen = selectedClips().filter((c) => c.type === 'text');
  const texts = chosen.length ? chosen : state.project.clips.filter((c) => c.type === 'text');
  if (!texts.length) return toast('Chưa có chữ hay phụ đề trên timeline', true);
  const moved = fitTexts(texts, channel);
  if (!moved) return toast(`Chữ đã nằm trong vùng an toàn của ${channel.label}`);
  commit();
  toast(`Đã chỉnh ${moved} dòng chữ vào vùng an toàn của ${channel.label}. Ctrl+Z để hoàn tác.`);
};

new ResizeObserver(() => { if (!overlay.hidden) place(); }).observe(canvas);
new ResizeObserver(() => { if (!overlay.hidden) place(); }).observe($('#stage'));
for (const event of ['project', 'change']) on(event, () => requestAnimationFrame(show));
