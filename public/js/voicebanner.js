// Báo khi chưa dùng được giọng đọc nào (chưa cài hoặc chưa mở VoiceStudio), kèm nút tải.
import { $, api } from './core.js';

const banner = $('#banner');

async function check() {
  let info;
  try { info = await api('/api/voices/engines'); } catch { return; } // chưa kích hoạt hoặc mất mạng: im lặng, không che màn hình
  banner.hidden = info.vieneu || info.voiceStudio;
  if (banner.hidden) return;
  banner.replaceChildren(
    Object.assign(document.createElement('span'), { textContent: '⚠ Chưa dùng được giọng đọc: chưa cài hoặc chưa mở VoiceStudio.' }),
    Object.assign(document.createElement('a'), { href: 'https://github.com/debpalash/VoiceStudio/releases/latest', target: '_blank', rel: 'noreferrer', textContent: 'Tải VoiceStudio ↗' }),
    Object.assign(document.createElement('button'), { className: 'ghost', textContent: 'Đã mở, thử lại', onclick: check }));
}
check();
setInterval(check, 30000);
addEventListener('focus', check);
