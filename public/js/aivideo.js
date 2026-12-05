// Nút "Tạo video AI": mở khung bên phải khung xem, hiện tiến trình dựng rồi phát video kết quả.
import { $, state, on, api, toast, commit, save, select } from './core.js';
import { uploadTextFrames, pause } from './preview.js';
import { buildEdit } from './aiplan.js';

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

$('#aiMake').onclick = () => {
  if (!state.project.media.some((m) => m.type === 'video')) return toast('Hãy tải video lên trước', true);
  if (state.project.media.some((m) => m.status === 'processing')) return toast('Video đang được xử lý, đợi một chút rồi bấm lại', true);
  start();
};
part('retry').onclick = start;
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
