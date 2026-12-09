// Trang "Video AI theo chủ đề": chọn chủ đề kênh rồi AI hỗ trợ từ ý tưởng, kịch bản, giọng đọc, ảnh (ChatGPT chạy nền) tới dựng timeline.
// Máy chủ làm các bước nặng và lưu tiến độ trong dự án; trang này hiện tiến độ, cho sửa từng bước và dựng timeline.
import { $, state, hooks, on, emit, api, busy, toast, uid, defaults, snapFrame, commit, save, seek, formatTime, select } from './core.js';
import { pause, uploadTextFrames } from './preview.js';
import { subtitles } from './speech.js';
import { subStyle, editProjectStyle } from './substyle.js';
import { MOTIONS } from './motion.js';
import { loadVoices, SAMPLE } from './panels.js';
import { h, editTheme, editStyle, transitionOptions } from './autotheme.js';
import { learnStyle } from './stylelearn.js';
import { channelPicker, pickedChannels, postNow as postToChannels, channelsReady } from './tiktok.js';

const page = $('#autoPage');
const main = $('#auMain');
let themes = [];
let styles = []; // thư viện phong cách video
let theme = null; // chủ đề đang chọn
let jobs = []; // các video đã làm
let job = null; // video đang làm (bản máy chủ gửi về)
let ideas = [];
const ideaArea = new Map(); // ý -> mảng đời sống (thân, tâm, trí, gia đình...)
let areaFilter = ''; // mảng đang lọc, rỗng là hiện tất cả
let note = ''; // dòng báo kết quả bước vừa chạy
let exportState = null; // { percent, label, name, error }
const exportKind = () => (exportState?.name ? 'done' : exportState?.error ? 'error' : exportState ? 'run' : 'none');
let exportBar = null;
let exportText = null;
// Tiến độ xuất đổi liên tục: chỉ cập nhật thanh và dòng chữ, khi bước chuyển trạng thái mới vẽ lại cả thẻ.
function setExport(next) {
  const before = exportKind();
  exportState = next;
  if (before !== exportKind() || !exportBar?.isConnected) return renderRest();
  if (exportBar) exportBar.value = next.percent || 0;
  if (exportText) exportText.textContent = next.label || '';
}
let gptTimer = null;
const showWindow = () => localStorage.getItem('auShowGpt') === '1';
const threadCount = () => Math.min(6, Math.max(1, Number(localStorage.getItem('auThreads')) || 1));

const running = () => !!job?.run;
const total = () => job?.scenes.length || 0;
const count = (key) => job?.scenes.filter((s) => s[key]).length || 0;
const provider = () => $('#provider').value;
const mediaSrc = (file) => `/media/${job.projectId}/${file}`;
const seconds = (n) => (n >= 60 ? `${Math.floor(n / 60)} phút ${Math.round(n % 60)} giây` : `${Math.round(n)} giây`);
const status = (node, text, cls) => { node.textContent = text; node.className = cls || 'muted'; };

/* ---------- Tải dữ liệu và chọn chủ đề / video ---------- */
async function loadThemes(keep) {
  themes = await api('/api/themes');
  const wanted = keep || localStorage.getItem('auTheme');
  theme = themes.find((t) => t.id === wanted) || themes[0] || null;
  $('#auTheme').replaceChildren(...themes.map((t) => new Option(t.name, t.id)));
  if (theme) $('#auTheme').value = theme.id;
}

async function loadStyles() {
  styles = await api('/api/styles').catch(() => styles);
}

async function loadJobs() {
  jobs = await api('/api/auto');
  // Nhóm hàng loạt đã lưu: bỏ video không còn, bổ sung dự án chứa nó.
  batch.items = batch.items.filter((i) => jobs.some((j) => j.projectId === i.projectId));
  for (const i of batch.items) i.groupId ||= jobs.find((j) => j.projectId === i.projectId)?.groupId;
  renderList();
}

// Dự án hiện tại: video đang mở thuộc dự án nào thì dùng dự án đó; chưa mở video thì dự án đang mở ở trình dựng là nơi chứa video mới.
// Video đang mở thuộc nhóm nào thì lấy nhóm đó (kể cả khi chưa mở video mà trình dựng đang ở một video); không thì chính dự án đang mở.
const currentGroup = () => job?.groupId || jobs.find((j) => j.projectId === state.project?.id)?.groupId || state.project?.id || '';

// Kiểu chữ phụ đề riêng của dự án (null = dùng kiểu đang chỉnh ở tab Giọng nói). Tải lại mỗi khi sang dự án khác.
let groupSub = null;
let groupTheme = ''; // chủ đề kênh riêng của dự án
let groupLoaded = '';
async function loadGroup(group) {
  groupLoaded = group;
  const g = group ? await api(`/api/auto-groups/${group}`).catch(() => ({ sub: null })) : { sub: null };
  groupSub = g.sub;
  groupTheme = g.themeId || '';
}
const groupJobs = () => jobs.filter((j) => j.groupId === currentGroup());
// Mỗi dự án có một chủ đề kênh riêng: lấy theo dự án đã lưu, chưa lưu thì theo video đầu tiên của dự án. Đã có video làm dở thì không đổi chủ đề được.
function applyGroupTheme() {
  const mine = groupJobs();
  const id = groupTheme || mine[0]?.themeId;
  const found = id && themes.find((t) => t.id === id);
  let changed = false;
  if (found && found.id !== theme?.id) { theme = found; changed = true; }
  if (theme) $('#auTheme').value = theme.id;
  const locked = mine.some((j) => j.scenes > 0);
  $('#auTheme').disabled = locked;
  $('#auTheme').title = locked ? 'Dự án này đã có video theo chủ đề kênh này. Muốn dùng chủ đề khác hãy tạo dự án mới.' : 'Chủ đề kênh của dự án này';
  return changed;
}
const saveGroupSub = async (sub) => {
  groupSub = (await api(`/api/auto-groups/${currentGroup()}`, { method: 'PUT', json: { sub } })).sub;
  renderRest();
};

function subtitleBox() {
  const open = h('button', { textContent: '🅰 Thiết lập phụ đề chữ', title: 'Mở khung chỉnh font, cỡ chữ, màu, viền... ở bên phải, xem trước trên ảnh mẫu' });
  open.onclick = async () => {
    const base = groupSub || subStyle();
    const style = styleOf();
    const first = job.scenes[0];
    const image = style?.refs[0] ? `/api/styles/${style.id}/ref/${style.refs[0]}` : first?.imageFile ? mediaSrc(first.imageFile) : null;
    const result = await editProjectStyle({ look: base.look, perLine: base.perLine, image, text: first?.text.split(/\s+/).slice(0, 14).join(' ') });
    if (!result) return;
    await saveGroupSub({ look: result.look, font: result.look.font, size: result.look.size, perLine: result.perLine });
    toast(job.built ? 'Đã lưu kiểu phụ đề cho dự án. Video đã dựng thì bấm "Dựng lại timeline" (bước 5) để áp dụng; video mới tự dùng kiểu này.' : 'Đã lưu kiểu phụ đề. Mọi video trong dự án sẽ dùng kiểu này.');
  };
  const clear = h('button', { className: 'ghost', textContent: 'Bỏ', title: 'Dự án không đặt riêng, dùng kiểu đang chỉnh ở tab Giọng nói', hidden: !groupSub });
  clear.onclick = () => saveGroupSub(null).catch((e) => toast(e.message, true));
  return h('div', {},
    h('label', { textContent: 'Chữ phụ đề của dự án (mọi video trong dự án dùng chung)' }),
    h('div', { className: 'row' }, open, clear, h('span', { className: 'muted', textContent: groupSub ? `Đang dùng: ${groupSub.look.font || 'font mặc định'}, cỡ ${groupSub.look.size}` : 'Chưa đặt riêng: dùng kiểu phụ đề ở tab Giọng nói' })));
}

function renderList() {
  const mine = jobs.filter((j) => j.groupId === currentGroup());
  const start = h('button', { className: 'primary', textContent: '＋ Video mới', disabled: !theme });
  start.onclick = () => busy(start, 'Đang tạo…', async () => {
    const fresh = await api('/api/auto', { method: 'POST', json: { themeId: theme.id, topic: '', groupId: currentGroup() } });
    picked.clear(); // video mới là mới hoàn toàn: không mang ý tưởng, thiết lập hay nội dung của video trước sang
    await hooks.refreshProjects();
    await openJob(fresh.projectId);
    await loadJobs();
  });
  const inBatch = new Set(batch.items.map((i) => i.projectId));
  const rest = mine.filter((j) => !inBatch.has(j.projectId));
  const row = (j) => h('button', { className: j.projectId === job?.projectId ? 'on' : '', onclick: () => openJob(j.projectId).then(renderList, (e) => toast(e.message, true)) },
    h('b', { textContent: j.title || j.topic || 'Video chưa đặt tên' }),
    h('small', { textContent: j.scenes ? `${j.scenes} cảnh · 🎙 ${j.voices} · 🖼 ${j.images}${j.built ? ' · đã dựng' : ''}` : 'Chưa có kịch bản' }));
  $('#auList').replaceChildren(h('div', { className: 'auListHead', textContent: `Video trong dự án (${mine.length})` }), start, batchGroup(), ...rest.map(row));
  if (!mine.length && !batch.items.length) $('#auList').append(h('p', { className: 'muted', textContent: 'Dự án này chưa có video nào. Bấm "Video mới" để bắt đầu.' }));
}

async function openJob(projectId) {
  pause();
  job = await api(`/api/auto/${projectId}`);
  ideas = [];
  note = '';
  exportState = null;
  localStorage.setItem('auJob', projectId);
  if (job.themeId !== theme?.id && themes.some((t) => t.id === job.themeId)) {
    theme = themes.find((t) => t.id === job.themeId);
    $('#auTheme').value = theme.id;
    localStorage.setItem('auTheme', theme.id);
  }
  if (state.project?.id !== projectId) await hooks.openProject(projectId);
  renderAll();
}

/* ---------- Chạy một bước trên máy chủ rồi đợi nó xong ---------- */
const waiting = new Map(); // `${dự án}:${bước}` -> { resolve, reject }

function stepFor(id, kind, url, json) {
  return new Promise((resolve, reject) => {
    const key = `${id}:${kind}`;
    waiting.set(key, { resolve, reject });
    api(url, { method: 'POST', json }).then((view) => { if (job?.projectId === id) { job = view; renderAll(); } }, (e) => { waiting.delete(key); reject(e); });
  });
}
const step = (kind, url, json) => stepFor(job.projectId, kind, url, json);

const sameScenes = (a, b) => a.length === b.length && a.every((s, i) => s.id === b[i].id);

on('auto', (e) => {
  const item = batch.items.find((i) => i.status === 'run' && i.projectId === e.projectId);
  if (item && e.job?.run) { item.label = e.job.run.label; drawBatch(); }
  const mine = job && e.projectId === job.projectId;
  if (mine && e.job) {
    const rebuild = !sameScenes(job.scenes, e.job.scenes);
    job = e.job;
    if (rebuild) renderAll(); else renderRest();
  }
  const key = `${e.projectId}:${e.done || e.failed}`;
  const w = waiting.get(key);
  if (!w || !(e.done || e.failed)) return;
  waiting.delete(key);
  if (e.failed) w.reject(new Error(e.error)); else w.resolve(e);
});

// Gõ xong ở ô nào thì lưu ngay, để mọi bước chạy sau luôn dùng bản mới nhất.
async function saveJob(patch) {
  job = await api(`/api/auto/${job.projectId}`, { method: 'PUT', json: patch });
  renderRest();
}
const sceneData = () => job.scenes.map(({ id, text, visual, characters }) => ({ id, text, visual, characters }));

/* ---------- Thẻ 1: thiết lập video ---------- */
const styleOf = () => styles.find((x) => x.id === job.styleId) || null;

