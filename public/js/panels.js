// Bảng bên trái: media, kịch bản AI, giọng nói; cùng hộp thoại cài đặt, skill và xuất video.
import { $, state, on, emit, api, busy, toast, uid, mediaUrl, addMediaClip, addText, textClip, commit, changed, save, select, freeStart, snapFrame, formatTime, autoDetach, freeOverlay, videoLength } from './core.js';
import { SERVICES, loadAccounts } from './accounts.js';
import { uploadTextFrames, pause } from './preview.js';
import './speech.js';
import { voiceSpeed, setVoiceSpeed } from './speed.js';
import { checkAi, showAi, onConnect } from './aipicker.js';
import { mountPost } from './postbox.js';
import { channelPicker, pickedChannels, channelsReady } from './tiktok.js';

const dialog = $('#dialog');
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function openDialog(html) {
  dialog.innerHTML = html;
  if (!dialog.open) dialog.showModal();
  dialog.querySelectorAll('[data-close]').forEach((b) => { b.onclick = () => dialog.close(); });
}
const d = (s) => dialog.querySelector(s);

export function showTab(name) {
  document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
  document.querySelectorAll('[data-panel]').forEach((p) => p.classList.toggle('active', p.dataset.panel === name));
  if ((name === 'voice' || name === 'text') && !voicesLoaded) loadVoices();
  if (name === 'script') checkAi();
}
document.querySelectorAll('.tabs button').forEach((b) => { b.onclick = () => showTab(b.dataset.tab); });
document.querySelectorAll('[data-text]').forEach((b) => { b.onclick = () => addText(b.dataset.text); });

/* ---------- Media ---------- */
export function renderMedia() {
  const list = state.project.media;
  $('#mediaList').replaceChildren(...list.map((m) => {
    const card = document.createElement('div');
    card.className = 'card';
    card.draggable = true;
    card.ondragstart = (e) => e.dataTransfer.setData('media', m.id);
    const thumb = m.type === 'image' ? m.file : m.thumb;
    const info = m.status === 'processing' ? 'Đang xử lý…' : m.status === 'error' ? 'Lỗi' : m.duration ? formatTime(m.duration) : '';
    card.innerHTML = `<div class="thumb">${thumb ? '' : m.type === 'audio' ? '🎵' : '🎞'}</div>
      ${info ? `<span class="badge">${info}</span>` : ''}
      <div class="name" title="${esc(m.error || m.name)}">${esc(m.name)}</div>
      <div class="actions"><button data-add>+ Thêm</button>${m.type !== 'audio' ? '<button data-over title="Thêm làm lớp phủ">Phủ</button>' : ''}<button data-del class="ghost">🗑</button></div>`;
    if (thumb) card.querySelector('.thumb').style.backgroundImage = `url("${mediaUrl(thumb)}")`;
    card.querySelector('[data-add]').onclick = () => addMediaClip(m);
    const over = card.querySelector('[data-over]');
    // Lớp phủ đang bận ở vị trí này thì dùng (hoặc thêm) lớp phủ khác, để chồng được nhiều hình.
    if (over) over.onclick = () => addMediaClip(m, freeOverlay(state.time, m.type === 'image' ? 4 : m.duration || 1), state.time);
    card.querySelector('[data-del]').onclick = async () => {
      if (!confirm(`Xóa "${m.name}" và mọi clip dùng nó? Không thể hoàn tác.`)) return;
      try {
        await api(`/api/projects/${state.project.id}/media/${m.id}`, { method: 'DELETE' });
        state.project.media = state.project.media.filter((x) => x.id !== m.id);
        state.project.clips = state.project.clips.filter((c) => c.mediaId !== m.id);
        select(null);
        commit();
        renderMedia();
      } catch (e) { toast(e.message, true); }
    };
    return card;
  }));
  syncSeconds();
}

export function putMedia(media) {
  const i = state.project.media.findIndex((m) => m.id === media.id);
  if (i >= 0) state.project.media[i] = media; else state.project.media.push(media);
  renderMedia();
  emit('change');
}

async function upload(files) {
  const projectId = state.project.id;
  for (const file of files) {
    toast(`Đang tải lên ${file.name}…`);
    try {
      const media = await api(`/api/projects/${projectId}/media?name=${encodeURIComponent(file.name)}`, { method: 'POST', body: file });
      if (state.project.id !== projectId) continue;
      if (!state.project.media.some((m) => m.id === media.id)) putMedia(media);
    } catch (e) { toast(`${file.name}: ${e.message}`, true); }
  }
}
$('#fileInput').onchange = (e) => { upload([...e.target.files]); e.target.value = ''; };
const drop = $('#drop');
addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); drop.classList.add('over'); } });
addEventListener('dragleave', (e) => { if (!e.relatedTarget) drop.classList.remove('over'); });
addEventListener('drop', (e) => {
  drop.classList.remove('over');
  if (!e.dataTransfer.files.length) return;
  e.preventDefault();
  upload([...e.dataTransfer.files]);
});

