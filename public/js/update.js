// Số phiên bản và nút cập nhật trên thanh trên cùng.
import { $, state, api, toast, save, seek } from './core.js';
import { pause } from './preview.js';
import { showTab } from './panels.js';

const button = $('#update');
const dialog = $('#updateDialog');
let info = null;
let updating = false;

let firstCheck = true;

async function check() {
  if (updating) return;
  info = await api('/api/version');
  dispatchEvent(new CustomEvent('version-info', { detail: info }));
  const notice = $('#gptNotice');
  const until = info.gptBlockedUntil || 0;
  notice.hidden = until <= Date.now();
  if (!notice.hidden) {
    notice.textContent = `⚠ ChatGPT đang hết lượt tạo ảnh, sẽ chạy lại lúc ${new Date(until).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' })} (đang dùng Muse)`;
    notice.title = 'ChatGPT báo hết lượt vẽ ảnh; phần mềm tự dùng Muse đến giờ này';
  }
  button.textContent = info.available ? `⬇ Cập nhật${info.latest !== info.version ? ` v${info.latest}` : ''} · đang v${info.version}` : `v${info.version}`;
  button.classList.toggle('primary', info.available);
  button.title = info.available ? 'Bấm để cập nhật, không cần tắt mở lại' : 'Đang dùng bản mới nhất. Bấm để kiểm tra lại';
  // Vừa mở phần mềm lên mà đã có bản mới: tự cập nhật ngay, không chờ người dùng bấm nút.
  if (firstCheck) {
    firstCheck = false;
    if (info.available && info.freshBoot) install(true);
  }
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// Liệt kê từng phiên bản chưa cập nhật (từ bản đang dùng tới bản mới nhất); không có ghi chú gắn số bản thì chỉ hiện ghi chú mới nhất.
function fillNotes() {
  const el = (tag, text, cls) => Object.assign(document.createElement(tag), { textContent: text, className: cls || '' });
  const rows = info.history?.length
    ? info.history.flatMap((v) => [el('li', `v${v.version}`, 'ver'), ...v.notes.map((n) => el('li', n))])
    : info.notes.slice(0, 1).map((n) => el('li', n));
  $('#updateNotes').replaceChildren(...rows);
}

function showNotes() {
  const count = info.history?.length || 1;
  $('#updateTitle').textContent = `Có ${count > 1 ? count + ' bản mới' : 'bản mới'}: v${info.version} → v${info.latest}`;
  $('#updateGo').textContent = count > 1 ? `⬇ Cập nhật toàn bộ (${count} bản)` : '⬇ Cập nhật ngay';
  fillNotes();
  $('#updateConfirm').hidden = false;
  $('#updateBar').hidden = true;
  $('#updateStep').textContent = '';
  dialog.showModal();
}

async function install(auto) {
  updating = true;
  pause();
  const bar = $('#updateBar');
  const step = (percent, label) => { bar.value = percent; $('#updateStep').textContent = `${label} ${percent}%`; };
  $('#updateTitle').textContent = auto ? `Đang cập nhật phần mềm lên v${info.latest}, vui lòng chờ…` : `Đang cập nhật lên v${info.latest}`;
  fillNotes();
  $('#updateConfirm').hidden = true;
  bar.hidden = false;
  if (!dialog.open) dialog.showModal();
  try {
    step(10, 'Đang lưu dự án…');
    await save();
    step(30, 'Đang kiểm tra bản mới…');
    const old = info.boot;
    await api('/api/update', { method: 'POST' });
    let percent = 50;
    for (let tries = 0; ; tries++) {
      step(percent, 'Đang khởi động bản mới…');
      await wait(400);
      percent = Math.min(95, percent + 3);
      const next = await api('/api/version').catch(() => null);
      if (next && next.boot !== old) break;
      if (tries > 150) throw new Error('Bản mới không khởi động được. Hãy đóng cửa sổ rồi mở lại tool; chi tiết ở data/app.log.');
    }
    step(100, 'Xong!');
    const tab = document.querySelector('.tabs button.active')?.dataset.tab;
    sessionStorage.setItem('updated', JSON.stringify({ tab, time: state.time }));
    await wait(500);
    location.reload();
  } catch (e) {
    dialog.close();
    updating = false;
    toast(e.message, true);
  }
}

dialog.oncancel = (e) => { if (updating) e.preventDefault(); };
$('#updateConfirm button[data-close]').onclick = () => dialog.close();
$('#updateGo').onclick = () => install();
button.onclick = async () => {
  try {
    await check();
    if (info.available) showNotes();
    else toast(`Bạn đang dùng bản mới nhất (v${info.version})`);
  } catch (e) { toast(e.message, true); }
};

// Sau khi tải lại: trả về đúng chỗ đang làm.
export function restoreAfterUpdate() {
  const saved = JSON.parse(sessionStorage.getItem('updated') || 'null');
  if (!saved) return;
  sessionStorage.removeItem('updated');
  if (saved.tab) showTab(saved.tab);
  seek(saved.time || 0);
  check().then(() => toast(`Đã cập nhật lên v${info.version}`)).catch(() => {});
}

const quietCheck = () => check().catch(() => {});
quietCheck();
setInterval(quietCheck, 20000);
addEventListener('focus', quietCheck);
