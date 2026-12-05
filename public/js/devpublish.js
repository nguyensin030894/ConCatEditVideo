// Nút "Đẩy lên GitHub", chỉ hiện trên máy phát triển (có .git). Máy cộng đồng tải từ ZIP không có .git,
// gọi /api/devpublish luôn trả enabled:false nên nút tự ẩn, không ai khác thấy được.
import { $, api, toast } from './core.js';

const btn = $('#devPublish');
const dialog = $('#dialog');

async function init() {
  try {
    const { enabled } = await api('/api/devpublish');
    btn.hidden = !enabled;
  } catch { btn.hidden = true; }
}

btn.onclick = () => {
  dialog.innerHTML = `
    <h2>🚀 Đẩy bản vá lên GitHub</h2>
    <label>Ghi chú bản này (hiện cho người dùng thấy có gì mới)</label>
    <textarea id="dpNote" rows="3" placeholder="Ví dụ: Sửa lỗi xuất video bị giật hình"></textarea>
    <div class="end"><button data-close>Hủy</button><button id="dpGo" class="primary">🚀 Đẩy lên GitHub</button></div>`;
  dialog.showModal();
  dialog.querySelectorAll('[data-close]').forEach((b) => { b.onclick = () => dialog.close(); });
  dialog.querySelector('#dpGo').onclick = async () => {
    const note = dialog.querySelector('#dpNote').value.trim();
    const go = dialog.querySelector('#dpGo');
    go.disabled = true;
    go.textContent = 'Đang đẩy lên...';
    try {
      const r = await api('/api/devpublish', { method: 'POST', json: { note } });
      dialog.close();
      toast(`Đã đẩy bản v${r.version} lên GitHub`);
    } catch (e) {
      toast(e.message, true);
      go.disabled = false;
      go.textContent = '🚀 Đẩy lên GitHub';
    }
  };
};

init();