function setupCard() {
  const locked = running();
  // Đổi khung hình hoặc phong cách thì ảnh đã vẽ không còn đúng: hỏi trước rồi máy chủ bỏ ảnh cũ.
  const change = async (patch, undo) => {
    if (count('image') && !confirm('Đổi thiết lập này thì ảnh đã vẽ của video phải vẽ lại từ đầu (ảnh cũ bị bỏ). Tiếp tục?')) return undo();
    await saveJob(patch);
    renderAll();
  };
  const ratio = h('select', { disabled: locked }, new Option('Dọc 9:16 (TikTok, Shorts, Reels)', '9:16'), new Option('Ngang 16:9 (YouTube)', '16:9'), new Option('Vuông 1:1', '1:1'));
  ratio.value = job.ratio;
  ratio.onchange = () => change({ ratio: ratio.value }, () => { ratio.value = job.ratio; });
  const length = h('input', { type: 'number', min: 10, max: 900, value: job.seconds, disabled: locked, title: 'Thời lượng cả video, tính bằng giây (lời đọc và các khoảng lặng giữa cảnh nằm trong đó)' });
  length.onchange = () => saveJob({ seconds: Number(length.value) });
  const per = h('input', { type: 'number', min: 2, max: 30, value: job.perScene, disabled: locked, title: 'Ảnh đổi theo nội dung kịch bản, nhưng không ảnh nào hiện quá chừng này giây' });
  per.onchange = () => saveJob({ perScene: Number(per.value) });
  const style = h('select', { disabled: locked }, new Option('Không dùng phong cách có sẵn', ''), ...styles.map((x) => new Option(x.name, x.id)));
  style.value = job.styleId;
  style.onchange = () => change({ styleId: style.value }, () => { style.value = job.styleId; });
  const edit = h('button', { textContent: '✎ Sửa phong cách', disabled: locked || !styleOf() });
  edit.onclick = async () => {
    const saved = await editStyle(styleOf());
    await loadStyles();
    renderRest();
    if (saved && saved !== 'deleted' && count('image')) toast('Phong cách đã đổi. Bấm ↻ để vẽ lại cảnh nào muốn theo phong cách mới.');
  };
  const add = h('button', { textContent: '＋ Phong cách mới', disabled: locked });
  add.onclick = () => busy(add, 'Đang tạo…', async () => {
    const fresh = await api('/api/styles', { method: 'POST', json: { name: 'Phong cách mới' } });
    await loadStyles();
    const saved = await editStyle(fresh);
    await loadStyles();
    if (saved && saved !== 'deleted') await saveJob({ styleId: saved.id });
    else if (saved === 'deleted' && job.styleId === fresh.id) await saveJob({ styleId: '' });
    renderAll();
  });
  // Học từ video mẫu của người dùng, xem lại rồi dùng luôn; nhịp cắt cảnh của mẫu đổi thành thời lượng mỗi cảnh.
  const learn = h('button', { textContent: '🎞 Học từ video mẫu', disabled: locked, title: 'Tải video mẫu lên, AI phân tích rồi lưu thành phong cách' });
  learn.onclick = async () => {
    const fresh = await learnStyle();
    if (!fresh) return;
    await loadStyles();
    const saved = await editStyle(fresh);
    await loadStyles();
    if (saved && saved !== 'deleted') await saveJob({ styleId: saved.id, ...(saved.shot >= 2 ? { perScene: Math.min(30, Math.round(saved.shot)) } : {}) });
    renderAll();
  };
  const kind = h('select', { disabled: locked }, new Option('Video tĩnh: ảnh + chữ + giọng đọc', 'static'), new Option('Video động: Flow tạo clip chuyển động và tự nói', 'motion'));
  kind.value = job.kind === 'motion' ? 'motion' : 'static';
  kind.onchange = () => { pendingVoice = null; saveJob({ kind: kind.value }).then(renderAll); };
  const isMotion = job.kind === 'motion';
  // Nhân vật chính của video: xuất hiện ở mọi cảnh (và là người trong clip Flow).
  const cast = (theme?.characters || []).filter((c) => c.refs?.length || c.look);
  const lead = h('select', { disabled: locked }, ...cast.map((c) => new Option(c.name, c.name)));
  lead.value = cast.some((c) => c.name === job.lead) ? job.lead : (cast[0]?.name || '');
  lead.onchange = () => {
    if (count('image') && !confirm('Đổi nhân vật chính thì ảnh/clip đã tạo của video này bị bỏ để làm lại với nhân vật mới. Tiếp tục?')) { lead.value = cast.some((c) => c.name === job.lead) ? job.lead : (cast[0]?.name || ''); return; }
    const mine = cast.find((c) => c.name === lead.value);
    pendingVoice = null;
    saveJob({ lead: lead.value, ...(mine?.voiceId ? { voiceId: mine.voiceId } : {}) }).then(renderAll);
  };
  // Giọng của nhân vật chính: chọn và nghe thử ngay ở đây; lưu vào nhân vật của chủ đề để lần sau chọn nhân vật là có giọng đó.
  if (!$('#voiceSelect').options.length) loadVoices().then(renderRest);
  const leadChar = cast.find((c) => c.name === lead.value);
  const voiceNow = leadChar?.voiceId || job.voiceId || '';
  const voicePick = h('select', { disabled: locked }, ...[...$('#voiceSelect').querySelectorAll('option')].map((o) => new Option(o.textContent, o.value)));
  voicePick.value = voiceNow;
  const voicePlay = h('button', { className: 'auVoicePlay', textContent: rowPlaying === voiceNow ? '■' : '▶', title: 'Nghe thử giọng này', onclick: () => playRow(voicePick.value, job.voiceSpeed || 1) });
  voicePlay.dataset.id = voiceNow;
  voicePick.onchange = async () => {
    if (voicePick.value === voiceNow) return;
    if (count('voice') && !confirm('Đổi giọng thì giọng đã tạo của video này bị bỏ để đọc lại. Tiếp tục?')) { voicePick.value = voiceNow; return; }
    stopRow();
    try {
      if (leadChar) {
        await api('/api/themes', { method: 'POST', json: { ...theme, areas: undefined, characters: theme.characters.map((c) => (c.name === leadChar.name ? { ...c, voiceId: voicePick.value } : c)) } });
        await loadThemes(theme.id);
      }
      pendingVoice = null;
      await saveJob({ voiceId: voicePick.value });
    } catch (e) { toast(e.message, true); }
  };
  voicePick.addEventListener('change', () => { voicePlay.dataset.id = voicePick.value; });
  const leadRef = cast.find((c) => c.name === lead.value)?.refs?.[0];
  const current = styleOf();
  const thumbs = current?.refs.length ? h('div', { className: 'auRefs' }, ...current.refs.map((f) => h('div', { className: 'ref' }, h('img', { src: `/api/styles/${current.id}/ref/${f}`, alt: '' })))) : null;
  return h('div', { className: 'auCard' },
    h('h3', {}, h('i', { textContent: '1' }), 'Thiết lập video'),
    h('div', { className: 'row' },
      h('div', { className: 'grow' }, h('label', { textContent: 'Khung hình' }), ratio),
      h('div', { className: 'grow' }, h('label', { textContent: 'Thời lượng video (giây)' }), length),
      h('div', { className: 'grow' }, h('label', { textContent: 'Một ảnh hiện tối đa (giây)' }), per)),
    h('label', { textContent: 'Kiểu video' }), kind,
    h('label', { textContent: 'Phong cách video' }),
    h('div', { className: 'row' }, h('div', { className: 'grow' }, style), edit, add, learn),
    thumbs,
    cast.length > 1 && h('label', { textContent: 'Nhân vật chính (nam / nữ)' }),
    cast.length > 1 && h('div', { className: 'row' }, h('div', { className: 'grow' }, lead), leadRef && h('div', { className: 'auRefs' }, h('div', { className: 'ref' }, h('img', { src: `/api/themes/${theme.id}/ref/${leadRef}`, alt: '' })))),
    !isMotion && h('label', { textContent: leadChar ? `Giọng của ${leadChar.name}` : 'Giọng đọc' }),
    !isMotion && h('div', { className: 'row' }, h('div', { className: 'grow' }, voicePick), voicePlay),
    buildOptions(),
    topicsBox(),
    subtitleBox());
}

// Chủ đề ý tưởng của người dùng: AI chỉ gợi ý trong các chủ đề này.
function topicsBox() {
  const save = async (areas) => {
    try { await api('/api/themes', { method: 'POST', json: { ...theme, areas } }); await loadThemes(theme.id); renderAll(); } catch (e) { toast(e.message, true); }
  };
  const list = theme.areas || [];
  const input = h('input', { placeholder: 'VD: Giấc ngủ, Tha thứ, Dạy con...' });
  const add = () => {
    const name = input.value.trim();
    if (!name) return;
    if (list.some((a) => a.name.toLowerCase() === name.toLowerCase())) { toast('Chủ đề này đã có', true); return; }
    save([...list, { name, subs: [name] }]);
  };
  input.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } };
  return h('div', {},
    h('label', { textContent: 'Chủ đề ý tưởng (AI gợi ý theo các chủ đề này)' }),
    h('div', { className: 'auChips' }, ...list.map((a, i) => h('button', { className: 'auChip', title: 'Bấm để xóa chủ đề này', textContent: a.name + ' ✕', onclick: () => save(list.filter((_, j) => j !== i)) }))),
    h('div', { className: 'row' }, h('div', { className: 'grow' }, input), h('button', { textContent: '＋ Thêm', onclick: add })));
}

/* ---------- Thẻ 2: ý tưởng và kịch bản ---------- */
const shownIdeas = () => (areaFilter && ideas.some((i) => ideaArea.get(i) === areaFilter) ? ideas.filter((i) => ideaArea.get(i) === areaFilter) : ideas);
// Các thẻ mảng ở trên danh sách ý: bấm một thẻ để chỉ xem các ý thuộc mảng đó.
function areaChips() {
  const areas = [...new Set(ideas.map((i) => ideaArea.get(i)).filter(Boolean))];
  if (!areas.length) return '';
  const active = areas.includes(areaFilter) ? areaFilter : '';
  const chip = (name, label, count) => h('button', { className: `auChip${active === name ? ' on' : ''}`, textContent: `${label} · ${count}`, onclick: () => { areaFilter = name; renderIdeas(); } });
  return h('div', { className: 'auChips' },
    chip('', 'Tất cả', ideas.length),
    ...areas.map((a) => chip(a, a.split(' (')[0], ideas.filter((i) => ideaArea.get(i) === a).length)));
}

// Video đã có kịch bản thì ý vừa chọn chỉ nằm trong ô chủ đề (chưa lưu) cho tới khi bấm Viết lại.
let draft = null; // { projectId, text }
function chooseTopic(text) {
  if (job.scenes.length) draft = { projectId: job.projectId, text };
  else { job.topic = text; saveJob({ topic: text }); }
}
const topicNow = () => (draft?.projectId === job.projectId ? draft.text : job.topic || '');
// Thẻ ý tưởng không nằm trong renderRest nên phải tự vẽ lại khi lọc mảng hoặc tick ý.
function renderIdeas() {
  const fresh = ideaCard();
  cards.idea.replaceWith(fresh);
  cards.idea = fresh;
  renderRest();
}
// Tick ý nào thì lấy ý đó làm chủ đề; bỏ tick ý đang dùng thì chuyển sang ý còn tick.
function pick(idea, on) {
  if (on) { picked.add(idea); chooseTopic(idea); }
  else { picked.delete(idea); if (topicNow() === idea) chooseTopic([...picked].at(-1) || ''); }
  renderIdeas();
}

