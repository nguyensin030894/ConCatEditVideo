// Ô chọn "AI viết": trạng thái kết nối và nút Kết nối nằm ngay trong ô và trong danh sách xổ xuống.
// Giá trị đang chọn vẫn giữ ở <select id="provider"> ẩn.
import { $ } from './core.js';

const select = $('#provider');
const box = $('#aiPicker');
const list = $('#aiList');
const results = {};
let connect = () => {};
let turn = 0;

const labelOf = (id) => [...select.options].find((o) => o.value === id).text;

function row(id, onPick) {
  const result = results[id];
  const el = document.createElement('div');
  el.className = 'aiRow';
  const pick = Object.assign(document.createElement('button'), { type: 'button', className: 'aiPick', title: result?.detail || '' });
  const name = Object.assign(document.createElement('span'), { className: 'grow', textContent: labelOf(id) });
  const state = Object.assign(document.createElement('span'), {
    className: `status${result ? (result.connected ? ' on' : ' off') : ''}`,
    textContent: !result ? '○ Đang kiểm tra…' : result.connected ? '● Đã kết nối' : '● Chưa kết nối',
  });
  pick.append(name, state);
  pick.onclick = onPick;
  el.append(pick);
  if (result && !result.connected) {
    const button = Object.assign(document.createElement('button'), { type: 'button', className: 'aiConnect', textContent: 'Kết nối', title: result.detail });
    button.onclick = () => { close(); choose(id); connect(id, button); };
    el.append(button);
  }
  return el;
}

function render() {
  const closed = row(select.value, () => (list.hidden ? open() : close()));
  closed.querySelector('.aiPick').append(Object.assign(document.createElement('span'), { className: 'muted', textContent: '▾' }));
  $('#aiCurrent').replaceChildren(closed);
  list.replaceChildren(...[...select.options].map((o) => {
    const el = row(o.value, () => { close(); choose(o.value); });
    el.classList.toggle('chosen', o.value === select.value);
    return el;
  }));
}

function choose(id) {
  if (select.value === id) return;
  select.value = id;
  select.dispatchEvent(new Event('change'));
  render();
}
function open() { list.hidden = false; checkAi(); }
function close() { list.hidden = true; }

// Kiểm tra cả ba lựa chọn; chỉ hỏi key / trạng thái đăng nhập nên không tốn lượt AI.
export async function checkAi() {
  const mine = ++turn;
  render();
  await Promise.all([...select.options].map(async ({ value }) => {
    const result = await fetch(`/api/ai/status?provider=${value}`)
      .then(async (r) => (r.ok ? r.json() : { connected: false, detail: (await r.json()).error }))
      .catch(() => ({ connected: false, detail: 'không hỏi được máy chủ của tool' }));
    if (mine !== turn) return;
    results[value] = result;
    render();
  }));
}

export const showAi = render;
export const onConnect = (handler) => { connect = handler; };

addEventListener('pointerdown', (e) => { if (!box.contains(e.target)) close(); }, true);
addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
render();
