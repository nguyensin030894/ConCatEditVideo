// Học phong cách từ video mẫu: kiểm tra công cụ (thiếu thì có nút cài), tải video mẫu lên, AI phân tích rồi lưu thành phong cách.
import { $, api, on, busy, toast } from './core.js';
import { h, editStyle } from './autotheme.js';

let report = null;
on('stylelearn', (e) => report?.(e.step));

// Trả về phong cách vừa học (đã lưu), hoặc null nếu người dùng đóng hộp thoại.
export function learnStyle() {
  const dialog = $('#dialog');
  return new Promise((resolve) => {
    let learned = null;
    const body = h('div', { className: 'learnBody' });
    const close = h('button', { textContent: 'Đóng', onclick: () => dialog.close() });
    dialog.replaceChildren(
      h('h2', { textContent: 'Học phong cách từ video mẫu' }),
      h('p', { className: 'muted', textContent: 'Tải video mẫu của bạn lên. AI (Codex hoặc Claude đã cài trên máy) sẽ xem video, ghi lại nét vẽ, ánh sáng, màu sắc, bố cục, nhịp dựng và kiểu chữ thành một phong cách để các video sau làm theo. Video chỉ được xử lý trên máy bạn, chỉ vài khung hình được gửi cho AI.' }),
      body, h('div', { className: 'end' }, h('span', { className: 'grow' }), close));
    dialog.classList.add('wide');
    dialog.onclose = () => { report = null; dialog.classList.remove('wide'); dialog.onclose = null; resolve(learned); };

    async function draw() {
      body.replaceChildren(h('p', { className: 'muted', textContent: 'Đang kiểm tra công cụ…' }));
      let tools;
      try { tools = await api('/api/stylelearn/tools'); } catch (e) { return body.replaceChildren(h('p', { textContent: e.message })); }
      const rows = tools.items.map((t) => h('div', { className: 'row', style: 'align-items:center;gap:8px;margin:6px 0' },
        h('span', { textContent: t.ok ? '✅' : '⚠️' }),
        h('div', { className: 'grow' }, h('b', { textContent: t.label }), h('div', { className: 'muted', textContent: t.detail })),
        ...t.actions.map((a) => h('button', { className: 'primary', textContent: a.label, onclick() {
          busy(this, 'Đang mở…', async () => {
            await api(a.url, { method: 'POST' });
            toast('Đã mở cửa sổ cài đặt. Làm xong thì bấm "Kiểm tra lại".');
          });
        } }))));
      if (!tools.ok) {
        body.replaceChildren(...rows, h('p', { className: 'muted', textContent: 'Còn thiếu công cụ ở trên. Bấm nút cài đặt, làm theo cửa sổ vừa mở, rồi bấm Kiểm tra lại.' }),
          h('button', { textContent: '↻ Kiểm tra lại', onclick: draw }));
        return;
      }
      const file = h('input', { type: 'file', accept: 'video/*,.mkv,.mov' });
      const status = h('p', { className: 'muted' });
      const go = h('button', { className: 'primary', textContent: '🎞 Học phong cách này' });
      go.onclick = () => busy(go, 'AI đang học…', async () => {
        const f = file.files[0];
        if (!f) throw new Error('Hãy chọn một video mẫu');
        report = (m) => { status.textContent = m; };
        report('Đang tải video mẫu lên…');
        const provider = document.querySelector('#provider')?.value || '';
        try {
          learned = await api(`/api/stylelearn/analyze?name=${encodeURIComponent(f.name)}&provider=${encodeURIComponent(provider)}`, { method: 'POST', body: f });
        } finally { report = null; status.textContent = ''; }
        dialog.close();
      });
      body.replaceChildren(...rows, h('label', { textContent: 'Video mẫu (MP4, MOV, MKV…)' }), file, h('div', { style: 'margin-top:10px' }, go), status);
    }
    draw();
    dialog.showModal();
  });
}

// Nút ở thanh trên cùng: học từ video mẫu ở bất cứ đâu, xem lại rồi lưu vào thư viện phong cách.
$('#openLearn').onclick = async () => {
  const fresh = await learnStyle();
  if (!fresh) return;
  const saved = await editStyle(fresh);
  if (saved && saved !== 'deleted') toast(`Đã lưu phong cách "${saved.name}". Chọn nó ở ô Phong cách trong Video AI theo chủ đề.`);
};
