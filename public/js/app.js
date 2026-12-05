import { $, FPS, state, on, emit, api, toast, commit, changed, save, resetHistory, undo, redo, seek, duration, splitClip, removeClip, duplicateClip, normalizeClip, jumpCut, select } from './core.js';
import { loadFonts } from './text.js';
import { fit, toggle, pause, clearPlayers } from './preview.js';
import './timeline.js';
import './inspector.js';
import './menu.js';
import './clipboard.js';
import './safezone.js';
import './musicpanel.js';
import './aivideo.js';
import './products.js';
import './voicebanner.js';
import './devpublish.js';
import { loadSettings, loadSkills, putMedia, exportEvent, onNewProject } from './panels.js';
import { restoreAfterUpdate } from './update.js';
import { ensureLicensed } from './license.js';

async function refreshProjectList() {
  const list = await api('/api/projects');
  $('#projectSelect').replaceChildren(...list.map((p) => new Option(p.name, p.id)));
  if (state.project) $('#projectSelect').value = state.project.id;
  return list;
}

async function openProject(id) {
  if (state.project) { pause(); await save(); }
  const project = await api(`/api/projects/${id}`);
  clearPlayers();
  project.clips = project.clips.map(normalizeClip);
  Object.assign(state, { project, selected: null, multi: [], time: 0 });
  localStorage.setItem('project', id);
  resetHistory();
  $('#projectName').value = project.name;
  $('#ratio').value = project.ratio;
  $('#saveState').textContent = '';
  await refreshProjectList();
  emit('project');
  emit('select');
  emit('seek');
  fit();
}

async function createProject(name) {
  const p = await api('/api/projects', { method: 'POST', json: { name: typeof name === 'string' ? name : `Video ${new Date().toLocaleDateString('vi-VN')}`, ratio: $('#ratio').value } });
  await openProject(p.id);
}
onNewProject(createProject);

const guard = (fn) => (...args) => Promise.resolve(fn(...args)).catch((e) => toast(e.message, true));

$('#projectSelect').onchange = guard(() => openProject($('#projectSelect').value));
$('#newProject').onclick = guard(createProject);
$('#deleteProject').onclick = guard(async () => {
  if (!confirm(`Xóa dự án "${state.project.name}" cùng toàn bộ file đã tải lên? Không thể hoàn tác. (Video đã xuất vẫn được giữ.)`)) return;
  pause();
  await save();
  clearPlayers();
  await api(`/api/projects/${state.project.id}`, { method: 'DELETE' });
  state.project = null;
  const list = await refreshProjectList();
  if (list.length) await openProject(list[0].id); else await createProject();
});
$('#projectName').onchange = guard(async () => {
  state.project.name = $('#projectName').value.trim() || 'Dự án';
  changed();
  await save();
  await refreshProjectList();
});
$('#ratio').onchange = () => { state.project.ratio = $('#ratio').value; commit(); };
on('change', () => {
  if ($('#ratio').value !== state.project.ratio) $('#ratio').value = state.project.ratio;
  fit();
});

$('#play').onclick = toggle;
$('#toStart').onclick = () => { pause(); seek(0); };
$('#undo').onclick = undo;
$('#redo').onclick = redo;
$('#split').onclick = splitClip;
$('#duplicate').onclick = duplicateClip;
$('#remove').onclick = () => removeClip($('#ripple').checked);

addEventListener('keydown', (e) => {
  if (!state.project || $('#dialog').open || !$('#productPage').hidden) return;
  const t = e.target;
  if (t.matches('textarea, select, input:not([type=range]):not([type=checkbox])')) return;
  const key = e.key.toLowerCase();
  const ctrl = e.ctrlKey || e.metaKey;
  let action;
  if (e.code === 'Space') action = toggle;
  else if (key === 'escape') action = () => select(null);
  else if (ctrl && key === 'z') action = e.shiftKey ? redo : undo;
  else if (ctrl && key === 'y') action = redo;
  else if (ctrl && key === 'd') action = duplicateClip;
  else if (!ctrl && key === 's') action = splitClip;
  else if (key === 'delete' || key === 'backspace') action = () => removeClip($('#ripple').checked);
  else if (key === 'arrowup') action = () => jumpCut(-1);
  else if (key === 'arrowdown') action = () => jumpCut(1);
  else if (key === 'home') action = () => seek(0);
  else if (key === 'end') action = () => seek(duration());
  else if (key === 'arrowleft') action = () => seek(state.time - (e.shiftKey ? 1 : 1 / FPS));
  else if (key === 'arrowright') action = () => seek(state.time + (e.shiftKey ? 1 : 1 / FPS));
  if (!action) return;
  e.preventDefault();
  t.blur?.();
  action();
});

const events = new EventSource('/api/events');
events.onmessage = (m) => {
  const e = JSON.parse(m.data);
  if (e.type === 'media' && state.project?.id === e.projectId) putMedia(e.media);
  if (e.type === 'export') e.tag === 'ai' ? emit('aiExport', e) : exportEvent(e);
  if (e.type === 'narrate') emit('narrate', e);
  if (e.type === 'script') emit('script', e);
  if (e.type === 'voicesetup') emit('voicesetup', e);
};
// Sau khi mất kết nối, đọc lại trạng thái file đang xử lý.
events.onopen = guard(async () => {
  if (!state.project?.media.some((m) => m.status === 'processing')) return;
  (await api(`/api/projects/${state.project.id}`)).media.forEach(putMedia);
});

addEventListener('beforeunload', () => { save(); });

guard(async () => {
  if (!(await ensureLicensed())) return; // chưa kích hoạt: dừng ở khung kích hoạt, không gọi API cần khóa
  await loadSettings();
  await loadFonts();
  await loadSkills();
  const list = await refreshProjectList();
  const last = localStorage.getItem('project');
  if (list.length) await openProject(list.some((p) => p.id === last) ? last : list[0].id);
  else await createProject();
  restoreAfterUpdate();
})();
