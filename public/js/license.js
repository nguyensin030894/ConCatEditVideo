// Khung kích hoạt theo máy: chặn dùng phần mềm khi chưa có khóa hợp lệ cho máy này.
import { $, api, toast } from './core.js';

// Trả về true khi đã kích hoạt; false thì đã mở khung kích hoạt, nơi gọi cần dừng lại, không tải dự án.
export async function ensureLicensed() {
  let info;
  try { info = await api('/api/license'); }
  catch (e) { toast(e.message, true); info = { licensed: false, machineCode: '' }; }
  if (info.licensed) return true;
  $('#lockCode').value = info.machineCode;
  $('#lockOverlay').hidden = false;
  return false;
}

$('#lockCopy').onclick = async () => {
  try { await navigator.clipboard.writeText($('#lockCode').value); toast('Đã chép mã máy'); }
  catch { $('#lockCode').select(); toast('Trình duyệt chặn tự chép: mã đã được bôi đen, bấm Ctrl+C'); }
};

$('#lockActivate').onclick = async () => {
  const key = $('#lockKey').value.trim();
  if (!key) return;
  $('#lockStatus').textContent = 'Đang kiểm tra khóa…';
  try {
    await api('/api/license', { method: 'POST', json: { key } });
    location.reload();
  } catch (e) {
    $('#lockStatus').textContent = e.message;
  }
};

// Chưa kích hoạt vẫn cập nhật được, để lấy bản mới nhất trước khi xin khóa.
$('#lockUpdate').onclick = async () => {
  $('#lockStatus').textContent = 'Đang kiểm tra bản mới…';
  try {
    const info = await api('/api/version');
    if (!info.available) { $('#lockStatus').textContent = `Đang dùng bản mới nhất (v${info.version}).`; return; }
    $('#lockStatus').textContent = `Đang tải bản v${info.latest}, đợi một chút…`;
    await api('/api/update', { method: 'POST' });
    const old = info.boot;
    for (let tries = 0; ; tries++) {
      await new Promise((r) => setTimeout(r, 400));
      const next = await api('/api/version').catch(() => null);
      if (next && next.boot !== old) break;
      if (tries > 150) throw new Error('Bản mới không khởi động được. Đóng cửa sổ rồi mở lại tool.');
    }
    location.reload();
  } catch (e) {
    $('#lockStatus').textContent = e.message;
  }
};
