// Tình trạng tài khoản ChatGPT, Muse, Flow trên thanh trên cùng; dùng chung với phần Cài đặt.
import { $, api } from './core.js';

export const SERVICES = [['deepseek', 'DeepSeek', 'AI viết kịch bản'], ['chatgpt', 'ChatGPT', 'ảnh'], ['muse', 'Muse', 'ảnh dự phòng'], ['flow', 'Flow', 'video']];
let last = null;

export async function loadAccounts(fresh) {
  last = await api(`/api/accounts${fresh ? '?fresh=1' : ''}`);
  paint();
  return last;
}

function paint() {
  const box = $('#accounts');
  if (!box || !last) return;
  box.replaceChildren(...SERVICES.map(([key, name]) => {
    const s = last[key] || { state: 'unknown', detail: '' };
    const blocked = key === 'chatgpt' && last.blockedUntil > Date.now();
    const cls = blocked ? 'warn' : s.state;
    const el = Object.assign(document.createElement('span'), { className: `acc ${cls}`, textContent: name });
    el.title = blocked ? `${name}: hết lượt tạo ảnh` : `${name}: ${s.state === 'ok' ? (key === 'deepseek' ? 'đã có API key' : 'đã đăng nhập') : s.state === 'out' ? (key === 'deepseek' ? 'chưa có API key' : 'chưa đăng nhập') : 'chưa kiểm tra'}. ${s.detail || ''}`;
    el.onclick = () => $('#openSettings').click();
    return el;
  }));
}

loadAccounts(false).catch(() => {});
setInterval(() => loadAccounts(false).catch(() => {}), 60000);
addEventListener('focus', () => loadAccounts(false).catch(() => {}));