function ideaCard() {
  const topic = h('input', { value: topicNow(), placeholder: 'Nhập chủ đề video, VD: Buông bỏ chấp niệm để lòng nhẹ nhàng' });
  topic.onchange = () => chooseTopic(topic.value);
  const noTopics = !(theme.areas || []).length;
  const suggest = h('button', { textContent: '💡 Gợi ý ý tưởng', disabled: noTopics, title: noTopics ? 'Thêm chủ đề ý tưởng ở bước 1 Thiết lập trước' : '' });
  suggest.onclick = () => busy(suggest, 'AI đang nghĩ…', async () => {
    const done = jobs.filter((j) => j.groupId === currentGroup() && j.themeId === theme.id).map((j) => j.topic).filter(Boolean);
    const key = `auSeen:${currentGroup()}:${theme.id}`;
    let seen = [];
    try { seen = JSON.parse(localStorage.getItem(key) || '[]'); } catch { /* bỏ qua */ }
    const got = (await api(`/api/themes/${theme.id}/ideas`, { method: 'POST', json: { avoid: [...done, ...seen, ...ideas], provider: provider() } })).ideas;
    const fresh = got.map((g) => (typeof g === 'string' ? g : g.text));
    got.forEach((g) => { if (g.area) ideaArea.set(g.text, g.area); });
    localStorage.setItem(key, JSON.stringify([...seen, ...fresh].slice(-120)));
    ideas = [...new Set([...picked, ...fresh])];
    renderCards();
  });
  const write = h('button', { className: 'primary', textContent: job.scenes.length ? '✍ Viết lại kịch bản (xóa giọng và ảnh cũ)' : '✍ Viết kịch bản và chia cảnh', disabled: running() });
  write.onclick = () => runScript(topic.value.trim() || [...picked][0] || '', job.seconds).then(() => { draft = null; }).catch((e) => toast(e.message, true));
  return h('div', { className: 'auCard' },
    h('h3', {}, 'Kịch bản', h('span', { className: 'grow' }), h('small', { className: 'muted', textContent: `${seconds(job.seconds)} · ${job.ratio}` })),
    h('div', { className: 'row' }, h('div', { className: 'grow' }, topic), suggest),
    noTopics && h('small', { className: 'muted', textContent: 'Thêm chủ đề ý tưởng ở bước 1 để dùng gợi ý' }),
    ideas.length && h('div', { className: 'auPick' }, areaChips(),
      ...shownIdeas().map((idea) => h('div', { className: 'auPickRow' },
        h('label', { className: 'check' }, h('input', { type: 'checkbox', checked: picked.has(idea), onchange() { pick(idea, this.checked); } }), idea, !areaFilter && ideaArea.get(idea) && h('small', { className: 'auTag', textContent: ideaArea.get(idea).split(' (')[0] })),
        h('button', { className: 'ghost', textContent: 'Dùng', onclick: () => { chooseTopic(idea); renderIdeas(); } }))),
      h('div', { className: 'row' },
        h('button', { textContent: areaFilter ? `Tick cả mảng ${areaFilter.split(' (')[0]}` : 'Tick tất cả', onclick: () => { shownIdeas().forEach((i) => picked.add(i)); if (!topicNow().trim()) chooseTopic(shownIdeas()[0]); renderIdeas(); } }),
        h('button', { textContent: 'Bỏ tick', onclick: () => { if (picked.has(topicNow())) chooseTopic(''); picked.clear(); renderIdeas(); } }),
        h('span', { className: 'grow' }))),
    h('div', { className: 'row' }, write, running() && job.run.kind === 'script' && h('span', { className: 'auRun auBusy', textContent: job.run.label })));
}

async function runScript(topic, secondsWanted) {
  if (!topic.trim()) throw new Error('Hãy nhập chủ đề cho video');
  if (job.scenes.length && !confirm('Viết lại sẽ xóa kịch bản, giọng đọc và ảnh đã tạo của video này. Tiếp tục?')) return;
  await save();
  const result = await step('script', `/api/auto/${job.projectId}/script`, { topic, seconds: secondsWanted, provider: provider() });
  note = result.guessed ? 'AI chưa chia cảnh được nên cảnh được chia đều: hãy xem lại phần "Mô tả ảnh" của từng cảnh.' : '';
  await loadJobs();
  renderAll();
}

/* ---------- Thẻ 2: sửa cảnh ---------- */
function sceneCard() {
  const names = (theme?.characters || []).map((c) => c.name);
  const list = h('div', { className: 'auGrid1', style: 'display:flex;flex-direction:column;gap:8px' });
  const draw = () => list.replaceChildren(...job.scenes.map((s, i) => {
    const text = h('textarea', { rows: 3, value: s.text, disabled: running() });
    const visual = h('textarea', { rows: 3, value: s.visual, placeholder: 'Mô tả bức ảnh cho cảnh này (nên viết tiếng Anh)', disabled: running() });
    const commitScene = () => { s.text = text.value; s.visual = visual.value; return saveJob({ scenes: sceneData() }); };
    text.onchange = commitScene;
    visual.onchange = commitScene;
    const who = h('span', { className: 'who' }, ...names.map((n) => h('button', {
      type: 'button', textContent: n, className: s.characters.includes(n) ? 'on' : '', disabled: running(),
      onclick() { s.characters = s.characters.includes(n) ? s.characters.filter((x) => x !== n) : [...s.characters, n]; this.classList.toggle('on'); saveJob({ scenes: sceneData() }); },
    })));
    const remove = h('button', { className: 'ghost', textContent: '🗑', title: 'Xóa cảnh này', disabled: running() || job.scenes.length < 2 });
    remove.onclick = async () => { job.scenes.splice(i, 1); await saveJob({ scenes: sceneData() }); renderAll(); };
    const addAfter = h('button', { className: 'ghost', textContent: '＋ Cảnh', title: 'Thêm cảnh trống sau cảnh này', disabled: running() });
    addAfter.onclick = async () => { job.scenes.splice(i + 1, 0, { id: '', text: 'Nội dung mới.', visual: '', characters: [] }); await saveJob({ scenes: sceneData() }); renderAll(); };
    return h('div', { className: 'auScene' },
      h('header', {}, h('b', { textContent: `Cảnh ${i + 1}` }), who, h('span', { className: 'grow' }),
        h('span', { className: 'muted', textContent: s.voice ? formatTime(s.duration) : '' }), addAfter, remove),
      h('div', {}, h('label', { textContent: 'Lời đọc' }), text),
      h('div', {}, h('label', { textContent: 'Mô tả ảnh' }), visual));
  }));
  draw();
  const title = h('input', { value: job.title || '', placeholder: 'Tên video' });
  title.onchange = () => saveJob({ title: title.value });
  return h('div', { className: 'auCard' },
    h('h3', {}, 'Các cảnh', h('span', { className: 'grow' }),
      h('span', { className: 'muted', textContent: job.scenes.length ? `${job.scenes.length} cảnh` : '' })),
    note && h('p', { className: 'auErr', textContent: note }),
    job.scenes.length ? [h('label', { textContent: 'Tên video' }), title, list,
      null]
      : h('p', { className: 'muted', textContent: 'Chưa có kịch bản. Nhập chủ đề ở bước 2 rồi bấm Viết kịch bản.' }));
}

/* ---------- Thẻ 4: giọng đọc ---------- */
// Giọng và tốc độ đang chọn nhưng chưa áp dụng: cho nghe thử đoạn đầu rồi mới đổi cho cả video.
let pendingVoice = null; // { projectId, voiceId, speed }
let sample = null; // đoạn nghe thử đang phát
const stopSample = () => { if (sample) { sample.pause(); sample = null; } };
// Nghe thử từng giọng trong danh sách bằng câu mẫu cố định (giọng Việt đã đọc sẵn nên bấm là nghe ngay).
const rowAudio = new Audio();
let rowPlaying = ''; // id giọng đang phát hoặc đang chuẩn bị
let rowTurn = 0;
const stopRow = () => { rowTurn++; rowPlaying = ''; rowAudio.pause(); };
// Chỉ đổi chữ của các nút ▶, không vẽ lại cả thẻ để danh sách đứng yên, không nhảy về đầu.
const syncRows = () => document.querySelectorAll('.auVoicePlay').forEach((b) => { const on = b.dataset.id === rowPlaying; b.textContent = on ? '■' : '▶'; b.title = on ? 'Dừng' : 'Nghe thử giọng này'; });
rowAudio.onended = () => { rowPlaying = ''; syncRows(); };
let voiceScroll = 0;
let voiceGender = '', voiceRegion = ''; // bộ lọc giọng: Nam/Nữ, Bắc/Trung/Nam
const VOICE_NOTES = { 'vn:Thiền Tâm Đức': 'hợp chủ đề Phật pháp' };
async function playRow(id, speed) {
  const same = rowPlaying === id;
  stopRow();
  if (same) return syncRows();
  stopSample();
  const turn = rowTurn;
  rowPlaying = id;
  syncRows();
  try {
    const blob = await api('/api/voices/preview', { method: 'POST', json: { text: SAMPLE, voiceId: id }, raw: true });
    if (turn !== rowTurn) return;
    URL.revokeObjectURL(rowAudio.src);
    rowAudio.src = URL.createObjectURL(blob);
    rowAudio.defaultPlaybackRate = rowAudio.playbackRate = speed;
    await rowAudio.play();
  } catch (e) {
    if (turn === rowTurn) { rowPlaying = ''; syncRows(); toast(e.message, true); }
  }
}

function voiceCard() {
  if (pendingVoice?.projectId !== job.projectId) pendingVoice = { projectId: job.projectId, voiceId: job.voiceId, speed: job.voiceSpeed };
  const want = pendingVoice;
  const changed = want.voiceId !== job.voiceId || want.speed !== job.voiceSpeed;
  // Danh sách giọng, mỗi giọng có nút ▶ nghe thử ngay bên cạnh; bấm vào tên để chọn giọng.
  const parts = (o) => o.text.split(' · ');
  const fits = (o) => (!voiceGender || parts(o)[1] === voiceGender) && (!voiceRegion || parts(o)[2] === `miền ${voiceRegion}`);
  const row = (o) => fits(o) && h('div', { className: 'auVoice' + (o.value === want.voiceId ? ' on' : '') },
    h('button', { className: 'auVoiceName', textContent: (o.value === want.voiceId ? '● ' : '○ ') + o.text + (VOICE_NOTES[o.value] ? ` · ⭐ ${VOICE_NOTES[o.value]}` : ''), disabled: running(), onclick: () => { want.voiceId = o.value; renderRest(); } }),
    h('button', { className: 'auVoicePlay', textContent: rowPlaying === o.value ? '■' : '▶', title: rowPlaying === o.value ? 'Dừng' : 'Nghe thử giọng này', onclick: () => playRow(o.value, want.speed) }));
  const sel = h('div', { className: 'auVoices' }, ...[...$('#voiceSelect').children].map((n) => (n.tagName === 'OPTGROUP'
    ? h('div', { className: 'auVoiceGroup' }, h('small', { className: 'muted', textContent: n.label }), ...[...n.children].map(row))
    : row(n))));
  sel.onscroll = () => { voiceScroll = sel.scrollTop; };
  requestAnimationFrame(() => { sel.scrollTop = voiceScroll; });
  const chips = (label, list, cur, set) => h('div', { className: 'row' }, h('small', { className: 'muted', textContent: label }),
    ...list.map(([text, value]) => h('button', { className: 'ghost' + (cur === value ? ' on' : ''), textContent: text, onclick: () => { set(value); renderRest(); } })));
  const filters = h('div', { className: 'auVoiceFilter' },
    chips('Giới tính', [['Tất cả', ''], ['Nữ', 'Nữ'], ['Nam', 'Nam']], voiceGender, (v) => { voiceGender = v; }),
    chips('Miền', [['Tất cả', ''], ['Bắc', 'Bắc'], ['Trung', 'Trung'], ['Nam', 'Nam']], voiceRegion, (v) => { voiceRegion = v; }));
  const speed = h('input', { type: 'range', min: 0.7, max: 2, step: 0.05, value: want.speed, disabled: running() });
  const speedText = h('b', { textContent: `${want.speed}x` });
  speed.oninput = () => { speedText.textContent = `${Number(speed.value)}x`; };
  speed.onchange = () => { want.speed = Number(speed.value); rowAudio.playbackRate = want.speed; renderRest(); };

  // Nghe thử khoảng hai câu đầu của kịch bản bằng đúng giọng và tốc độ đang chọn, không lưu gì vào video.
  const first = job.scenes[0]?.text || '';
  const excerpt = first.split(/(?<=[.!?…])\s+/).slice(0, 2).join(' ').slice(0, 240) || first.slice(0, 240);
  const play = h('button', { textContent: '▶ Nghe thử đoạn đầu', disabled: running() || !excerpt });
  play.onclick = () => busy(play, 'Đang đọc thử…', async () => {
    stopSample(); stopRow();
    const draft = await api('/api/narrate', { method: 'POST', json: { text: excerpt, voiceId: want.voiceId || undefined, speed: want.speed } });
    sample = new Audio(`/api/narrate/${draft.id}/audio`);
    sample.onended = () => { sample = null; };
    await sample.play();
  }).catch((e) => toast(e.message, true));
  const stop = h('button', { textContent: '■', title: 'Dừng nghe thử', onclick: stopSample });

  const apply = h('button', { className: changed ? 'primary' : '', textContent: changed ? '✓ Dùng giọng này cho cả video' : 'Giọng và tốc độ đang dùng', disabled: running() || !changed || !total() });
  apply.onclick = () => applyVoice(want).catch((e) => toast(e.message, true));
  const make = h('button', { className: 'primary', textContent: count('voice') < total() ? `🎙 Tạo giọng (${total() - count('voice')} cảnh còn thiếu)` : '✓ Đã có giọng cho mọi cảnh', disabled: running() || !total() || count('voice') === total() || changed });
  make.onclick = () => runVoices().catch((e) => toast(e.message, true));
  const length = job.scenes.reduce((t, s) => t + (s.duration || 0), 0);
  return h('div', { className: 'auCard' },
    h('h3', {}, h('i', { className: count('voice') === total() && total() ? '' : 'wait', textContent: '3' }), 'Giọng đọc', h('span', { className: 'grow' }),
      h('span', { className: 'muted', textContent: total() ? `${count('voice')}/${total()} cảnh${length ? ` · ${seconds(length)}` : ''}` : '' })),
    h('label', { textContent: 'Giọng' }), filters, sel,
    h('label', {}, 'Tốc độ đọc ', speedText), speed,
    h('div', { className: 'row' }, play, stop, apply),
    h('div', { className: 'row' }, make, running() && job.run.kind === 'voice' && h('span', { className: 'auRun auBusy', textContent: job.run.label })));
}