/* ---------- Thời lượng đọc đi theo video ---------- */
let followed = null; // độ dài video đã điền vào ô, để không ghi đè số người dùng tự giảm
function syncSeconds() {
  const length = Math.floor(videoLength());
  $('#fitLength').textContent = length ? `(${formatTime(videoLength())})` : '';
  const key = `${state.project?.id}:${length}`;
  if (key === followed) return;
  followed = key;
  const input = $('#seconds');
  input.max = length || 1800;
  const saved = state.project?.seconds; // số người dùng đã chọn cho dự án này
  input.value = saved ? Math.min(saved, length || 1800) : length || 60;
  $('#secondsHint').textContent = length
    ? `Lấy theo video (${length} giây). Có thể giảm, không đặt dài hơn video được.`
    : 'Chưa có video nên đang để mặc định.';
}
$('#seconds').onchange = () => {
  const length = Math.floor(videoLength());
  const wanted = Math.round(Number($('#seconds').value)) || length || 60;
  $('#seconds').value = Math.max(1, Math.min(wanted, length || 1800));
  if (length && wanted > length) toast(`Video chỉ dài ${length} giây nên thời lượng đọc được đặt bằng video`);
  // Để bằng đúng độ dài video thì vẫn đi theo video, không ghim số.
  state.project.seconds = Number($('#seconds').value) === length ? 0 : Number($('#seconds').value);
  changed();
};
for (const event of ['change', 'project', 'media']) on(event, syncSeconds);

/* ---------- Skill và kịch bản ---------- */
let skills = [];
export async function loadSkills(chosen) {
  skills = await api('/api/skills');
  const select = $('#skillSelect');
  const keep = chosen || select.value || localStorage.getItem('skill');
  select.replaceChildren(new Option('Không dùng skill', ''), ...skills.map((s) => new Option(s.name, s.id)));
  select.value = skills.some((s) => s.id === keep) ? keep : skills[0]?.id || '';
  showSkill();
}
function showSkill() {
  const s = skills.find((x) => x.id === $('#skillSelect').value);
  $('#skillEdit').disabled = !s;
  localStorage.setItem('skill', $('#skillSelect').value);
}
$('#skillSelect').onchange = () => { showSkill(); state.project.skillId = $('#skillSelect').value; changed(); };

