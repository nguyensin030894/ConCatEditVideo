// Nút "Tạo video AI": mở khung bên phải khung xem, hiện tiến trình dựng rồi phát video kết quả.
import { $, state, on, api, toast, commit, save, select } from './core.js';
import { uploadTextFrames, pause } from './preview.js';
import { buildEdit } from './aiplan.js';
import { isRawFootage, reviewFromFootage } from './footage.js';

const pane = $('#aiPane');
const part = (name) => pane.querySelector(`[data-ai="${name}"]`);
let job = null; // { project, draft, summary, state: 'working' | 'done' | 'failed', rendering }

function show(stateName, message, percent) {
  pane.hidden = false;
  pane.dataset.state = stateName;
  part('step').textContent = message;
  const bar = part('bar');
  if (percent === undefined) bar.removeAttribute('value');
  else bar.value = percent;
  part('percent').textContent = percent === undefined ? '' : `${Math.round(percent)}%`;
}

function fail(mine, message) {
  if (job !== mine) return;
  job.state = 'failed';
  show('failed', message, 0);
}

async function start() {
  if (job?.state === 'working') return show('working', part('step').textContent);
  const project = state.project;
  const mine = (job = { project, state: 'working', rendering: false });
  const step = (message, percent) => { if (job === mine) show('working', message, percent); };
  pause();
  part('video').removeAttribute('src');
  part('video').load();
  part('frame').style.aspectRatio = project.ratio.replace(':', ' / ');
  step('Đang chuẩn bị…');
  try {
    await save();
    const { draft, summary } = await buildEdit(project, step);
    if (job !== mine) return;
    Object.assign(job, { draft, summary });
    const text = await uploadTextFrames((p) => step('Đang vẽ chữ hiệu ứng…', p * 0.3), draft);
    if (job !== mine) return;
    await api(`/api/projects/${project.id}/export`, { method: 'POST', json: { height: 1080, text, clips: draft.clips, tag: 'ai' } });
    mine.rendering = true;
    step('Đang render video…', 30);
  } catch (e) { fail(mine, e.message); }
}

on('aiExport', (e) => {
  if (job?.state !== 'working' || !job.rendering) return;
  if (e.state === 'running') return show('working', `Đang render video: ${e.label.toLowerCase()}…`, 30 + e.percent * 0.7);
  if (e.state === 'error') return fail(job, e.error);
  job.state = 'done';
  show('done', `Xong: ${job.summary.lines} dòng phụ đề, ${job.summary.keys} từ khóa nhấn. File: ${e.name}`, 100);
  part('video').src = `/exports/${encodeURIComponent(e.name)}`;
  toast('Video AI đã render xong');
});

// Hộp chọn dạng video trước khi AI dựng: review thì có lời kêu gọi mua ở cuối.
const KINDS = [['review', 'Video review sản phẩm (có lời kêu gọi ở cuối)'], ['story', 'Video thường (không kêu gọi)']];
function askFootageOptions(project) {
  return new Promise((resolve) => {
    const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
    const dialog = document.createElement('dialog');
    dialog.style.cssText = 'width:min(440px,92vw);padding:18px;border-radius:12px;background:var(--panel,#1d1f26);color:inherit;border:1px solid #444';
    const kind = el('select', { style: 'width:100%' }, ...KINDS.map(([v, t]) => new Option(t, v)));
    kind.value = localStorage.getItem('footageKind') || 'review';
    const hint = el('input', { placeholder: 'Tên sản phẩm (để trống: AI tự nhận ra từ hình)', value: project.topic || '', style: 'width:100%' });
    const cta = el('input', { value: localStorage.getItem('footageCta') || 'Link sản phẩm ở góc trái nhé', style: 'width:100%' });
    const ctaRow = el('label', { style: 'display:block' }, 'Lời kêu gọi ở cuối video', cta);
    const sync = () => { ctaRow.style.display = kind.value === 'review' ? 'block' : 'none'; };
    kind.onchange = sync;
    sync();
    const finish = (value) => { dialog.close(); dialog.remove(); resolve(value); };
    const ok = el('button', { className: 'primary', textContent: '✨ Bắt đầu dựng', onclick: () => {
      localStorage.setItem('footageKind', kind.value);
      if (cta.value.trim()) localStorage.setItem('footageCta', cta.value.trim());
      finish({ kind: kind.value, hint: hint.value.trim(), cta: kind.value === 'review' ? cta.value.trim() : '' });
    } });
    const cancel = el('button', { textContent: 'Hủy', onclick: () => finish(null) });
    dialog.append(el('b', { textContent: 'AI dựng video từ footage' }),
      el('label', { style: 'display:block;margin-top:10px' }, 'Dạng video', kind),
      el('label', { style: 'display:block;margin-top:10px' }, 'Sản phẩm', hint),
      el('div', { style: 'margin-top:10px' }, ctaRow),
      el('div', { style: 'margin-top:14px;display:flex;gap:8px;justify-content:flex-end' }, cancel, ok));
    dialog.addEventListener('cancel', () => resolve(null));
    document.body.append(dialog);
    dialog.showModal();
  });
}