// Đổi giọng cho cả video: đọc lại mọi cảnh, nếu đã dựng timeline thì dựng lại cho khớp thời lượng giọng mới.
async function applyVoice(want) {
  stopSample();
  const rebuild = job.built;
  const warn = rebuild
    ? 'Đổi giọng thì mọi cảnh được đọc lại và timeline phải dựng lại cho khớp (phần bạn đã chỉnh tay trên timeline sẽ mất, Ctrl+Z hoàn tác được). Kịch bản và ảnh giữ nguyên. Tiếp tục?'
    : 'Đổi giọng thì giọng của mọi cảnh được đọc lại. Kịch bản và ảnh giữ nguyên. Tiếp tục?';
  if (count('voice') && !confirm(warn)) return;
  await saveJob({ voiceId: want.voiceId, voiceSpeed: want.speed });
  pendingVoice = null;
  await runVoices();
  if (rebuild && count('voice') === total()) await assemble();
  renderAll();
}

async function runVoices() {
  await save();
  await step('voice', `/api/auto/${job.projectId}/voices`, {});
  await loadJobs();
}

/* ---------- Ảnh bìa (thumbnail) và ghi chú đăng bài ---------- */
// Ảnh bìa do ChatGPT vẽ trọn, gồm cả chữ tiêu đề rút gọn; phần mềm không gắn thêm chữ nào.
async function runThumb() {
  await save();
  await step('thumb', `/api/auto/${job.projectId}/thumbnail-art`, { show: showWindow(), provider: provider(), fallback: museOn() });
  job = await api(`/api/auto/${job.projectId}`);
  await loadJobs();
}
async function runPost() {
  await save();
  await step('post', `/api/auto/${job.projectId}/post`, { provider: provider() });
  await loadJobs();
}

function coverCard() {
  const p = job.post || {};
  const idle = !running() && total();
  const art = h('button', { className: job.thumbReady ? '' : 'primary', textContent: job.thumbReady ? '↻ Vẽ lại ảnh bìa' : '🖼 Tạo ảnh bìa', disabled: !idle, title: 'ChatGPT vẽ ảnh bìa theo phong cách video, có chữ tiêu đề rút gọn trên ảnh' });
  art.onclick = () => busy(art, 'Đang tạo ảnh bìa…', runThumb).catch((e) => { toast(e.message, true); refreshGpt(); });
  const write = h('button', { className: p.title ? '' : 'primary', textContent: p.title ? '↻ Viết lại tiêu đề, mô tả, hashtag' : '✍ AI viết tiêu đề, mô tả, hashtag', disabled: !idle });
  write.onclick = () => busy(write, 'AI đang viết…', runPost).catch((e) => toast(e.message, true));
  const keep = (patch) => saveJob({ post: { title: p.title || '', short: p.short || '', description: p.description || '', hashtags: p.hashtags || [], ...patch } });
  const title = h('input', { value: p.title || '', placeholder: 'Tiêu đề đăng video' });
  title.onchange = () => keep({ title: title.value });
  const short = h('input', { value: p.short || '', placeholder: 'Chữ rút gọn ChatGPT viết lên ảnh bìa (để trống thì AI tự nghĩ)', maxLength: 48 });
  short.onchange = () => keep({ short: short.value });
  const desc = h('textarea', { rows: 3, value: p.description || '', placeholder: 'Mô tả' });
  desc.onchange = () => keep({ description: desc.value });
  const tags = h('input', { value: (p.hashtags || []).join(' '), placeholder: '#hashtag1 #hashtag2' });
  tags.onchange = () => keep({ hashtags: tags.value });
  return h('div', { className: 'auCard' },
    h('h3', {}, h('i', { className: job.thumbReady && p.title ? '' : 'wait', textContent: '★' }), 'Ảnh bìa và ghi chú đăng bài'),
    h('div', { className: 'row' }, art, running() && ['thumb', 'post'].includes(job.run?.kind) && h('span', { className: 'auRun auBusy', textContent: job.run.label })),
    job.thumbReady && h('img', { src: `/api/auto/${job.projectId}/thumbnail?t=${job.updatedAt}`, alt: '', style: 'max-height:240px;max-width:100%;border-radius:8px;align-self:flex-start' }),
    h('div', { className: 'row' }, write),
    h('label', { textContent: 'Tiêu đề' }), title,
    h('label', { textContent: 'Chữ trên ảnh bìa (rút gọn, đổi xong bấm Vẽ lại ảnh bìa)' }), short,
    h('label', { textContent: 'Mô tả' }), desc,
    h('label', { textContent: 'Hashtag' }), tags);
}

/* ---------- Thẻ 4: ảnh ---------- */
// Dự phòng Muse: ChatGPT hết lượt tạo ảnh thì chuyển sang Muse vẽ nốt (mặc định bật).
const museOn = () => localStorage.getItem('auMuse') !== '0';
async function runImages(only, all) {
  await save();
  const result = await step('images', `/api/auto/${job.projectId}/images`, { only, all, show: showWindow(), threads: threadCount(), fallback: museOn() });
  note = result.failed ? `${result.failed} ảnh chưa vẽ được. Xem lỗi dưới từng cảnh, sửa mô tả rồi bấm ↻ hoặc dùng ảnh của bạn.` : '';
  await loadJobs();
  refreshGpt();
}

function imageCard() {
  const make = h('button', { className: 'primary', textContent: count('image') < total() ? `🖼 Tạo ảnh (${total() - count('image')} cảnh)` : '✓ Đủ ảnh', disabled: running() || !total() || count('image') === total() });
  make.onclick = () => runImages().catch((e) => { toast(e.message, true); refreshGpt(); });
  const redo = h('button', { textContent: '↻ Tạo lại toàn bộ', title: 'Bỏ hết ảnh (và clip Flow) hiện có rồi vẽ lại mọi cảnh', hidden: !count('image'), disabled: running() });
  redo.onclick = () => {
    if (!confirm(`Tạo lại toàn bộ ${total()} ảnh? Ảnh hiện có (và clip Flow đã làm từ các ảnh đó) sẽ bị bỏ.`)) return;
    runImages(undefined, true).catch((e) => { toast(e.message, true); refreshGpt(); });
  };
  const stop = h('button', { textContent: '■ Dừng', hidden: !running() });
  stop.onclick = () => api('/api/auto/run', { method: 'DELETE' }).catch((e) => toast(e.message, true));
  const show = h('input', { type: 'checkbox', checked: showWindow() });
  show.onchange = () => localStorage.setItem('auShowGpt', show.checked ? '1' : '0');
  const threads = h('input', { type: 'number', min: 1, max: 6, value: threadCount(), style: 'width:60px', title: 'Số cửa sổ ChatGPT mở cùng lúc để vẽ ảnh nhanh hơn (1 đến 6)' });
  threads.onchange = () => { threads.value = Math.min(6, Math.max(1, Math.round(Number(threads.value)) || 1)); localStorage.setItem('auThreads', threads.value); };
  const museBox = h('label', { className: 'check' }, h('input', { type: 'checkbox', checked: museOn(), onchange() { localStorage.setItem('auMuse', this.checked ? '1' : '0'); } }), 'Dự phòng Muse khi ChatGPT giới hạn');
  const openMuse = h('button', { textContent: '🔑 Mở Muse', title: 'Mở Muse để đăng nhập' });
  openMuse.onclick = () => busy(openMuse, 'Đang mở…', async () => { const s = await api('/api/muse/open', { method: 'POST' }); toast(`Muse: ${s.detail}`); }).catch((e) => toast(e.message, true));
  const grid = h('div', { className: 'auGrid' }, ...job.scenes.map((s, i) => {
    const ratio = (job.ratio || '16:9').replace(':', ' / ');
    const pic = h('div', { className: 'pic', style: `aspect-ratio:${ratio}` }, s.imageFile ? h('img', { src: mediaSrc(s.imageFile), loading: 'lazy', alt: '' }) : running() && job.run.kind === 'images' ? h('span', { className: 'auSpin', title: 'Đang tạo ảnh…' }) : 'Chưa có ảnh');
    const again = h('button', { textContent: '↻', title: 'Vẽ lại cảnh này', disabled: running() });
    again.onclick = () => runImages(s.id).catch((e) => toast(e.message, true));
    const file = h('input', { type: 'file', accept: 'image/*', hidden: true });
    file.onchange = () => busy(own, '…', async () => {
      if (!file.files[0]) return;
      job = await api(`/api/auto/${job.projectId}/scene/${s.id}/image?name=${encodeURIComponent(file.files[0].name)}`, { method: 'POST', body: file.files[0] });
      renderRest();
    });
    const own = h('button', { textContent: '📁', title: 'Dùng ảnh của bạn cho cảnh này', disabled: running(), onclick: () => file.click() });
    return h('div', { className: 'auShot' }, pic,
      h('div', { className: 'row' }, h('b', { className: 'grow', textContent: `Cảnh ${i + 1}` }), again, own, file),
      s.error && h('span', { className: 'bad', textContent: s.error }));
  }));
  return h('div', { className: 'auCard' },
    h('h3', {}, h('i', { className: count('image') === total() && total() ? '' : 'wait', textContent: job.kind === 'motion' ? '3' : '4' }), 'Hình ảnh (ChatGPT / Muse)', h('span', { className: 'grow' }),
      h('span', { className: 'muted', textContent: total() ? `${count('image')}/${total()} cảnh` : '' })),
    h('div', { className: 'auImgBtns' }, make, redo, openMuse, stop),
    h('div', { className: 'auImgOpts' }, h('label', { className: 'auThreads' }, 'Số luồng', threads), h('label', { className: 'check' }, show, 'Hiện cửa sổ render'), museBox),
    running() && job.run.kind === 'images' && h('span', { className: 'auRun auBusy', textContent: job.run.label }),
    grid);
}

/* ---------- Thẻ 5+: biến ảnh thành video bằng Google Flow (tùy chọn, sau khi đã có ảnh) ---------- */
const flowQuality = () => (localStorage.getItem('auFlowQ') === '720p' ? '720p' : '360p');
const flowThreads = () => Math.max(1, Math.min(4, Number(localStorage.getItem('auFlowThreads')) || 1));
async function runFlow(only) {
  await save();
  const result = await step('flow', `/api/auto/${job.projectId}/flow`, { only, quality: flowQuality(), show: showWindow(), threads: flowThreads() });
  note = result.failed ? `${result.failed} cảnh Flow chưa tạo được. Xem lỗi dưới từng cảnh rồi bấm ↻.` : '';
  await loadJobs();
  await loadFlowList().catch(() => {});
}

// Ô video của cảnh: hiện khung hình của clip, bấm vào thì mở to giữa màn hình để xem (lightbox.js).
function clipThumb(s) {
  return h('video', { src: mediaSrc(s.clipFile), muted: true, preload: 'metadata', playsInline: true, poster: s.imageFile ? mediaSrc(s.imageFile) : '', className: 'auClip', title: 'Bấm để xem video' });
}

