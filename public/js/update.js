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

function showNotes() {
  $('#updateTitle').textContent = `Có bản mới: v${info.latest}`;
  $('#updateNotes').replaceChildren(...info.notes.map((n) => Object.assign(document.createElement('li'), { textContent: n })));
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
  $('#updateNotes').replaceChildren(...info.notes.map((n) => Object.assign(document.createElement('li'), { textContent: n })));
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
