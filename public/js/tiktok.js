// Đăng bài lên TikTok và Facebook Reels, nhiều kênh. Mỗi kênh là một hồ sơ trình duyệt riêng (đăng nhập một lần).
// Máy chủ làm việc (server/tiktok.js). File này có: bộ chọn kênh dùng chung (bước 5 của Video AI) và hộp thoại "Đăng bài".
import { $, api, busy, toast, on } from './core.js';
import { h } from './autotheme.js';

const PLATFORMS = [['tiktok', 'TikTok', '🎵'], ['facebook', 'Facebook Reels', '📘']];
let data = { channels: [], job: null, running: false };
let picked = new Set(JSON.parse(localStorage.getItem('ttPicked') || '[]'));
const savePicked = () => localStorage.setItem('ttPicked', JSON.stringify([...picked]));
const ago = (t) => (t ? new Date(t).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' }) : '');
const MARK = { queued: '○', working: '◐', login: '🔑', done: '✓', error: '✕' };
const pickers = new Set(); // các bộ chọn đang hiện, cập nhật cùng lúc khi có tiến độ mới

async function load() {
  data = await api('/api/tiktok');
  picked = new Set([...picked].filter((id) => data.channels.some((c) => c.id === id)));
  savePicked();
}
async function refresh() {
  await load();
  renderPickers();
}
const fail = (x) => toast(x.message, true);

// Các kênh đang được chọn để đăng (dùng khi xuất video xong tự đăng).
export const pickedChannels = () => [...picked].filter((id) => data.channels.some((c) => c.id === id));
export const pickedCount = () => pickedChannels().length;
export const channelsReady = () => load().catch(() => {});

function status(c) {
  if (c.loggedIn === true) return h('small', { className: 'ttOk', textContent: `✓ Đã đăng nhập${c.lastPost ? ` · đăng gần nhất ${ago(c.lastPost)}` : ''}` });
  if (c.loggedIn === false) return h('small', { className: 'ttWarn', textContent: '⚠ Chưa đăng nhập: bấm "Đăng nhập" trước' });
  return h('small', { className: 'muted', textContent: 'Chưa kiểm tra đăng nhập' });
}

function channelRow(c) {
  const locked = data.running;
  const box = h('input', { type: 'checkbox', checked: picked.has(c.id), disabled: locked, onchange: () => { if (box.checked) picked.add(c.id); else picked.delete(c.id); savePicked(); renderPickers(); } });
  const login = (e) => busy(e.target, 'Đang mở…', async () => {
    const r = await api(`/api/tiktok/channels/${c.id}/login`, { method: 'POST' });
    toast(r.loggedIn ? `Kênh "${c.name}" đã đăng nhập sẵn` : 'Hãy đăng nhập trong cửa sổ vừa mở, xong bấm "Kiểm tra"');
    await refresh();
  }).catch(fail);
  const check = (e) => busy(e.target, 'Đang kiểm tra…', async () => {
    const r = await api(`/api/tiktok/channels/${c.id}/check`, { method: 'POST' });
    toast(r.open === false ? 'Cửa sổ của kênh đang đóng, bấm "Đăng nhập" để mở' : r.loggedIn ? 'Đã đăng nhập' : 'Chưa đăng nhập xong', !r.loggedIn);
    await refresh();
  }).catch(fail);
  return h('div', { className: 'ttChannel' },
    h('label', { className: 'check grow' }, box, h('span', {}, h('b', { textContent: c.name }), h('br'), status(c))),
    ...(c.platform === 'facebook' ? [] : [h('label', { className: 'check', title: 'Máy tính chỉ đưa video và mô tả vào Bản nháp của TikTok, không đăng. Bạn mở TikTok trên điện thoại, vào Hồ sơ → Bản nháp rồi bấm Đăng ở đó' }, h('input', { type: 'checkbox', checked: !!c.draft, disabled: locked, onchange: async (e) => { await api(`/api/tiktok/channels/${c.id}/draft`, { method: 'PUT', json: { draft: e.target.checked } }).catch(fail); await refresh(); } }), h('span', { textContent: 'Chỉ lưu nháp' }))]),
    h('button', { textContent: c.loggedIn ? 'Mở lại' : '🔑 Đăng nhập', disabled: locked, title: 'Mở trình duyệt riêng của kênh này để đăng nhập', onclick: login }),
    h('button', { textContent: 'Kiểm tra', disabled: locked, title: 'Kiểm tra đã đăng nhập xong chưa (cửa sổ phải còn mở)', onclick: check }),
    h('button', { className: 'ghost', textContent: '✎', title: 'Đổi tên kênh', disabled: locked, onclick: async () => { const n = prompt('Tên mới của kênh:', c.name); if (!n) return; await api(`/api/tiktok/channels/${c.id}`, { method: 'PUT', json: { name: n } }).catch(fail); await refresh(); } }),
    h('button', { className: 'ghost danger', textContent: '✕', title: 'Xóa kênh (và phiên đăng nhập của nó)', disabled: locked, onclick: async () => { if (!confirm(`Xóa kênh "${c.name}"? Phiên đăng nhập của kênh này cũng bị xóa.`)) return; await api(`/api/tiktok/channels/${c.id}`, { method: 'DELETE' }).catch(fail); await refresh(); } }));
}

function group([key, name, icon]) {
  const mine = data.channels.filter((c) => c.platform === key);
  const input = h('input', { placeholder: `Tên kênh ${name} mới (VD: Kênh Phật pháp)`, disabled: data.running });
  const add = h('button', {
    textContent: '＋ Thêm kênh', disabled: data.running,
    onclick: (e) => busy(e.target, 'Đang thêm…', async () => { const c = await api('/api/tiktok/channels', { method: 'POST', json: { name: input.value, platform: key } }); picked.add(c.id); savePicked(); await refresh(); toast(`Đã thêm kênh. Bấm "Đăng nhập" ở kênh đó để đăng nhập ${name}.`); }).catch(fail),
  });
  input.onkeydown = (e) => { if (e.key === 'Enter') add.click(); };
  return h('div', { className: 'ttGroup' }, h('b', { textContent: `${icon} ${name}` }),
    ...(mine.length ? mine.map(channelRow) : [h('p', { className: 'muted', textContent: `Chưa có kênh ${name} nào.` })]),
    h('div', { className: 'row' }, input, add));
}

function progress(forName) {
  const j = data.job;
  // Kết quả đăng chỉ hiện ở video đã được đăng, không hiện lẫn sang video khác.
  if (!j || (forName !== undefined && j.name !== forName)) return null;
  return h('div', { className: 'box ttProgress' }, h('b', { textContent: j.finished ? 'Kết quả đăng' : 'Đang đăng…' }),
    ...j.items.map((i) => h('div', { className: `ttItem ${i.state}` }, h('b', { textContent: `${MARK[i.state]} ${i.channel}` }), h('span', { textContent: ` ${i.message}` })),
    ), !j.finished && h('button', { className: 'danger', textContent: '■ Hủy', onclick: () => api('/api/tiktok/post', { method: 'DELETE' }) }));
}

function renderPickers() {
  for (const box of pickers) {
    if (box.isConnected) box.dataset.seen = '1';
    else if (box.dataset.seen) { pickers.delete(box); continue; } // đã hiện rồi bị gỡ khỏi trang
    box.replaceChildren(...[...PLATFORMS.map((p) => group(p)), progress(typeof box.videoName === 'function' ? box.videoName() : undefined)].filter(Boolean));
  }
}

// Bộ chọn kênh: danh sách kênh theo nền tảng, chọn một hoặc nhiều, thêm kênh, đăng nhập, xem tiến độ.
// videoName: hàm trả về tên file video mà bộ chọn này đang phục vụ, để chỉ hiện kết quả đăng của đúng video đó.
export function channelPicker(videoName) {
  const box = h('div', { className: 'ttPicker' });
  box.videoName = videoName;
  pickers.add(box);
  renderPickers();
  load().then(renderPickers).catch(() => {});
  return box;
}

// Đăng ngay một video đã xuất lên các kênh đang chọn.
export async function postNow(name, caption, title = '') {
  const ids = pickedChannels();
  if (!ids.length) throw new Error('Hãy tick ít nhất một kênh để đăng');
  const names = data.channels.filter((c) => ids.includes(c.id)).map((c) => c.name).join(', ');
  if (!confirm(`Đăng "${name}" lên: ${names}?\nTool sẽ tự mở trình duyệt và bấm Đăng.`)) return;
  data.job = await api('/api/tiktok/post', { method: 'POST', json: { name, caption, title, channels: ids } });
  data.running = true;
  renderPickers();
  renderDialog();
}

/* ---------- Hộp thoại "Đăng bài" ---------- */
const dlg = $('#ttDialog');
const form = { name: '', caption: '' };
let videos = [];

function renderDialog() {
  if (!dlg.open) return;
  const sel = h('select', { disabled: data.running, onchange: () => { form.name = sel.value; } },
    ...(videos.length ? videos : [{ name: '', size: 0 }]).map((v) => new Option(v.name ? `${v.name} (${(v.size / 1e6).toFixed(1)} MB)` : 'Chưa có video nào trong thư mục xuất', v.name)));
  if (!videos.some((v) => v.name === form.name)) form.name = videos[0]?.name || '';
  sel.value = form.name;
  const cap = h('textarea', { rows: 4, maxLength: 2200, value: form.caption, disabled: data.running, placeholder: 'Mô tả và hashtag của bài đăng (VD: Tiêu đề hay #hashtag1 #hashtag2)', oninput: () => { form.caption = cap.value; } });
  const go = h('button', {
    className: 'primary', disabled: data.running, textContent: '📤 Đăng lên các kênh đã chọn',
    onclick: (e) => { if (!form.name) return toast('Chọn video cần đăng', true); busy(e.target, 'Đang bắt đầu…', () => postNow(form.name, form.caption)).catch(fail); },
  });
  const picker = channelPicker(() => form.name);
  dlg.replaceChildren(
    h('h2', { textContent: '📤 Đăng bài' }),
    h('label', { textContent: 'Video (trong thư mục xuất)' }), sel,
    h('label', { textContent: 'Mô tả bài đăng' }), cap,
    h('div', { className: 'box' }, h('b', { textContent: 'Chọn kênh đăng (một hoặc nhiều, TikTok và Reels đều được)' }), picker),
    h('div', { className: 'end' }, h('button', { textContent: 'Đóng', onclick: () => dlg.close() }), go));
}

export async function openTikTok({ name, caption } = {}) {
  if (name) form.name = name;
  if (caption !== undefined) form.caption = caption;
  try { [data, videos] = await Promise.all([api('/api/tiktok'), api('/api/tiktok/videos')]); } catch (e) { return fail(e); }
  if (!dlg.open) dlg.showModal();
  renderDialog();
}

$('#openTikTok').onclick = () => openTikTok();

on('tiktok', (e) => {
  data.job = e.job;
  data.running = !e.job.finished;
  const login = e.job.items.find((i) => i.state === 'login');
  if (login && !dlg.open) toast(login.message, true);
  else if (e.job.finished && !dlg.open) toast(e.job.items.map((i) => `${i.channel}: ${i.message}`).join(' · '), e.job.items.some((i) => i.state === 'error'));
  if (e.job.finished) load().then(() => { renderPickers(); renderDialog(); }).catch(() => {}); else renderPickers();
});