// Tài khoản Flow: tín dụng còn lại, giờ làm mới, đăng nhập, thêm bớt. Tài khoản hết thì tự chuyển sang tài khoản kế tiếp.
let flowList = null;
async function loadFlowList() { flowList = await api('/api/flow/accounts'); renderRest(); }
function flowAccountsBox() {
  if (!flowList) { flowList = []; loadFlowList().catch(() => {}); }
  const act = (button, fn) => { button.onclick = () => busy(button, '…', fn).catch((e) => toast(e.message, true)); return button; };
  const when = (ts) => new Date(ts).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });
  return h('div', { className: 'auFlowAcc' },
    h('label', { textContent: 'Tài khoản Flow (hết tín dụng thì tự đổi tài khoản)' }),
    ...flowList.map((a) => h('div', { className: 'auAccRow' },
      h('div', { className: 'grow' }, h('b', { textContent: a.name }), h('small', { className: 'muted', textContent: a.email ? ` ${a.email}` : '' }),
        h('div', { className: a.credits === 0 ? 'bad' : 'muted', textContent: a.credits === null ? 'Chưa kiểm tra tín dụng' : `Còn ${a.credits} tín dụng${a.refreshAt ? ` · làm mới lúc ${when(a.refreshAt)}` : ''}` })),
      act(h('button', { textContent: 'Kiểm tra' }), async () => { flowList = await api(`/api/flow/accounts/${a.id}/check`, { method: 'POST' }); renderRest(); }),
      act(h('button', { textContent: 'Đăng nhập' }), async () => { const r = await api(`/api/flow/accounts/${a.id}/open`, { method: 'POST' }); toast(`${a.name}: ${r.detail}`); }),
      a.id !== 'main' && act(h('button', { className: 'ghost', textContent: '🗑', title: 'Bỏ tài khoản này' }), async () => { if (!confirm(`Bỏ ${a.name}${a.email ? ` (${a.email})` : ''} khỏi danh sách?`)) return; flowList = await api(`/api/flow/accounts/${a.id}`, { method: 'DELETE' }); renderRest(); }))),
    act(h('button', { textContent: '＋ Thêm tài khoản Flow' }), async () => { flowList = await api('/api/flow/accounts', { method: 'POST' }); renderRest(); toast('Đã mở cửa sổ mới: đăng nhập tài khoản Google khác rồi bấm Kiểm tra.'); }));
}

function flowCard() {
  const clips = job.scenes.filter((s) => s.clip).length;
  const imagesDone = total() && count('image') === total();
  const need = total() - clips;
  const quality = h('select', { disabled: running() }, new Option('360p (rẻ, 1 tín dụng/giây)', '360p'), new Option('720p (nét hơn, 3 tín dụng/giây)', '720p'));
  quality.value = flowQuality();
  quality.onchange = () => { localStorage.setItem('auFlowQ', quality.value); renderRest(); };
  const make = h('button', { className: 'primary', textContent: need ? `🎞 Tạo video bằng Flow (${need} cảnh)` : '✓ Đã có video Flow cho mọi cảnh', disabled: running() || !imagesDone || !need });
  make.onclick = () => runFlow().catch((e) => { toast(e.message, true); loadFlowList().catch(() => {}); });
  const stop = h('button', { textContent: '■ Dừng', hidden: !running() });
  stop.onclick = () => api('/api/auto/run', { method: 'DELETE' }).catch((e) => toast(e.message, true));
  const seconds = job.scenes.reduce((a, s) => a + Math.max(3, Math.min(10, Math.ceil((s.duration || 5) + 0.6))), 0);
  const grid = h('div', { className: 'auGrid' }, ...job.scenes.map((s, i) => {
    const ratio = (job.ratio || '16:9').replace(':', ' / ');
    const busyNow = running() && job.run.kind === 'flow';
    // Cảnh đã có clip thì ô hiện luôn video để bấm phát; chưa có thì hiện ảnh (khung hình đầu).
    const pic = h('div', { className: 'pic', style: `aspect-ratio:${ratio}; position:relative` },
      s.clipFile ? clipThumb(s) : s.imageFile ? h('img', { src: mediaSrc(s.imageFile), loading: 'lazy', alt: '' }) : 'Chưa có ảnh',
      busyNow && !s.clipFile && h('span', { className: 'auSpin', title: 'Chờ lượt tạo…' }),
      s.clipFile && h('span', { className: 'play', textContent: '▶ xem' }),
      !s.clipFile && /tín dụng/i.test(s.error || '') && h('span', { className: 'auNoCredit', textContent: '⚠ Không đủ tín dụng' }));
    const again = h('button', { textContent: '↻', title: 'Tạo lại video cảnh này bằng Flow', disabled: running() || !s.imageFile });
    again.onclick = () => { if (s.clipFile && !confirm('Tạo lại sẽ tốn thêm tín dụng Flow. Tiếp tục?')) return; runFlow(s.id).catch((e) => toast(e.message, true)); };
    return h('div', { className: 'auShot' }, pic,
      h('div', { className: 'row' }, h('b', { className: 'grow', textContent: `Cảnh ${i + 1}` }), again),
      !s.clipFile && !running() && s.error && h('span', { className: 'bad', textContent: s.error }));
  }));
  return h('div', { className: 'auCard' },
    h('h3', {}, h('i', { className: clips === total() && total() ? '' : 'wait', textContent: '4' }), 'Video Flow (Flow tự nói lời của cảnh)', h('span', { className: 'grow' }),
      h('span', { className: 'muted', textContent: total() ? `${clips}/${total()} cảnh` : '' })),
    h('div', { className: 'row' }, h('div', { className: 'grow' }, h('label', { textContent: 'Chất lượng video Flow' }), quality),
      h('div', {}, h('label', { textContent: 'Số luồng' }), h('input', { type: 'number', min: 1, max: 4, value: flowThreads(), disabled: running(), style: 'width:70px', title: 'Số cửa sổ Flow tạo video cùng lúc (1 đến 4)', onchange() { this.value = Math.max(1, Math.min(4, Math.round(Number(this.value)) || 1)); localStorage.setItem('auFlowThreads', this.value); } }))),
    h('div', { className: 'row' }, make, stop),
    job.scenes.some((s) => !s.clip && /tín dụng/i.test(s.error || '')) && h('div', { className: 'auWarn', textContent: `⚠ Không đủ tín dụng Flow: còn ${job.scenes.filter((s) => !s.clip).length} cảnh chưa có video. Thêm tài khoản hoặc đợi tín dụng được làm mới rồi bấm tạo tiếp.` }),
    flowAccountsBox(),
    imagesDone || !total() ? null : h('small', { className: 'muted', textContent: 'Cần có ảnh cho mọi cảnh trước (bước Hình ảnh).' }),
    running() && job.run.kind === 'flow' && h('span', { className: 'auRun auBusy', textContent: job.run.label }),
    grid);
}

/* ---------- Thẻ 5: dựng timeline, chỉnh sửa, xuất ---------- */
// Thư viện nhạc nền (tải một lần), nghe thử bằng nút ▶ cạnh ô chọn.
let musicList = null;
const musicAudio = new Audio();
const loadMusic = () => api('/api/music').then((l) => { musicList = l; renderRest(); }).catch(() => { musicList = []; });
// Tùy chọn dựng (chuyển động, phụ đề, âm thanh, chuyển cảnh, nhạc nền): chọn luôn ở bước 1, bước 5 chỉ dựng và xuất.
function buildOptions() {
  const o = job.options || {};
  if (!musicList) loadMusic();
  const music = h('select', { onchange() { musicAudio.pause(); saveJob({ options: { musicId: this.value } }); } },
    new Option('Không dùng nhạc nền', ''), ...(musicList || []).map((m) => new Option(m.name, m.id)));
  music.value = o.musicId || '';
  const listen = h('button', { textContent: '▶', title: 'Nghe thử nhạc này', disabled: !music.value });
  listen.onclick = () => {
    if (!musicAudio.paused) { musicAudio.pause(); listen.textContent = '▶'; return; }
    musicAudio.src = `/api/music/${music.value}/audio`;
    musicAudio.onended = () => { listen.textContent = '▶'; };
    musicAudio.play().then(() => { listen.textContent = '■'; }).catch((e) => toast(e.message, true));
  };
  music.addEventListener('change', () => { listen.disabled = !music.value; listen.textContent = '▶'; });
  const motion = h('input', { type: 'checkbox', checked: o.motion !== false, onchange() { saveJob({ options: { motion: this.checked } }); } });
  const sfx = h('input', { type: 'checkbox', checked: o.sfx !== false, onchange() { saveJob({ options: { sfx: this.checked } }); } });
  const subs = h('input', { type: 'checkbox', checked: o.subtitles !== false, onchange() { saveJob({ options: { subtitles: this.checked } }); } });
  const trans = h('select', { onchange() { saveJob({ options: { transition: this.value } }); } }, ...transitionOptions());
  trans.value = o.transition ?? 'fade';
  const paceSelect = h('select', { onchange() { saveJob({ options: { pace: Number(this.value) } }); } },
    ...[[1, 'Giữ nguyên'], [1.1, 'Nhanh nhẹ (1.1×)'], [1.15, 'Vừa (1.15×)'], [1.25, 'Nhanh (1.25×)']].map(([v, t]) => new Option(t, v)));
  paceSelect.value = String(o.pace || 1.15);
  return h('div', {},
    h('div', { className: 'auOpts' },
      job.kind === 'motion' ? h('label', { title: 'Tăng tốc clip Flow để lời nói gọn hơn (giữ nguyên cao độ giọng)' }, 'Tốc độ nói ', paceSelect) : h('label', { className: 'check' }, motion, 'Ảnh chuyển động chậm'),
      h('label', { className: 'check' }, subs, 'Phụ đề chạy theo giọng'),
      h('label', { className: 'check', title: 'Chuông mở đầu và chiêng ở cảnh cuối' }, sfx, 'Hiệu ứng âm thanh'),
      h('label', {}, 'Chuyển cảnh ', trans)),
    h('label', {}, 'Nhạc nền'), h('div', { className: 'row' }, music, listen));
}
function buildCard() {
  const ready = total() && (job.kind === 'motion' ? count('clip') === total() : count('voice') === total() && count('image') === total());
  const build = h('button', { className: job.built ? '' : 'primary', textContent: job.built ? '↻ Dựng lại timeline' : '🎬 Dựng vào timeline', disabled: running() || !ready });
  build.onclick = () => busy(build, 'Đang dựng…', async () => {
    if (job.built && !confirm('Dựng lại sẽ thay toàn bộ timeline hiện tại của video này (kể cả phần bạn đã chỉnh). Ctrl+Z hoàn tác được. Tiếp tục?')) return;
    await assemble();
  });
  const edit = h('button', { textContent: '✏ Mở trình dựng đầy đủ (có thư viện media)', disabled: !job.built });
  edit.onclick = () => closePage();
  const exportButton = h('button', { className: 'primary', textContent: '⬆ Xuất video ngay', disabled: !job.built || !!exportState && !exportState.name && !exportState.error });
  exportButton.onclick = () => exportNow().catch((e) => setExport({ error: e.message }));
  // Đã xuất rồi thì đăng luôn file đó; chưa xuất thì xuất xong sẽ tự đăng lên các kênh đã tick.
  const exported = !!exportState?.name;
  const postNow = h('button', { className: 'primary wide', textContent: exported ? '📤 Đăng lên các kênh đã chọn' : '📤 Xuất video và đăng lên các kênh đã chọn', disabled: !job.built || (!exported && !!exportState && !exportState.error), title: 'Tự mở trình duyệt, đưa video lên và bấm Đăng' });
  postNow.onclick = () => busy(postNow, 'Đang bắt đầu…', async () => {
    if (!pickedChannels().length) throw new Error('Hãy tick ít nhất một kênh để đăng');
    if (exported) await postToChannels(exportState.name, postCaption(), String(job.post?.title || '').trim());
    else { await exportNow(); toast('Đang xuất video, xuất xong sẽ tự đăng lên các kênh đã chọn'); }
  }).catch((e) => toast(e.message, true));
  const bar = exportKind() === 'run' ? h('progress', { max: 100, value: exportState.percent || 0 }) : null;
  exportBar = bar;
  exportText = exportKind() === 'run' ? h('span', { className: 'auRun auBusy', textContent: exportState.label || '' }) : null;
  return h('div', { className: 'auCard' },
    h('h3', {}, h('i', { className: job.built ? '' : 'wait', textContent: '5' }), 'Dựng và xuất'),
    ready ? null : h('small', { className: 'muted', textContent: job.kind === 'motion' ? 'Cần có video Flow cho mọi cảnh trước khi dựng.' : 'Cần có giọng và ảnh cho mọi cảnh trước khi dựng.' }),
    h('div', { className: 'row' }, build, edit, exportButton),
    h('div', { className: 'ttBox' }, h('b', { textContent: 'Đăng lên (tick một hoặc nhiều kênh)' }), channelPicker(() => exportState?.name || ''), postNow),
    bar, exportText,
    exportState?.error && h('span', { className: 'auErr', textContent: exportState.error }),
    exportState?.name && h('p', { className: 'auLinks' }, '✅ Đã xuất: ', h('a', { href: `/exports/${exportState.name.split('/').map(encodeURIComponent).join('/')}`, target: '_blank', textContent: exportState.name }), ' ',
      h('button', { textContent: '📂 Mở thư mục', onclick: () => api('/api/open-exports', { method: 'POST' }).catch((e) => toast(e.message, true)) })),
    null);
}

