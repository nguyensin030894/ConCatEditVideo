import { $, FPS, hooks, state, on, emit, api, toast, commit, changed, save, resetHistory, undo, redo, seek, duration, splitClip, removeClip, duplicateClip, normalizeClip, jumpCut, select } from './core.js';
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
import './autovideo.js';
import './agent.js';
import './tiktok.js';
import './voicebanner.js';
import './lightbox.js';
import './accounts.js';
import './stylelearn.js';
import './devpublish.js';
import './record.js';
import { loadSettings, loadSkills, putMedia, exportEvent, onNewProject } from './panels.js';
import { restoreAfterUpdate } from './update.js';
import { ensureLicensed } from './license.js';

// Mỗi video AI là một dự án con của dự án (nhóm) chứa nó: danh sách trên đầu trang chỉ hiện dự án chung, các video nằm trong dự án đó.
let groups = { all: [], videos: [] }; // videos: [{ projectId, groupId }]
const groupIdOf = (projectId) => {
  const v = groups.videos.find((x) => x.projectId === projectId);
  return v && v.groupId !== projectId && groups.all.some((p) => p.id === v.groupId) ? v.groupId : projectId;
};
async function refreshProjectList() {
  const [all, videos] = await Promise.all([api('/api/projects'), api('/api/auto').catch(() => [])]);
  groups = { all, videos };
  const list = all.filter((p) => groupIdOf(p.id) === p.id);
  $('#projectSelect').replaceChildren(...list.map((p) => new Option(p.name, p.id)));
  if (state.project) {
    const gid = groupIdOf(state.project.id);
    $('#projectSelect').value = gid;
    $('#projectName').value = all.find((p) => p.id === gid)?.name ?? state.project.name;
  }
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

Object.assign(hooks, { openProject, refreshProjects: refreshProjectList });

const guard = (fn) => (...args) => Promise.resolve(fn(...args)).catch((e) => toast(e.message, true));

$('#projectSelect').onchange = guard(() => openProject($('#projectSelect').value));
$('#newProject').onclick = guard(createProject);
$('#deleteProject').onclick = guard(async () => {
  const gid = groupIdOf(state.project.id);
  const inside = groups.videos.filter((v) => v.projectId !== gid && groupIdOf(v.projectId) === gid).map((v) => v.projectId);
  const name = groups.all.find((p) => p.id === gid)?.name || state.project.name;
  if (!confirm(`Xóa dự án "${name}"${inside.length ? ` cùng ${inside.length} video bên trong` : ''} và toàn bộ file đã tải lên? Không thể hoàn tác. (Video đã xuất vẫn được giữ.)`)) return;
  pause();
  await save();
  clearPlayers();
  for (const id of [...inside, gid]) await api(`/api/projects/${id}`, { method: 'DELETE' });
  state.project = null;
  const list = await refreshProjectList();
  if (list.length) await openProject(list[0].id); else await createProject();
});
$('#projectName').onchange = guard(async () => {
  const name = $('#projectName').value.trim() || 'Dự án';
  const gid = groupIdOf(state.project.id);
  if (gid === state.project.id) {
    state.project.name = name;
    changed();
    await save();
  } else {
    // Đang mở một video trong dự án: đổi tên là đổi tên dự án chung, không phải tên video.
    const group = await api(`/api/projects/${gid}`);
    group.name = name;
    await api(`/api/projects/${gid}`, { method: 'PUT', json: group });
  }
  await refreshProjectList();
});
// Hộp nhập tên (cửa sổ phần mềm không hỗ trợ prompt của trình duyệt).
$('#renameProject').onclick = () => {
  const dialog = document.createElement('dialog');
  const input = Object.assign(document.createElement('input'), { value: $('#projectName').value, style: 'width:100%' });
  const ok = Object.assign(document.createElement('button'), { className: 'primary', textContent: 'Lưu', type: 'button' });
  const cancel = Object.assign(document.createElement('button'), { textContent: 'Hủy', type: 'button' });
  const row = Object.assign(document.createElement('div'), { className: 'end' });
  row.append(cancel, ok);
  dialog.append(Object.assign(document.createElement('h2'), { textContent: 'Đổi tên dự án' }), input, row);
  const done = () => { const name = input.value.trim(); dialog.close(); dialog.remove(); if (name) { $('#projectName').value = name; $('#projectName').onchange(); } };
  ok.onclick = done;
  cancel.onclick = () => { dialog.close(); dialog.remove(); };
  input.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); done(); } };
  document.body.append(dialog);
  dialog.showModal();
  input.select();
};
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
  if (t.closest?.('#autoPage, #agentPage')) return; // đang thao tác trong trang Video AI (phím cách còn dùng để bấm nút)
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
  if (e.type === 'export') e.tag === 'ai' ? emit('aiExport', e) : e.tag === 'auto' ? emit('autoExport', e) : exportEvent(e);
  if (e.type === 'auto') emit('auto', e);
  if (e.type === 'agent') emit('agent', e);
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