function editSkill(skill) {
  openDialog(`<h2>${skill ? 'Sửa skill' : 'Thêm skill'}</h2>
    ${skill ? '' : '<label>Nhập từ file .md (VD: SKILL.md)</label><input type="file" id="skFile" accept=".md,.txt">'}
    <label>Tên</label><input id="skName">
    <label>Mô tả ngắn</label><input id="skDesc">
    <label>Hướng dẫn cho AI</label><textarea id="skContent" rows="12" placeholder="Giọng văn, cấu trúc, đối tượng người xem..."></textarea>
    <div class="end">${skill ? '<button id="skDelete" class="danger">Xóa skill</button>' : ''}<span class="grow"></span><button data-close>Đóng</button><button id="skSave" class="primary">Lưu</button></div>`);
  d('#skName').value = skill?.name || '';
  d('#skDesc').value = skill?.description || '';
  d('#skContent').value = skill?.content || '';
  if (!skill) {
    d('#skFile').onchange = async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const text = (await file.text()).replace(/^﻿/, '');
      const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
      const meta = (key) => m?.[1].match(new RegExp(`^${key}:\\s*(.*)$`, 'm'))?.[1].replace(/^["']|["']$/g, '');
      d('#skName').value = meta('name') || file.name.replace(/\.\w+$/, '');
      d('#skDesc').value = meta('description') || '';
      d('#skContent').value = (m ? m[2] : text).trim();
    };
  } else {
    d('#skDelete').onclick = async () => {
      if (!confirm(`Xóa skill "${skill.name}"? Không thể hoàn tác.`)) return;
      await api(`/api/skills/${encodeURIComponent(skill.id)}`, { method: 'DELETE' });
      dialog.close();
      loadSkills();
    };
  }
  d('#skSave').onclick = () => busy(d('#skSave'), 'Đang lưu…', async () => {
    const saved = await api('/api/skills', { method: 'POST', json: { id: skill?.id, name: d('#skName').value, description: d('#skDesc').value, content: d('#skContent').value } });
    dialog.close();
    await loadSkills(saved.id);
    state.project.skillId = saved.id;
    changed();
  });
}
$('#skillNew').onclick = () => editSkill(null);
$('#skillEdit').onclick = () => editSkill(skills.find((s) => s.id === $('#skillSelect').value));

/* ---------- Mô tả video: tự nhập, hoặc link video người khác review ---------- */
const MAX_LINKS = 5;
const sourceMode = () => document.querySelector('[name="sourceMode"]:checked').value;
function showSource() {
  const links = sourceMode() === 'links';
  $('#notes').hidden = links;
  $('#linkBox').hidden = !links;
}
function renderLinks() {
  const links = state.project.links?.length ? state.project.links : [''];
  $('#linkList').replaceChildren(...links.map((value, i) => {
    const row = document.createElement('div');
    row.className = 'row linkRow';
    const input = Object.assign(document.createElement('input'), { type: 'url', className: 'grow', value, placeholder: `Link video review ${i + 1}` });
    input.oninput = () => { links[i] = input.value; state.project.links = links; changed(); };
    const remove = Object.assign(document.createElement('button'), { className: 'ghost', textContent: '✕', title: 'Bỏ link này' });
    remove.hidden = links.length < 2;
    remove.onclick = () => { state.project.links = links.filter((_, n) => n !== i); changed(); renderLinks(); };
    row.append(input, remove);
    return row;
  }));
  $('#linkAdd').disabled = links.length >= MAX_LINKS;
}
$('#linkAdd').onclick = () => {
  const links = state.project.links?.length ? state.project.links : [''];
  state.project.links = [...links, ''];
  changed();
  renderLinks();
  $('#linkList').lastElementChild.querySelector('input').focus();
};
for (const radio of document.querySelectorAll('[name="sourceMode"]')) {
  radio.onchange = () => { state.project.sourceMode = sourceMode(); changed(); showSource(); };
}
// Trang Sản phẩm gửi sang: điền chủ đề và link video mẫu rồi mở tab Kịch bản AI.
// Dự án đang mở đã làm sản phẩm khác thì tạo dự án mới, không ghi đè.
let newProject = null;
export const onNewProject = (handler) => { newProject = handler; };
export async function useReference(topic, links) {
  const { project } = state;
  const used = project.topic?.trim() || project.script?.trim() || (project.links || []).some((l) => l.trim());
  if (used && project.topic !== topic.slice(0, 150)) {
    if (!confirm(`Dự án "${project.name}" đã có nội dung. Tạo dự án mới cho sản phẩm này? (Dự án cũ được giữ nguyên.)`)) return false;
    await newProject(topic.slice(0, 60));
  }
  Object.assign(state.project, { topic: topic.slice(0, 150), sourceMode: 'links', links: links.slice(0, MAX_LINKS) });
  $('#topic').value = state.project.topic;
  document.querySelector('[name="sourceMode"][value="links"]').checked = true;
  showSource();
  renderLinks();
  changed();
  showTab('script');
  return true;
}
for (const key of ['topic', 'notes']) $(`#${key}`).oninput = () => { state.project[key] = $(`#${key}`).value; changed(); };
on('project', () => {
  $('#topic').value = state.project.topic || '';
  $('#notes').value = state.project.notes || '';
  document.querySelector(`[name="sourceMode"][value="${state.project.sourceMode === 'links' ? 'links' : 'text'}"]`).checked = true;
  showSource();
  renderLinks();
});
// Bước đang làm khi đọc video mẫu (máy chủ báo về).
on('script', (e) => { if ($('#generate').disabled) $('#generate').textContent = e.step; });

$('#generate').onclick = () => busy($('#generate'), 'AI đang viết…', async () => {
  const project = state.project;
  const byLink = sourceMode() === 'links';
  const links = byLink ? (project.links || []).filter((l) => l.trim()) : [];
  if (byLink && !links.length) throw new Error('Hãy dán ít nhất một link video review');
  const { text, read, failed, skill } = await api('/api/script', { method: 'POST', json: {
    skillId: $('#skillSelect').value, provider: $('#provider').value,
    topic: $('#topic').value, notes: byLink ? '' : $('#notes').value, links, seconds: Number($('#seconds').value), speed: voiceSpeed(),
  } });
  if (failed.length) toast(`Viết từ ${read} video. Bỏ qua ${failed.length} link không đọc được: ${failed[0].reason}`, true);
  if (state.project !== project) return;
  if (project.script.trim() && !confirm('Thay kịch bản đang có bằng bản mới?')) return;
  project.script = $('#script').value = text;
  changed();
  if (!failed.length) toast(skill ? `Đã viết theo skill "${skill}"` : 'Đã viết, không dùng skill nào');
});
$('#provider').onchange = () => { state.project.provider = $('#provider').value; changed(); return api('/api/settings', { method: 'PUT', json: { provider: $('#provider').value } }).then(checkAi, (e) => toast(e.message, true)); };

/* Trạng thái kết nối và nút Kết nối trong ô chọn AI */
const scriptOpen = () => $('[data-panel="script"]').classList.contains('active');
// Đăng nhập xong ở cửa sổ PowerShell rồi quay lại thì kiểm tra lại.
addEventListener('focus', () => { if (scriptOpen()) checkAi(); });
dialog.addEventListener('close', () => { if (scriptOpen()) checkAi(); });
onConnect((name, button) => {
  if (name === 'deepseek') return openSettings().then(() => d('#dsKey').focus(), (e) => toast(e.message, true));
  busy(button, 'Đang mở…', () => openCli(name, 'login'));
});

// Mở cửa sổ đăng nhập hoặc cài đặt CLI.
async function openCli(name, action) {
  let run = action;
  // Chưa cài thì không đăng nhập được: hỏi để cài trước, cài xong tự mở đăng nhập.
  if (action === 'login' && (await api(`/api/ai/status?provider=${name}`)).installed === false) {
    if (!confirm(`Máy chưa cài ${name === 'codex' ? 'Codex CLI' : 'Claude CLI'}. Cài ngay (tải từ npm) rồi đăng nhập?`)) return;
    run = 'install';
  }
  await api(`/api/cli/${name}/${run}`, { method: 'POST' });
  toast('Đã mở cửa sổ PowerShell. Làm xong thì quay lại đây, trạng thái sẽ tự cập nhật.');
}
$('#script').oninput = () => { state.project.script = $('#script').value; changed(); };

// Đưa kịch bản sang ô nội dung của tab Giọng nói.
$('#toVoice').onclick = () => {
  const { project } = state;
  const script = (project.script || '').trim();
  const current = (project.voiceText || '').trim();
  if (script && current !== script && (!current || confirm('Thay nội dung đang có bên tab Giọng nói bằng kịch bản này?'))) setVoiceText(project.script);
  showTab('voice');
};
function setVoiceText(text) {
  state.project.voiceText = $('#voiceText').value = text;
  changed();
  emit('voiceText');
}
$('#voiceText').oninput = () => { state.project.voiceText = $('#voiceText').value; changed(); emit('voiceText'); };

/* ---------- Giọng nói ---------- */
// Hai ô chọn giọng (tab Giọng nói và tab Chữ) luôn giống nhau.
function mirrorVoices() {
  $('#ttsVoice').replaceChildren(...[...$('#voiceSelect').children].map((o) => o.cloneNode(true)));
  $('#ttsVoice').value = $('#voiceSelect').value;
}
// Xếp giọng theo nhóm; giọng không có nhóm (các giọng Adam) nằm trên cùng.
function voiceOptions(voices) {
  const nodes = [];
  const groups = new Map();
  for (const v of voices) {
    const option = new Option(v.name, v.id);
    if (!v.group) { nodes.push(option); continue; }
    if (!groups.has(v.group)) {
      const group = document.createElement('optgroup');
      group.label = v.group;
      groups.set(v.group, group);
      nodes.push(group);
    }
    groups.get(v.group).append(option);
  }
  return nodes;
}
$('#ttsVoice').onchange = () => {
  $('#voiceSelect').value = $('#ttsVoice').value;
  $('#voiceSelect').onchange();
};
let voicesLoaded = false;
let defaultVoice = 'vn:Adam';
export async function loadVoices() {
  $('#voiceState').textContent = 'Đang tải danh sách giọng…';
  try {
    const { voices, warning } = await api('/api/voices');
    $('#voiceSelect').replaceChildren(...voiceOptions(voices));
    $('#voiceSelect').value = voices.some((v) => v.id === defaultVoice) ? defaultVoice : voices[0].id;
    mirrorVoices();
    showDelete();
    showChosen();
    $('#voiceState').textContent = warning ? `${voices.length} giọng Việt. ${warning}` : `Đã kết nối · ${voices.length} giọng`;
    voicesLoaded = !warning;
  } catch (e) {
    voicesLoaded = false;
    $('#voiceSelect').replaceChildren(new Option('Chưa kết nối', 'vn:Adam'));
    mirrorVoices();
    $('#voiceState').textContent = e.message;
  }
}
$('#voiceReload').onclick = loadVoices;
$('#voiceSelect').onchange = () => {
  defaultVoice = $('#voiceSelect').value;
  state.project.voiceId = defaultVoice;
  changed();
  $('#ttsVoice').value = defaultVoice;
  showDelete();
  showChosen();
  stopSample();
  warm(100);
  api('/api/settings', { method: 'PUT', json: { voiceId: defaultVoice } }).catch((e) => toast(e.message, true));
};

/* ---------- Bước 1: nghe thử giọng bằng một câu mẫu cố định ---------- */
// Câu không đổi nên mỗi giọng chỉ phải đọc một lần, từ đó về sau bấm là nghe ngay.
export const SAMPLE = 'Xin chào, đây là giọng đọc thử của tôi.';
$('#sampleText').textContent = SAMPLE;

let warmTimer = null;
function showReady(s) {
  $('#previewState').textContent = !s.total ? '' : s.error ? `Chưa chuẩn bị được giọng nghe thử: ${s.error}`
    : s.ready >= s.total ? `✓ ${s.total} giọng Việt đã sẵn sàng, bấm là nghe ngay` : `Đang chuẩn bị câu mẫu: ${s.ready}/${s.total} giọng`;
  if (s.working) warmTimer = setTimeout(() => api('/api/voices/prefetch').then(showReady).catch(() => {}), 2000);
}
// Đọc sẵn các giọng chưa có câu mẫu, giọng đang chọn trước.
function warm(delay) {
  clearTimeout(warmTimer);
  warmTimer = setTimeout(() => api('/api/voices/prefetch', { method: 'POST', json: { text: SAMPLE, voiceId: defaultVoice } }).then(showReady).catch(() => {}), delay);
}
on('project', () => {
  const { project } = state;
  const current = { skillId: $('#skillSelect').value, provider: $('#provider').value, voiceId: defaultVoice, voiceSpeed: voiceSpeed() };
  const missing = Object.keys(current).filter((key) => project[key] === undefined);
  for (const key of missing) project[key] = current[key];
  $('#skillSelect').value = !project.skillId || skills.some((s) => s.id === project.skillId) ? project.skillId : current.skillId;
  showSkill();
  $('#provider').value = project.provider;
  showAi();
  setVoiceSpeed(project.voiceSpeed);
  defaultVoice = project.voiceId;
  if ([...$('#voiceSelect').options].some((o) => o.value === defaultVoice)) {
    $('#voiceSelect').value = $('#ttsVoice').value = defaultVoice;
    showDelete();
    showChosen();
  }
  stopSample();
  if (missing.length) changed();
  warm(500);
});

const sample = new Audio();
let sampleTurn = 0;
let sampleBusy = false;
const sampleButton = (text) => { $('#voicePreview').textContent = text; };
function stopSample() {
  sampleTurn++;
  sampleBusy = false;
  sample.pause();
  sampleButton('▶ Nghe thử giọng này');
}
sample.onended = stopSample;
on('draftPlay', stopSample);
$('#voicePreview').onclick = async () => {
  // Đang phát hoặc đang chờ thì bấm lần nữa là dừng.
  if (sampleBusy) return stopSample();
  const turn = ++sampleTurn;
  sampleBusy = true;
  pause();
  emit('samplePlay');
  const slow = setTimeout(() => { if (turn === sampleTurn) sampleButton('⏳ Đang chuẩn bị giọng này… (bấm để hủy)'); }, 250);
  try {
    const blob = await api('/api/voices/preview', { method: 'POST', json: { text: SAMPLE, voiceId: $('#voiceSelect').value }, raw: true });
    if (turn !== sampleTurn) return;
    URL.revokeObjectURL(sample.src);
    sample.src = URL.createObjectURL(blob);
    // Chỉnh tốc độ ngay lúc phát, nên đoạn đọc sẵn vẫn dùng được với mọi tốc độ.
    sample.defaultPlaybackRate = sample.playbackRate = voiceSpeed();
    await sample.play();
    if (turn === sampleTurn) sampleButton('⏸ Dừng');
  } catch (e) {
    if (turn !== sampleTurn) return;
    stopSample();
    toast(e.message, true);
  } finally {
    clearTimeout(slow);
  }
};
for (const slider of document.querySelectorAll('.voiceSpeed')) slider.addEventListener('input', () => { sample.playbackRate = voiceSpeed(); state.project.voiceSpeed = voiceSpeed(); changed(); });

function showChosen() { $('#chosenVoice').textContent = $('#voiceSelect').selectedOptions[0]?.text || ''; }
const showDelete = () => { $('#voiceDelete').hidden = !$('#voiceSelect').value.startsWith('my:'); };
$('#voiceDelete').onclick = () => busy($('#voiceDelete'), '…', async () => {
  const option = $('#voiceSelect').selectedOptions[0];
  if (!confirm(`Xóa ${option.text}? Không thể hoàn tác.`)) return;
  await api(`/api/voices/${encodeURIComponent(option.value)}`, { method: 'DELETE' });
  await useVoice('vn:Adam');
});
// Chọn một giọng, nhớ lại cho lần sau và tải lại danh sách.
async function useVoice(id) {
  defaultVoice = id;
  state.project.voiceId = id;
  changed();
  await api('/api/settings', { method: 'PUT', json: { voiceId: id } });
  await loadVoices();
}

$('#cloneVoice').onclick = () => busy($('#cloneVoice'), 'Đang nhân bản…', async () => {
  const file = $('#cloneFile').files[0];
  const name = $('#cloneName').value.trim();
  if (!file || !name) throw new Error('Cần tên giọng và file ghi âm mẫu');
  const { id } = await api(`/api/voices?name=${encodeURIComponent(name)}&file=${encodeURIComponent(file.name)}`, { method: 'POST', body: file });
  await useVoice(id);
  toast('Đã thêm giọng mới');
});

/* ---------- Cài đặt ---------- */
export async function loadSettings() {
  const s = await api('/api/settings');
  $('#provider').value = s.provider;
  showAi();
  defaultVoice = s.voiceId;
  return s;
}

async function openSettings() {
  const s = await loadSettings();
  const cli = (name, label, model) => `<div class="box"><b>${label}</b> <span class="muted" id="st-${name}"></span>
    <div class="row" style="margin-top:8px"><button data-check="${name}" class="primary">Kết nối CLI</button><button data-login="${name}">Đăng nhập</button><button data-install="${name}">Cài đặt CLI</button></div>
    <label>Model (để trống = mặc định)</label><input id="${name}Model" value="${esc(model)}"></div>`;
  openDialog(`<h2>Cài đặt</h2>
    <div class="box"><b>DeepSeek API</b>
      <label>API key</label><input id="dsKey" type="password" autocomplete="off" placeholder="${s.deepseekKeyMask ? `Đã lưu ${s.deepseekKeyMask} — nhập để thay` : 'Dán API key của bạn'}">
      <label>Model</label><div class="row"><input id="dsModel" list="dsModels" value="${esc(s.deepseekModel)}"><button id="dsTest">Kiểm tra key</button></div>
      <datalist id="dsModels"></datalist><span class="muted" id="st-ds"></span></div>
    ${cli('claude', 'Claude CLI', s.claudeModel)}
    ${cli('codex', 'Codex CLI', s.codexModel)}
    <div class="box"><b>VoiceStudio</b>
      <label>Địa chỉ</label><input id="vsUrl" value="${esc(s.voiceUrl)}">
      <label>API key (chỉ cần khi chạy ở máy khác)</label><input id="vsKey" type="password" autocomplete="off" placeholder="${esc(s.voiceKeyMask)}">
      <div class="row" style="margin-top:8px"><button id="vsTest">Kiểm tra kết nối</button><span class="muted" id="st-vs"></span></div>
      <label class="check"><input id="vsClose" type="checkbox" ${s.closeStudio !== 'off' ? 'checked' : ''}> Đóng phần mềm thì tắt luôn VoiceStudio để giải phóng RAM</label>
      <p class="muted">Tùy chọn: chỉ cần khi muốn thêm giọng khác ngoài giọng tiếng Việt có sẵn (xem banner "Cài giọng đọc" ở trang chính). Cài từ github.com/debpalash/VoiceStudio rồi mở app trước khi tạo giọng.</p></div>
    <div class="box"><b>Tài khoản tạo ảnh và video</b>
      <p class="muted">Bấm Đăng nhập để mở cửa sổ của dịch vụ, đăng nhập một lần rồi quay lại bấm Kiểm tra. Phần mềm không lưu mật khẩu, phiên đăng nhập nằm trong hồ sơ trình duyệt riêng.</p>
      ${SERVICES.map(([key, name, use]) => `<div class="accRow"><span class="dot" id="accDot-${key}"></span><b>${name}</b><span class="muted">(${use})</span><span class="muted grow" id="accTxt-${key}">Chưa kiểm tra</span>${key === 'deepseek' ? '<button data-acc-key>Nhập API key</button>' : `<button data-acc-open="${key}">Đăng nhập</button>`}</div>`).join('')}
      <div class="row" style="margin-top:8px"><button id="accCheck">Kiểm tra tất cả</button></div>
      <label class="check"><input id="museOwn" type="checkbox" ${s.museOwn === 'on' ? 'checked' : ''}> Video bằng Muse: dùng cửa sổ riêng để cài extension VPN (tạo ảnh vẫn dùng cửa sổ thường, không qua VPN)</label>
      <label>Hoặc proxy riêng cho Muse (IP Hoa Kỳ hoặc Canada)</label><input id="museProxy" type="password" autocomplete="off" placeholder="${s.museProxyMask ? `Đang dùng ${esc(s.museProxyMask)} — nhập để thay` : 'host:port hoặc host:port:tên:mậtkhẩu (để trống: không dùng)'}">
      <div class="row" style="margin-top:8px"><button id="museIp">Lưu và kiểm tra IP</button><button id="museNoProxy">Bỏ proxy</button><button id="museRegion">Mở cửa sổ Muse VPN</button><span class="muted" id="st-muse"></span></div>
      <p class="muted">Chọn một trong hai cách. Không nên dùng proxy hay VPN không rõ nguồn gốc vì bạn đăng nhập tài khoản qua nó. Cửa sổ riêng cần đăng nhập Muse lại một lần. Đổi vùng có thể trái điều khoản của Muse và làm tài khoản bị khóa.</p></div>
    <div class="box"><b>ChoCode: sản phẩm TikTok Shop</b>
      <label>API key</label><input id="ccKey" type="password" autocomplete="off" placeholder="${s.chocodeKeyMask ? `Đã lưu ${esc(s.chocodeKeyMask)} — nhập để thay` : 'Dán API key ChoCode'}">
      <p class="muted">Tự lấy key: vào <a href="https://chocode.com.vn" target="_blank" rel="noreferrer">chocode.com.vn</a> → đăng ký/đăng nhập → mục Profile → copy API key (gói miễn phí: 10 lượt/phút, 1.000 lượt/tháng). Dùng cho trang 🔥 Sản phẩm. Tool chỉ gửi key, từ khóa và mã sản phẩm cho ChoCode, không đụng tới cookie TikTok.</p></div>
    <div class="end"><button data-close>Đóng</button><button id="setSave" class="primary">Lưu</button></div>`);
  const persist = async () => {
    const json = { deepseekModel: d('#dsModel').value, claudeModel: d('#claudeModel').value, codexModel: d('#codexModel').value, voiceUrl: d('#vsUrl').value, closeStudio: d('#vsClose').checked ? 'on' : 'off' };
    if (d('#dsKey').value.trim()) json.deepseekKey = d('#dsKey').value;
    if (d('#vsKey').value.trim()) json.voiceKey = d('#vsKey').value;
    if (d('#ccKey').value.trim()) json.chocodeKey = d('#ccKey').value;
    json.museOwn = d('#museOwn').checked ? 'on' : '';
    if (d('#museProxy').value.trim()) json.museProxy = d('#museProxy').value;
    await api('/api/settings', { method: 'PUT', json });
  };
  const paintAcc = (a) => {
    for (const [key, name] of SERVICES) {
      const s = a[key] || { state: 'unknown', detail: '' };
      const blocked = key === 'chatgpt' && a.blockedUntil > Date.now();
      d(`#accDot-${key}`).className = `dot ${s.state}`;
      d(`#accTxt-${key}`).textContent = blocked ? `Hết lượt tạo ảnh, dùng lại lúc ${new Date(a.blockedUntil).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' })}` : s.state === 'ok' ? (key === 'deepseek' ? 'Đã có API key' : 'Đã đăng nhập') : s.state === 'out' ? (key === 'deepseek' ? 'Chưa có API key' : 'Chưa đăng nhập') : s.detail || 'Chưa kiểm tra';
    }
  };
  loadAccounts(false).then(paintAcc).catch(() => {});
  d('#museOwn').onchange = () => api('/api/settings', { method: 'PUT', json: { museOwn: d('#museOwn').checked ? 'on' : '' } }).catch((e) => toast(e.message, true));
  d('#museIp').onclick = () => busy(d('#museIp'), 'Đang kiểm tra…', async () => {
    d('#st-muse').textContent = '';
    await persist();
    const at = await api('/api/muse/location');
    d('#st-muse').textContent = `${at.ok ? '✅' : '⚠️'} Muse đang ra IP ${at.ip} (${at.country})${at.ok ? '' : ', chưa phải Hoa Kỳ / Canada'}`;
  });
  d('#museRegion').onclick = () => busy(d('#museRegion'), 'Đang mở…', async () => { await persist(); await api('/api/muse/open-region', { method: 'POST' }); });
  d('#museNoProxy').onclick = () => busy(d('#museNoProxy'), 'Đang bỏ…', async () => {
    await api('/api/settings', { method: 'PUT', json: { museProxy: '' } });
    d('#museProxy').value = '';
    d('#museProxy').placeholder = 'host:port hoặc host:port:tên:mậtkhẩu (để trống: không dùng)';
    d('#st-muse').textContent = 'Đã bỏ proxy';
  });
  d('#accCheck').onclick = () => busy(d('#accCheck'), 'Đang kiểm tra…', async () => paintAcc(await loadAccounts(true)));
  dialog.querySelectorAll('[data-acc-key]').forEach((button) => { button.onclick = () => { d('#dsKey').scrollIntoView({ block: 'center' }); d('#dsKey').focus(); }; });
  dialog.querySelectorAll('[data-acc-open]').forEach((button) => {
    button.onclick = () => busy(button, 'Đang mở…', async () => {
      await api(`/api/${button.dataset.accOpen}/open`, { method: 'POST' });
      toast('Đã mở cửa sổ. Đăng nhập xong thì bấm Kiểm tra tất cả.');
    });
  });
  d('#setSave').onclick = () => busy(d('#setSave'), 'Đang lưu…', async () => { await persist(); dialog.close(); voicesLoaded = false; toast('Đã lưu cài đặt'); });
  d('#dsTest').onclick = () => busy(d('#dsTest'), 'Đang thử…', async () => {
    await persist();
    const { models } = await api('/api/deepseek/models');
    d('#dsModels').replaceChildren(...models.map((m) => new Option(m)));
    if (!models.includes(d('#dsModel').value)) { d('#dsModel').value = models[0]; await persist(); }
    d('#st-ds').textContent = `✅ Key dùng được · model: ${models.join(', ')}`;
  });
  d('#vsTest').onclick = () => busy(d('#vsTest'), 'Đang thử…', async () => {
    await persist();
    d('#st-vs').textContent = '';
    const { voices, warning } = await api('/api/voices');
    d('#st-vs').textContent = warning || `✅ Đã kết nối · ${voices.length} giọng`;
    loadVoices();
  });
  dialog.querySelectorAll('[data-check]').forEach((button) => {
    button.onclick = () => busy(button, 'Đang kết nối…', async () => {
      const name = button.dataset.check;
      const out = d(`#st-${name}`);
      await persist();
      out.textContent = 'Đang gửi thử một câu ngắn…';
      const r = await api(`/api/cli/${name}/check`, { method: 'POST' });
      out.textContent = r.connected ? '✅ Đã kết nối' : r.installed ? `❌ Chưa dùng được (bấm Đăng nhập): ${r.detail}` : `❌ Chưa cài. Bấm "Cài đặt CLI" (lệnh: ${r.install})`;
      if (r.connected) { $('#provider').value = name; $('#provider').onchange(); }
    });
  });
  for (const action of ['login', 'install']) {
    dialog.querySelectorAll(`[data-${action}]`).forEach((button) => {
      button.onclick = () => busy(button, 'Đang mở…', () => openCli(button.dataset[action], action));
    });
  }
}
$('#openSettings').onclick = () => openSettings().catch((e) => toast(e.message, true));

/* ---------- Xuất video ---------- */
let exporting = false;
$('#openExport').onclick = () => {
  if (!state.project.clips.length) return toast('Dòng thời gian đang trống', true);
  if (state.project.media.some((m) => m.status === 'processing')) toast('Một số file vẫn đang xử lý, vẫn có thể xuất.');
  pause();
  openDialog(`<h2>Xuất video</h2><label>Độ phân giải</label>
    <select id="exRes"><option value="1080">1080p (nét nhất)</option><option value="720">720p (nhẹ, nhanh)</option></select>
    <progress id="exBar" max="100" value="0" hidden></progress><p id="exState" class="muted"></p>
    <div class="end"><button id="exFolder">📂 Mở thư mục</button><button id="exCancel" class="danger" hidden>Hủy</button><button data-close>Đóng</button><button id="exStart" class="primary">Bắt đầu xuất</button></div>
    <label class="check"><input type="checkbox" id="exAuto"> 📤 Tự động đăng lên kênh sau khi xuất (không tick thì chỉ lưu vào thư mục)</label>
    <div id="exAutoBox" hidden>
      <div id="exPost" class="box"></div>
      <div class="box"><h3>Chọn kênh đăng</h3><div id="exChannels"></div></div>
    </div>`);
  mountPost(d('#exPost'));
  d('#exChannels').append(channelPicker());
  channelsReady();
  d('#exAuto').checked = localStorage.getItem('exAutoPost') === '1';
  const showAuto = () => { d('#exAutoBox').hidden = !d('#exAuto').checked; localStorage.setItem('exAutoPost', d('#exAuto').checked ? '1' : '0'); };
  d('#exAuto').onchange = showAuto;
  showAuto();
  d('#exStart').disabled = exporting;
  d('#exCancel').hidden = !exporting;
  d('#exFolder').onclick = () => api('/api/open-exports', { method: 'POST' }).catch((e) => toast(e.message, true));
  d('#exCancel').onclick = () => api('/api/export', { method: 'DELETE' }).catch((e) => toast(e.message, true));
  d('#exStart').onclick = async () => {
    d('#exStart').disabled = true;
    d('#exState').textContent = 'Đang chuẩn bị…';
    try {
      await save();
      const height = Number(d('#exRes').value);
      const text = await uploadTextFrames((p) => { if (d('#exState')) d('#exState').textContent = `Đang vẽ chữ… ${p}%`; });
      const json = { height, text };
      if (d('#exAuto').checked) {
        const channels = pickedChannels();
        if (!channels.length) throw new Error('Hãy tick ít nhất một kênh để đăng, hoặc bỏ tick "Tự động đăng"');
        const p = state.project.post;
        const caption = p ? [p.description, p.hashtags].map((x) => String(x || '').trim()).filter(Boolean).join(String.fromCharCode(10, 10)) : '';
        if (!caption && !confirm('Chưa có tiêu đề, mô tả, hashtag (bấm "Gợi ý" ở trên). Vẫn đăng không kèm mô tả?')) { d('#exStart').disabled = false; d('#exState').textContent = ''; return; }
        Object.assign(json, { publish: channels, caption, title: String(p?.titles?.[0] || '') });
      }
      await api(`/api/projects/${state.project.id}/export`, { method: 'POST', json });
      exporting = true;
      if (d('#exCancel')) d('#exCancel').hidden = false;
    } catch (e) {
      toast(e.message, true);
      if (d('#exStart')) d('#exStart').disabled = false;
    }
  };
};

export function exportEvent(e) {
  exporting = e.state === 'running';
  if (e.state === 'done') toast(`Đã xuất xong: ${e.name}`);
  if (e.state === 'error') toast(e.error, true);
  if (!d('#exBar')) return;
  d('#exBar').hidden = false;
  d('#exStart').disabled = exporting;
  d('#exCancel').hidden = !exporting;
  if (exporting) {
    d('#exBar').value = e.percent;
    d('#exState').textContent = `${e.label}… ${e.percent}%`;
  } else if (e.state === 'done') {
    d('#exBar').value = 100;
    d('#exState').innerHTML = `✅ Xong (${esc(e.encoder)}): <a style="color:var(--accent)" href="/exports/${encodeURIComponent(e.name)}" target="_blank">${esc(e.name)}</a>`;
  } else {
    d('#exState').textContent = e.error;
  }
}

$('#autoDetach').checked = autoDetach();
$('#autoDetach').onchange = () => localStorage.setItem('autoDetach', $('#autoDetach').checked ? '1' : '0');
on('wave', async (media) => {
  if (media.wave || media.status !== 'ready') return;
  const projectId = state.project.id;
  try {
    const next = await api(`/api/projects/${projectId}/media/${media.id}/wave`, { method: 'POST' });
    if (state.project.id === projectId) putMedia(next);
  } catch (e) { toast(e.message, true); }
});

on('media', renderMedia);
on('project', () => { $('#script').value = state.project.script || ''; $('#voiceText').value = state.project.voiceText || ''; renderMedia(); });