// Đợi dự án đang mở là dự án của video này, rồi xếp clip theo từng cảnh.
// Các góc máy trên cùng một ảnh: toàn cảnh, cận phía trên (khuôn mặt), lệch trái, lệch phải, cận phía dưới (tay, đồ vật).
const ANGLES = [{ scale: 1, x: 0, y: 0 }, { scale: 1.45, x: 0, y: 0.16 }, { scale: 1.3, x: 0.11, y: 0.02 }, { scale: 1.3, x: -0.11, y: 0.02 }, { scale: 1.5, x: 0, y: -0.17 }];
async function assemble() {
  if (state.project?.id !== job.projectId) await hooks.openProject(job.projectId);
  const project = state.project;
  const fresh = await api(`/api/projects/${project.id}`);
  project.media = fresh.media;
  const find = (id) => project.media.find((m) => m.id === id);
  const motionKind = job.kind === 'motion';
  const missing = job.scenes.findIndex((s) => (motionKind ? !find(s.clip) : !find(s.voice) || !find(s.image)));
  if (missing >= 0) throw new Error(motionKind ? `Cảnh ${missing + 1} chưa có video Flow. Hãy tạo video ở bước Video Flow.` : `Cảnh ${missing + 1} thiếu giọng hoặc ảnh. Hãy tạo lại bước còn thiếu.`);
  const o = job.options || {};
  const group = uid();
  await loadGroup(job.groupId);
  const look = groupSub ? { look: groupSub.look, perLine: groupSub.perLine } : subStyle();
  // Video động: các clip Flow liền nhau, không chừa khoảng lặng (nếu không sẽ hở hình giữa các cảnh).
  const lead = motionKind ? 0 : 0.1; // video tĩnh: chừa chút lặng trước khi đọc, cuối cảnh nghỉ thêm cho ảnh còn hiện
  const tail = (last) => (motionKind ? 0 : last ? 0.8 : 0.4);
  const cycle = ['in', 'out', 'left', 'right'];
  const kinds = transitionOptions().map((x) => x.value).filter((v) => v && v !== 'random');
  let lastKind = '';
  // Ngẫu nhiên: mỗi chỗ chuyển một kiểu, không lặp lại kiểu ngay trước đó.
  const kindFor = () => {
    if (o.transition !== 'random') return o.transition;
    const pool = kinds.filter((k) => k !== lastKind);
    return (lastKind = pool[Math.floor(Math.random() * pool.length)]);
  };
  // Video động: nghe lời trong từng clip để cắt khoảng lặng hai đầu và đặt phụ đề đúng lúc nói.
  const heard = new Map();
  if (motionKind) {
    toast('Đang nghe lời thoại trong từng clip để khớp phụ đề…');
    const r = await api(`/api/auto/${project.id}/speech`, { method: 'POST' }).catch((e) => ({ available: true, media: [], error: e.message }));
    for (const m of r.media) heard.set(m.id, m.speech);
    if (!r.available) toast('Máy này chưa có bộ nghe lời (iContent Studio) nên phụ đề chỉ ước lượng và không cắt được khoảng lặng.', true);
    else if (r.error) toast(`Chưa nghe được lời thoại, phụ đề chỉ ước lượng: ${r.error}`, true);
  }
  const pace = Number(o.pace) || 1.15;
  const clips = [];
  let t = 0;
  let lastStart = 0;
  const fx = [{ at: 0, name: 'chime', volume: 0.6 }];
  job.scenes.forEach((s, i) => {
    const voice = find(s.voice);
    const image = find(s.image);
    const flowClip = motionKind ? find(s.clip) : null; // video động: clip Flow của cảnh, Flow tự nói
    const flowSpeaks = !!flowClip;
    // Clip Flow: chỉ lấy đoạn có lời (chừa chút hơi hai đầu) và tăng nhẹ tốc độ cho các cảnh nói liền mạch.
    const speech = flowClip && heard.get(flowClip.id);
    const from = speech ? snapFrame(Math.max(0, speech.from - 0.08)) : 0;
    const to = speech ? Math.min(flowClip.duration, speech.to + (i === job.scenes.length - 1 ? 0.8 : 0.18)) : flowClip?.duration;
    const spoken = snapFrame(Math.max(0.2, flowSpeaks ? (to - from) / pace : voice.duration));
    const dur = snapFrame(lead + spoken + tail(i === job.scenes.length - 1));
    lastStart = t;
    let shots;
    if (flowClip) {
      shots = [{ ...defaults(), id: uid(), track: 'main', type: 'video', mediaId: flowClip.id, start: t, dur, in: from, speed: pace, fit: 'cover', muted: false, volume: 1 }];
    } else {
      // Ảnh hiện từ 7 giây trở lên thì chia thành vài đoạn, mỗi đoạn một góc máy (cắt thẳng) để một ảnh vẫn sinh động.
      const parts = o.angles === false || dur < 7 ? 1 : Math.min(4, Math.round(dur / 4));
      let used = 0;
      shots = Array.from({ length: parts }, (_, k) => {
        const len = snapFrame(k === parts - 1 ? dur - used : dur / parts);
        const angle = k === 0 ? ANGLES[0] : ANGLES[1 + ((i + k - 1) % (ANGLES.length - 1))];
        const clip = { ...defaults(), id: uid(), track: 'main', type: 'image', mediaId: image.id, start: snapFrame(t + used), dur: len, fit: 'cover', ...angle, motion: o.motion === false ? '' : cycle[(i + k) % cycle.length] };
        used = snapFrame(used + len);
        return clip;
      });
    }
    if (i > 0 && o.transition) shots[0].transition = { type: kindFor(), dur: motionKind ? 0.25 : 0.5 };
    clips.push(...shots);
    const at = snapFrame(t + lead);
    if (!flowSpeaks) clips.push({ id: uid(), track: 'voice', type: 'audio', mediaId: voice.id, start: at, dur: spoken, in: 0, speed: 1, volume: 1, muted: false, fadeIn: 0, fadeOut: 0, auto: group });
    // Mốc chữ nghe được tính theo file gốc, đổi sang giờ trên timeline (sau khi cắt đầu và tăng tốc).
    const timing = flowSpeaks ? { words: speech?.words.map((w) => w.map((x) => Math.max(0, (x - from) / pace))) } : voice;
    if (o.subtitles !== false) clips.push(...subtitles(s.text, timing, at, spoken, look, group));
    t += dur;
  });
  // Hiệu ứng âm thanh: chuông mở đầu, chiêng khi sang cảnh cuối. Chuyển cảnh để im, không chèn tiếng vút.
  if (o.sfx !== false && fx.length) {
    if (job.scenes.length > 1) fx.push({ at: Math.max(0, lastStart - 0.1), name: 'gong', volume: motionKind ? 0.25 : 0.45 });
    const media = new Map();
    for (const name of new Set(fx.map((e) => e.name))) {
      const m = await api(`/api/projects/${project.id}/sfx/${name}`, { method: 'POST' }).catch(() => null);
      if (m?.duration) { media.set(name, m); if (!find(m.id)) project.media.push(m); }
    }
    const list = fx.filter((e) => media.has(e.name)).map((e) => ({ ...e, at: Math.max(0, snapFrame(e.at)) })).sort((x, y) => x.at - y.at);
    list.forEach((e, k) => {
      const m = media.get(e.name);
      const room = (list[k + 1]?.at ?? t) - e.at - 1 / 30;
      const len = snapFrame(Math.min(m.duration, room, t - e.at));
      if (len >= 0.1) clips.push({ ...defaults(), id: uid(), track: 'sound', type: 'audio', mediaId: m.id, start: e.at, dur: len, volume: e.volume, fadeOut: len < m.duration ? Math.min(0.15, len / 2) : 0, auto: group });
    });
  }
  // Nhạc nền lặp cho tới hết video, nhỏ tiếng để không át giọng đọc.
  if (o.musicId) {
    const track = await api(`/api/projects/${project.id}/music/${o.musicId}`, { method: 'POST' }).catch((e) => { toast(`Không thêm được nhạc nền: ${e.message}`, true); return null; });
    if (track?.duration) {
      if (!find(track.id)) project.media.push(track);
      for (let at = 0; at < t - 0.05; at += track.duration) {
        const dur = snapFrame(Math.min(track.duration, t - at));
        clips.push({ ...defaults(), id: uid(), track: 'music', type: 'audio', mediaId: track.id, start: snapFrame(at), dur, in: 0, volume: 0.14, fadeOut: at + track.duration >= t ? 2 : 0 });
      }
    }
  }
  pause();
  Object.assign(project, { name: job.title || project.name, script: job.script, voiceText: job.script, topic: job.topic, clips, ratio: job.ratio || theme?.ratio || project.ratio });
  $('#projectName').value = project.name;
  $('#ratio').value = project.ratio;
  project.subRows = 1;
  select(null);
  commit();
  emit('media');
  await save();
  await hooks.refreshProjects();
  seek(0);
  await saveJob({ built: true });
  await loadJobs();
  toast('Đã dựng xong timeline. Sửa ngay trên timeline bên dưới hoặc bấm "Xuất video ngay".');
}

// Nền tảng sẽ mở trang đăng sau khi xuất xong (nhớ lại giữa các lần mở).
// Kênh đã tick sẽ được đăng ngay khi xuất xong. Nội dung bài lấy từ tiêu đề, mô tả, hashtag ở bước 4.
const publishTo = () => pickedChannels();
const postCaption = () => [job.post?.description, (job.post?.hashtags || []).join(' ')].map((x) => String(x || '').trim()).filter(Boolean).join(String.fromCharCode(10, 10)).slice(0, 2200);
channelsReady();
on('publish', (e) => toast(e.message, e.state === 'manual'));
async function exportNow() {
  if (state.project?.id !== job.projectId) await hooks.openProject(job.projectId);
  pause();
  await save();
  setExport({ percent: 0, label: 'Đang chuẩn bị…' });
  const text = await uploadTextFrames((p) => setExport({ percent: 0, label: `Đang vẽ chữ… ${p}%` }));
  await api(`/api/projects/${job.projectId}/export`, { method: 'POST', json: { height: 1080, text, tag: 'auto', publish: publishTo() } });
}

on('autoExport', (e) => {
  if (e.state === 'running') {
    setExport({ percent: e.percent, label: `${e.label}… ${e.percent}%` });
    const item = batchExport && batch.items.find((i) => i.status === 'run');
    if (item) { item.label = `Xuất video… ${e.percent}%`; drawBatch(); }
  }
  else if (e.state === 'done') { setExport({ name: e.name }); toast(`Đã xuất xong: ${e.name}`); batchExport?.resolve(); }
  else { setExport({ error: e.error }); batchExport?.reject(new Error(e.error || 'Xuất video lỗi')); }
});

/* ---------- Tạo hàng loạt: chọn nhiều ý tưởng, tự chạy lần lượt từng video tới khi xong ---------- */
// Các bước nặng chạy trên máy chủ theo id từng video, nên bấm xem hay sửa video khác trong lúc chạy vẫn được.
// Riêng bước dựng timeline và xuất cần mở video đó trong trình dựng, nên tới lượt thì trang chuyển sang video đang dựng.
const batch = { items: [], active: false, stop: false, exportAfter: true, note: '' };
// Nhóm hàng loạt nhớ qua lần tải lại trang: video đang chạy dở coi như đang chờ.
try {
  const saved = JSON.parse(localStorage.getItem('auBatch') || 'null');
  if (saved) {
    batch.exportAfter = saved.exportAfter !== false;
    batch.items = (saved.items || []).map((i) => ({ ...i, status: i.status === 'run' ? 'wait' : i.status, cancel: false, label: '' }));
  }
} catch { /* bỏ qua */ }
const saveBatch = () => localStorage.setItem('auBatch', JSON.stringify({ exportAfter: batch.exportAfter, items: batch.items.map(({ topic, projectId, status, error, groupId }) => ({ topic, projectId, status, error, groupId })) }));
const picked = new Set(); // ý tưởng đã tick để làm hàng loạt
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let batchExport = null; // { resolve, reject } khi đang đợi xuất xong một video