// Footage thô chưa có lời: AI dựng cả bài review (cắt cảnh, viết lời, giọng đọc, phụ đề) rồi đặt lên timeline để duyệt.
async function startFootage() {
  if (job?.state === 'working') return show('working', part('step').textContent);
  const project = state.project;
  const options = await askFootageOptions(project);
  if (!options) return;
  const mine = (job = { project, state: 'working', rendering: false, footage: true });
  const step = (message, percent) => { if (job === mine) show('working', message, percent); };
  pause();
  part('video').removeAttribute('src');
  part('video').load();
  part('frame').style.aspectRatio = project.ratio.replace(':', ' / ');
  step('Đang chuẩn bị…');
  try {
    await save();
    const done = await reviewFromFootage({ ...options, provider: document.querySelector('#provider').value, onStep: step, alive: () => job === mine });
    if (job !== mine || !done) return;
    job = null;
    pane.hidden = true;
    const skipped = done.skipped ? `, bỏ ${done.skipped} cảnh không dùng` : '';
    toast(`Đã dựng ${done.scenes} cảnh${skipped} (${done.seconds} giây)${done.product ? ` về "${done.product}"` : ''}. Duyệt lại trên timeline; Ctrl+Z để quay về footage gốc.`);
  } catch (e) { fail(mine, e.message); }
}

$('#aiMake').onclick = () => {
  if (!state.project.media.some((m) => m.type === 'video')) return toast('Hãy tải video lên trước', true);
  if (state.project.media.some((m) => m.status === 'processing')) return toast('Video đang được xử lý, đợi một chút rồi bấm lại', true);
  if (isRawFootage(state.project) && confirm('Timeline đang là footage chưa dựng.\n\nOK: AI dựng bài review (cắt cảnh, tìm thông tin sản phẩm, viết lời, tạo giọng, phụ đề) rồi đặt lên timeline cho bạn duyệt.\nHủy: chỉ thêm phụ đề theo lời nói có sẵn trong video.')) return startFootage();
  start();
};
part('retry').onclick = () => (job?.footage ? startFootage() : start());
part('folder').onclick = () => api('/api/open-exports', { method: 'POST' }).catch((e) => toast(e.message, true));
part('apply').onclick = () => {
  if (job?.state !== 'done' || job.project !== state.project) return;
  pause();
  state.project.clips = structuredClone(job.draft.clips);
  state.project.subRows = job.draft.subRows;
  select(null);
  commit();
  toast('Đã đưa bản AI vào timeline để sửa tiếp. Ctrl+Z để quay lại bản cũ.');
};
part('close').onclick = () => {
  if (job?.state === 'working') {
    if (!confirm('Dừng tạo video AI?')) return;
    if (job.rendering) api('/api/export', { method: 'DELETE' }).catch(() => {});
  }
  job = null;
  part('video').pause();
  pane.hidden = true;
};
$('#play').addEventListener('click', () => part('video').pause());
part('video').addEventListener('play', pause);
on('project', () => {
  if (!job || job.project === state.project) return;
  if (job.state === 'working' && job.rendering) api('/api/export', { method: 'DELETE' }).catch(() => {});
  job = null;
  part('video').pause();
  pane.hidden = true;
});
