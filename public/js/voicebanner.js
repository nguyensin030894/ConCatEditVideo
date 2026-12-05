// Báo khi chưa có giọng đọc nào dùng được, kèm nút tự cài giọng tiếng Việt (không cần VoiceStudio).
import { $, api, on } from './core.js';

const banner = $('#banner');
let installing = false;

function render(info) {
  if (installing) {
    banner.hidden = false;
    banner.replaceChildren(Object.assign(document.createElement('span'), { textContent: '⏳ Đang cài giọng đọc...' }));
    return;
  }
  banner.hidden = info.vieneu || info.voiceStudio;
  if (banner.hidden) return;
  banner.replaceChildren(
    Object.assign(document.createElement('span'), { textContent: '⚠ Chưa có giọng đọc tiếng Việt nào.' }),
    Object.assign(document.createElement('button'), { className: 'ghost', textContent: '🎙️ Cài giọng đọc (một lần, cần Internet)', onclick: startInstall }),
    Object.assign(document.createElement('a'), { href: 'https://github.com/debpalash/VoiceStudio/releases/latest', target: '_blank', rel: 'noreferrer', textContent: 'Hoặc dùng VoiceStudio (nhiều giọng khác) ↗' }));
}

async function check() {
  let info;
  try { info = await api('/api/voices/engines'); } catch { return; } // chưa kích hoạt hoặc mất mạng: im lặng, không che màn hình
  render(info);
}

async function startInstall() {
  installing = true;
  render();
  try {
    await api('/api/voicesetup', { method: 'POST' });
  } catch (e) {
    banner.hidden = false;
    banner.replaceChildren(Object.assign(document.createElement('span'), { textContent: '⚠ ' + e.message }));
  } finally {
    installing = false;
    check();
  }
}

on('voicesetup', (e) => {
  if (!installing) return;
  banner.hidden = false;
  banner.replaceChildren(Object.assign(document.createElement('span'), { textContent: '⏳ ' + e.step }));
});

check();
setInterval(check, 30000);
addEventListener('focus', check);