const icons = { wait: '⏳', run: '▶', done: '✅', fail: '❌', stop: '⏹' };
// Năm bước của một video: số 1 đến 5, rê chuột vào mới hiện tên bước. Xanh là xong, viền sáng là bước đang làm.
function stepChips(it, j) {
  const n = j?.scenes || 0;
  const done = [n > 0 && !!j.post, n > 0 && j.voices >= n, n > 0 && j.images >= n && !!j.thumb, !!j?.built, it.status === 'done' && batch.exportAfter];
  const names = ['Viết kịch bản, tiêu đề, mô tả, hashtag', n ? `Đọc giọng (${j.voices}/${n} cảnh)` : 'Đọc giọng', n ? `Vẽ ảnh (${j.images}/${n} cảnh) và ảnh bìa${j.thumb ? '' : ' (chưa có)'}` : 'Vẽ ảnh và ảnh bìa', 'Dựng vào timeline', 'Xuất video'];
  const now = it.status === 'run' ? done.findIndex((d) => !d) : -1;
  return h('div', { className: 'auSteps' }, ...names.map((name, i) => h('span', {
    className: done[i] ? 'ok' : i === now ? 'now' : '', textContent: i + 1,
    title: `Bước ${i + 1}: ${name} — ${done[i] ? 'xong' : i === now ? 'đang làm' : 'chưa làm'}`,
  })));
}
const halted = (it) => batch.stop || it?.cancel;
// Số video chạy cùng lúc (mỗi video lại có thể mở nhiều cửa sổ ChatGPT theo ô Số luồng ở bước 4).
const laneCount = (n = 99) => Math.max(1, Math.min(n, Number(localStorage.getItem('auLanes')) || 1));
// Dựng và xuất cần dùng chung trình dựng nên các video lần lượt từng cái một.
let editorQueue = Promise.resolve();
const editorLock = (fn) => { const next = editorQueue.then(fn, fn); editorQueue = next.catch(() => {}); return next; };
// Khối "Hàng loạt" ở khung bên trái, dưới nút Video mới: gom các video của đợt này theo đúng thứ tự ý tưởng.
function batchGroup() {
  const items = batch.items.filter((i) => !i.groupId || i.groupId === currentGroup());
  if (!items.length) return '';
  const left = items.filter((i) => i.status !== 'done').length;
  const stop = h('button', { textContent: '■ Dừng hàng loạt', title: 'Dừng toàn bộ các video trong nhóm này', hidden: !batch.active });
  stop.onclick = () => { batch.stop = true; api('/api/auto/run', { method: 'DELETE' }).catch(() => {}); drawBatch(); };
  const resume = h('button', { className: 'primary', textContent: '▶ Chạy tiếp', hidden: batch.active || !items.some((i) => i.status !== 'done') });
  resume.onclick = () => { items.filter((i) => i.status === 'fail' || i.status === 'stop').forEach((i) => { i.status = 'wait'; i.cancel = false; }); runBatch(); };
  const clear = h('button', { className: 'ghost', textContent: 'Xóa nhóm', hidden: batch.active, title: 'Bỏ nhóm này, các video vẫn còn trong danh sách' });
  clear.onclick = () => { batch.items = batch.items.filter((i) => !items.includes(i)); batch.note = ''; drawBatch(); };
  const check = h('label', { className: 'check' }, h('input', { type: 'checkbox', checked: batch.exportAfter, disabled: batch.active, onchange() { batch.exportAfter = this.checked; saveBatch(); } }), 'Tự xuất video sau khi dựng');
  const rows = items.map((it) => {
    const j = jobs.find((x) => x.projectId === it.projectId);
    const open = h('button', { className: it.projectId === job?.projectId ? 'on' : '', title: 'Bấm để xem video này', onclick: () => openJob(it.projectId).then(renderList, (e) => toast(e.message, true)) },
      h('b', { textContent: `${icons[it.status]} ${j?.title || it.topic}` }),
      stepChips(it, j),
      h('small', { className: it.status === 'fail' ? 'auErr' : '', textContent: it.status === 'run' ? it.label : it.status === 'fail' ? it.error : it.status === 'stop' ? 'Đã dừng' : it.status === 'wait' ? 'Đang chờ' : 'Xong' }));
    const stopOne = h('button', { className: 'ghost auStop', textContent: '■', title: 'Dừng riêng video này', hidden: it.status !== 'run' && it.status !== 'wait' });
    stopOne.onclick = () => {
      if (it.status === 'run') { it.cancel = true; api(`/api/auto/${it.projectId}/run`, { method: 'DELETE' }).catch(() => {}); } else it.status = 'stop';
      drawBatch();
    };
    const again = h('button', { className: 'ghost auStop', textContent: '▶', title: 'Tạo tiếp riêng video này', hidden: it.status !== 'stop' && it.status !== 'fail' });
    again.onclick = () => { it.status = 'wait'; it.cancel = false; it.error = ''; drawBatch(); if (!batch.active) runBatch(it); };
    return h('div', { className: 'auBatchRow' }, open, stopOne, again);
  });
  return h('div', { className: 'auGroup' },
    h('div', { className: 'auGroupHead' }, h('b', { textContent: '⚡ Hàng loạt' }), h('span', { className: 'grow' }), h('small', { textContent: `${items.length - left}/${items.length} xong` })),
    batch.note && h('p', { className: 'auErr', textContent: batch.note }),
    ...rows,
    h('div', { className: 'row' }, stop, resume, clear),
    check);
}
const drawBatch = () => { saveBatch(); renderList(); };
// Đang chạy hàng loạt thì cập nhật số liệu từng bước mỗi vài giây để theo dõi tiến độ.
setInterval(() => { if (batch.active && !page.hidden) loadJobs().catch(() => {}); }, 4000);

// Chạy một bước trên máy chủ; máy chủ đang bận việc khác (VD bạn tự bấm tạo ảnh ở video khác) thì đợi rồi thử lại.
async function serverStep(it, id, kind, url, json) {
  for (let tries = 0; ; tries++) {
    try { return await stepFor(id, kind, url, json); }
    catch (e) {
      if (!/việc khác chạy/.test(e.message) || tries > 120 || halted(it)) throw e;
      await wait(5000);
    }
  }
}

async function buildFor(id, it) {
  while (page.hidden && !halted(it)) await wait(3000);
  if (halted(it)) throw new Error('Đã dừng');
  await save().catch(() => {});
  await openJob(id);
  await assemble();
}

function exportFor() {
  return new Promise((resolve, reject) => { batchExport = { resolve, reject }; exportNow().catch(reject); }).finally(() => { batchExport = null; });
}

async function batchItem(it) {
  const id = it.projectId;
  const fetchJob = () => api(`/api/auto/${id}`);
  const say = (text) => { it.label = text; drawBatch(); };
  let j = await fetchJob();
  const have = (key) => j.scenes.filter((s) => s[key]).length;
  const stopped = () => { if (halted(it)) throw new Error('Đã dừng'); };
  if (!j.scenes.length) {
    say('Viết kịch bản…');
    await serverStep(it, id, 'script', `/api/auto/${id}/script`, { topic: it.topic, seconds: j.seconds, provider: provider() });
    j = await fetchJob();
    if (!j.scenes.length) throw new Error('Không viết được kịch bản');
  }
  stopped();
  if (!j.post) {
    say('Viết tiêu đề, mô tả, hashtag…');
    await serverStep(it, id, 'post', `/api/auto/${id}/post`, { provider: provider() }).catch((e) => { if (halted(it)) throw e; });
    j = await fetchJob();
    stopped();
  }
  const motion = j.kind === 'motion';
  if (!motion && have('voice') < j.scenes.length) { say('Đọc giọng…'); await serverStep(it, id, 'voice', `/api/auto/${id}/voices`, {}); j = await fetchJob(); }
  stopped();
  if (have('image') < j.scenes.length) {
    say('Vẽ ảnh bằng ChatGPT…');
    // Hết lượt hay chưa đăng nhập ChatGPT thì các video sau cũng sẽ lỗi y vậy: dừng cả hàng loạt.
    try { await serverStep(it, id, 'images', `/api/auto/${id}/images`, { show: showWindow(), threads: threadCount(), fallback: museOn() }); } catch (e) { e.fatal = true; throw e; }
    j = await fetchJob();
  }
  stopped();
  if (motion && have('clip') < j.scenes.length) {
    say('Flow đang tạo video…');
    try { await serverStep(it, id, 'flow', `/api/auto/${id}/flow`, { quality: flowQuality(), show: showWindow() }); } catch (e) { e.fatal = true; throw e; }
    j = await fetchJob();
  }
  stopped();
  if (have('image') < j.scenes.length || (motion ? have('clip') < j.scenes.length : have('voice') < j.scenes.length)) throw new Error(motion ? 'Còn cảnh chưa có ảnh hoặc video Flow. Mở video này để xem lỗi.' : 'Còn cảnh chưa có ảnh hoặc giọng. Mở video này để xem lỗi.');
  if (!j.thumbReady) {
    say('Vẽ ảnh bìa…');
    await serverStep(it, id, 'thumb', `/api/auto/${id}/thumbnail-art`, { show: showWindow(), provider: provider(), fallback: museOn() }).catch((e) => { if (halted(it)) throw e; });
    stopped();
  }
  say(page.hidden ? 'Đợi bạn quay lại trang Video AI để dựng…' : 'Dựng timeline…');
  await editorLock(async () => {
    if (halted(it)) throw new Error('Đã dừng');
    await buildFor(id, it);
    if (batch.exportAfter) { say('Xuất video…'); await exportFor(); }
  });
}

async function runBatch(only = null) {
  if (batch.active) return;
  batch.active = true;
  batch.stop = false;
  batch.note = '';
  drawBatch();
  const queue = batch.items.filter((i) => i.status !== 'done' && i.status !== 'stop' && (!only || i === only));
  // Mỗi luồng lấy video kế tiếp trong hàng đợi, nên tối đa laneCount video được làm cùng lúc.
  const lane = async () => {
    while (!batch.stop) {
      const it = queue.shift();
      if (!it || it.status === 'stop') { if (!it) return; continue; }
      it.cancel = false;
      it.status = 'run';
      it.error = '';
      drawBatch();
      try {
        await batchItem(it);
        it.status = 'done';
        it.label = '';
      } catch (e) {
        if (it.cancel) { it.status = 'stop'; it.label = ''; drawBatch(); continue; }
        if (batch.stop) { it.status = 'wait'; return; }
        it.status = 'fail';
        it.error = e.message;
        if (e.fatal) { batch.stop = true; batch.note = `Dừng hàng loạt vì lỗi ở bước vẽ ảnh: ${e.message}`; api('/api/auto/run', { method: 'DELETE' }).catch(() => {}); }
      }
      drawBatch();
      await loadJobs().catch(() => {});
    }
  };
  try {
    await Promise.all(Array.from({ length: laneCount(queue.length) }, lane));
  } finally {
    batch.active = false;
    batch.items.filter((i) => i.status === 'run').forEach((i) => { i.status = 'wait'; });
    drawBatch();
    renderList();
    if (batch.items.length && batch.items.every((i) => i.status === 'done')) toast('Đã làm xong toàn bộ video hàng loạt.');
  }
}

// Tạo mỗi ý tưởng đã chọn thành một video (dùng thiết lập của video đang mở) rồi chạy lần lượt.
async function startBatch(button) {
  // Theo đúng thứ tự các ý đang hiện trên màn hình (ý nằm trên thì làm trước), không theo thứ tự bấm tick.
  const topics = [...ideas.filter((i) => picked.has(i)), ...[...picked].filter((i) => !ideas.includes(i))];
  const base = job && job.themeId === theme.id ? job : null;
  const todo = [];
  // Video đang mở còn trống (chưa có chủ đề, chưa có kịch bản) thì dùng luôn làm video đầu tiên, khỏi để lại một mục trống trong danh sách.
  let spare = base && !base.scenes.length && (!String(base.topic || '').trim() || topics.includes(base.topic)) && !running() ? base : null;
  for (const topic of topics) {
    let fresh;
    if (spare) {
      fresh = await api(`/api/auto/${spare.projectId}`, { method: 'PUT', json: { topic } });
      spare = null;
    } else fresh = await api('/api/auto', { method: 'POST', json: { themeId: theme.id, topic, groupId: currentGroup() } });
    if (base && fresh.projectId !== base.projectId) await api(`/api/auto/${fresh.projectId}`, { method: 'PUT', json: { ratio: base.ratio, styleId: base.styleId, kind: base.kind, lead: base.lead, seconds: base.seconds, perScene: base.perScene, voiceId: base.voiceId, voiceSpeed: base.voiceSpeed, options: base.options } });
    todo.push({ topic, projectId: fresh.projectId, status: 'wait', label: '', error: '' });
  }
  picked.clear();
  const group = currentGroup();
  todo.forEach((i) => { i.groupId = group; });
  batch.items = [...batch.items.filter((i) => i.status !== 'done'), ...todo];
  await hooks.refreshProjects();
  await loadJobs();
  renderAll();
  runBatch();
}

/* ---------- Chạy tự động toàn bộ ---------- */
let autoRun = false;
async function runAll(button, withExport) {
  autoRun = true;
  renderRest();
  try { await runAllSteps(withExport); } finally { autoRun = false; renderRest(); }
}
async function runAllSteps(withExport) {
  await save();
  const topic = job.topic || '';
  if (!total()) {
    if (!topic.trim()) {
      tab = 2;
      renderCards();
      main.querySelector('textarea, input[type=text]')?.focus();
      throw new Error('Hãy làm xong bước 2 trước: nhập chủ đề (hoặc chọn một ý tưởng) rồi bấm lại nút tự động');
    }
    await runScript(topic, job.seconds);
    if (!total()) return;
  }
  if (!job.post) await runPost().catch((e) => toast(`Chưa viết được tiêu đề, mô tả: ${e.message}`, true));
  const motion = job.kind === 'motion';
  if (!motion && count('voice') < total()) await runVoices();
  if (count('image') < total()) await runImages();
  if (motion && count('clip') < total()) await runFlow();
  if (count('image') < total() || (motion ? count('clip') < total() : count('voice') < total())) throw new Error(motion ? 'Còn cảnh thiếu ảnh hoặc video Flow, xem lỗi ở các bước phía trên.' : 'Còn cảnh thiếu giọng hoặc ảnh, xem lỗi ở các bước phía trên.');
  if (!job.thumbReady) await runThumb().catch((e) => toast(`Chưa tạo được ảnh bìa: ${e.message}`, true));
  await assemble();
  if (withExport) await exportNow();
}

// Hai nút chạy tự động nằm ngay sau bước 2: viết kịch bản xong thì bấm để làm tiếp các bước còn lại.
function autoBar() {
  const n = picked.size;
  const stuck = running() || batch.active || autoRun;
  // Có tick ý nào thì hai nút làm hàng loạt các ý đó; không tick thì làm tiếp video đang mở.
  const make = (withExport) => {
    const label = n ? `⚡ Tự động làm ${n} ý đã chọn ${withExport ? 'và xuất video' : 'tới bước xuất'}` : `⚡ Tự động làm ${withExport ? 'và xuất video' : 'tới bước xuất'}`;
    const button = h('button', { className: withExport ? '' : 'primary', textContent: label, disabled: stuck, title: withExport ? 'Làm hết các bước rồi xuất video luôn' : 'Làm tới khi dựng xong timeline, dừng trước bước xuất để bạn xem và chỉnh' });
    button.onclick = () => {
      if (!n) return busy(button, 'Đang làm…', () => runAll(button, withExport)).catch((e) => toast(e.message, true));
      if (!confirm(`Tạo ${n} video mới và tự chạy lần lượt: viết kịch bản, đọc giọng, vẽ ảnh bằng ChatGPT, dựng${withExport ? ' và xuất video' : ', dừng trước bước xuất'}. Dùng thiết lập (khung hình, phong cách, giọng) của video đang mở. Tiếp tục?`)) return;
      batch.exportAfter = withExport;
      busy(button, 'Đang tạo danh sách…', () => startBatch(button)).catch((e) => toast(e.message, true));
    };
    return button;
  };
  // Chọn nhiều ý thì được chọn số video chạy cùng lúc, tối đa bằng số ý đã chọn.
  let lanes = null;
  if (n > 1) {
    lanes = h('input', { type: 'number', min: 1, max: n, value: laneCount(n), disabled: stuck, style: 'width:64px', title: 'Số video làm cùng lúc, không vượt quá số ý đã chọn' });
    lanes.onchange = () => { const v = Math.max(1, Math.min(n, Math.round(Number(lanes.value)) || 1)); lanes.value = v; localStorage.setItem('auLanes', String(v)); renderRest(); };
  }
  return h('div', { className: 'auCard' },
    h('div', { className: 'row' }, make(false), make(true)),
    lanes && h('div', { className: 'row' }, h('label', { textContent: `Số video làm cùng lúc (tối đa ${n}):` }), lanes));
}

/* ---------- Vẽ trang ---------- */
let cards = {};
let tab = 1;
let tabJob = '';
const stepsOf = () => (job.kind === 'motion'
  ? [['setup', 'Thiết lập'], ['script', 'Kịch bản'], ['image', 'Hình ảnh'], ['flow', 'Video Flow'], ['finish', 'Dựng và xuất']]
  : [['setup', 'Thiết lập'], ['script', 'Kịch bản'], ['voice', 'Giọng đọc'], ['image', 'Hình ảnh'], ['finish', 'Dựng và xuất']]);
const stepDone = () => stepsOf().map(([key]) => ({
  setup: true,
  script: job.scenes.length > 0,
  voice: !!total() && count('voice') === total(),
  image: !!total() && count('image') === total(),
  flow: !!total() && count('clip') === total(),
  finish: !!job.built,
}[key]));
const tabCards = () => ({
  setup: [cards.setup],
  script: [cards.idea, cards.scenes, cards.auto],
  voice: [cards.voice],
  image: [cards.images],
  flow: [cards.flow],
  finish: [cards.cover, cards.build],
}[stepsOf()[tab - 1]?.[0]] || [cards.setup]);
function progressBar() {
  const on = running() || batch.active || autoRun;
  return h('div', { className: 'auSlide', hidden: !on }, h('div', { className: 'bar' }), h('span', { className: 'auRun auBusy', textContent: job?.run?.label || (batch.active ? 'Đang làm hàng loạt…' : 'Đang làm tự động…') }));
}
function stepBar() {
  const STEPS = stepsOf().map((x) => x[1]);
  tab = Math.min(STEPS.length, tab);
  const done = stepDone();
  const bar = h('div', { className: 'auSteps' }, ...STEPS.map((name, i) => h('button', {
    className: `${tab === i + 1 ? 'on' : ''} ${done[i] && i ? 'done' : ''}`.trim(), textContent: `${i + 1}. ${name}`,
    onclick: () => { tab = i + 1; renderCards(); },
  })));
  const prev = h('button', { textContent: '‹ Quay lại', hidden: tab === 1, onclick: () => { tab--; renderCards(); window.scrollTo?.(0, 0); } });
  const next = h('button', { className: 'primary', textContent: `Tiếp: ${STEPS[tab] || ''} ›`, hidden: tab === STEPS.length, onclick: () => { tab++; renderCards(); } });
  return { bar, prog: progressBar(), nav: h('div', { className: 'row auNav' }, prev, h('span', { className: 'grow' }), next) };
}
let stepEls = null;
function renderCards() {
  if (!job) return main.replaceChildren(h('p', { className: 'muted', textContent: theme ? 'Chọn một video bên trái hoặc bấm "Video mới".' : 'Chưa có chủ đề nào. Bấm "Chủ đề mới".' }));
  cards = { setup: setupCard(), auto: autoBar(), scenes: sceneCard(), voice: voiceCard(), images: imageCard(), flow: flowCard(), cover: coverCard(), build: buildCard() };
  if (tabJob !== job.projectId) { tabJob = job.projectId; const done = stepDone(); tab = job.scenes.length ? Math.min(done.length, Math.max(1, done.findIndex((d) => !d) + 1 || done.length)) : 1; }
  cards.idea = ideaCard();
  stepEls = stepBar();
  main.replaceChildren(h('div', { className: 'row' }, h('b', { textContent: `${theme?.name || ''}` })), stepEls.bar, stepEls.prog, ...tabCards(), stepEls.nav);
}
const renderAll = () => {
  renderCards();
  renderList();
  if (groupLoaded !== currentGroup()) loadGroup(currentGroup()).then(() => { if (applyGroupTheme()) renderAll(); else renderRest(); });
  else applyGroupTheme();
};
// Vẽ lại các thẻ trừ phần sửa cảnh, để ô đang gõ không bị mất con trỏ.
function renderRest() {
  if (!job || !cards.setup || !stepEls?.bar.isConnected) return renderAll();
  const fresh = { setup: setupCard(), auto: autoBar(), voice: voiceCard(), images: imageCard(), flow: flowCard(), cover: coverCard(), build: buildCard() };
  for (const key of Object.keys(fresh)) { cards[key].replaceWith(fresh[key]); cards[key] = fresh[key]; }
  const steps = stepBar();
  stepEls.bar.replaceWith(steps.bar);
  stepEls.prog.replaceWith(steps.prog);
  stepEls.nav.replaceWith(steps.nav);
  stepEls = steps;
  renderList();
}

// Trạng thái ChatGPT chỉ báo ở thanh trên cùng (cảnh báo hết lượt), không còn ô riêng ở trang này.
const refreshGpt = () => {};

// Đổi sang dự án khác ở trình dựng (VD bấm "+ Dự án" hoặc chọn dự án khác ở thanh trên) thì trang Video AI cũng chuyển theo:
// dự án là video AI thì mở đúng video đó, dự án trống thì trang trống để bấm "Video mới", không giữ nội dung của video trước.
on('project', async () => {
  if (page.hidden || !state.project || job?.projectId === state.project.id) return;
  const id = state.project.id;
  const mine = await api(`/api/auto/${id}`).catch(() => null);
  if (state.project?.id !== id) return;
  if (mine) { job = mine; } else { job = null; }
  ideas = [];
  picked.clear();
  note = '';
  exportState = null;
  if (job) localStorage.setItem('auJob', id);
  renderAll();
});

/* ---------- Mở, đóng trang ---------- */
async function show() {
  pause();
  page.hidden = false;
  document.body.classList.add('auOpen');
  $('#openAuto').classList.add('primary');
  try {
    if (!$('#voiceSelect').options.length) await loadVoices();
    await loadThemes();
    await loadStyles();
    await loadJobs();
    // Theo dự án đang mở ở trình dựng: là video AI thì mở nó, là dự án trống thì để trống chờ bấm "Video mới".
    const known = jobs.find((j) => j.projectId === state.project?.id);
    if (known) await openJob(known.projectId); else { job = null; renderAll(); }
  } catch (e) { toast(e.message, true); }
  refreshGpt();
  clearInterval(gptTimer);
  gptTimer = setInterval(refreshGpt, 6000);
}

function closePage() {
  page.hidden = true;
  document.body.classList.remove('auOpen');
  clearInterval(gptTimer);
  $('#openAuto').classList.remove('primary');
}

$('#openAuto').onclick = () => (page.hidden ? show() : closePage());
$('#auClose').onclick = closePage;
$('#auTheme').onchange = async () => {
  theme = themes.find((t) => t.id === $('#auTheme').value);
  localStorage.setItem('auTheme', theme.id);
  // Video trống (chưa có kịch bản) của dự án thì bỏ đi để làm lại theo chủ đề mới.
  const group = currentGroup();
  for (const j of groupJobs().filter((x) => !x.scenes)) await api(`/api/projects/${j.projectId}`, { method: 'DELETE' }).catch(() => {});
  groupTheme = theme.id;
  await api(`/api/auto-groups/${group}`, { method: 'PUT', json: { themeId: theme.id } }).catch(() => {});
  await hooks.refreshProjects?.();
  await loadJobs();
  job = null;
  ideas = [];
  picked.clear();
  note = '';
  renderAll();
};
$('#auThemeDel').onclick = () => busy($('#auThemeDel'), '…', async () => {
  if (!theme) return;
  if (!confirm(`Xóa chủ đề "${theme.name}"? Các video đã làm vẫn còn nhưng không dùng lại được cài đặt này.`)) return;
  await api(`/api/themes/${theme.id}`, { method: 'DELETE' });
  await loadThemes();
  job = null;
  renderAll();
  toast('Đã xóa chủ đề');
});
$('#auThemeEdit').onclick = async () => {
  if (!theme) return;
  const saved = await editTheme(theme);
  if (!saved) return;
  await loadThemes(saved === 'deleted' ? undefined : saved.id);
  if (saved !== 'deleted' && job) { job = { ...job, theme: saved }; }
  renderAll();
};
$('#auThemeNew').onclick = () => busy($('#auThemeNew'), 'Đang tạo…', async () => {
  const fresh = await api('/api/themes', { method: 'POST', json: { name: 'Chủ đề mới', ratio: '16:9' } });
  await loadThemes(fresh.id);
  job = null;
  renderAll();
  const saved = await editTheme(themes.find((t) => t.id === fresh.id));
  if (saved) { await loadThemes(saved === 'deleted' ? undefined : saved.id); renderAll(); }
});
addEventListener('keydown', (e) => { if (e.key === 'Escape' && !page.hidden && !$('#dialog').open) closePage(); });
