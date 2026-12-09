// Trang "Video Agent": chọn hoặc nhập chủ đề (kèm mô tả, kiến thức dự án) rồi AI viết kịch bản, tự thiết kế phong cách riêng
// cho video, tạo giọng và dựng file mp4 dọc 9:16. Máy chủ làm việc nặng (server/agent.js); trang này nhập liệu và hiện tiến độ.
import { $, api, busy, toast, on, state, addMediaClip, hooks } from './core.js';
import { putMedia } from './panels.js';
import { openTikTok } from './tiktok.js';
import { pause } from './preview.js';
import { h } from './autotheme.js';

const page = $('#agentPage');
const main = $('#agMain');
const list = $('#agList');
const provider = () => $('#provider').value;

let info = null; // trạng thái môi trường dựng
let jobs = [];
let job = null; // video đang xem; null = form tạo mới
let knowledge = [];
let voices = [];
let setupNote = '';
// Nội dung form tạo mới giữ lại khi chuyển qua lại giữa các video.
const form = { category: localStorage.getItem('agCategory') || 'ai', query: '', topic: '', notes: localStorage.getItem('agNotes') || '', knowledgeId: localStorage.getItem('agKnow') || '', seconds: localStorage.getItem('agSeconds') || '65', style: 'auto', voice: localStorage.getItem('agVoice') || '', auto: localStorage.getItem('agAuto') === '1', ideas: [], shown: [] };

const STEPS = [['script', 'Kịch bản'], ['design', 'Thiết kế'], ['voice', 'Giọng đọc'], ['render', 'Dựng video']];
const MARK = { wait: '○', run: '◐', ok: '✓', err: '✕' };
const money = (s) => `${Math.round(s)} giây`;
const when = (t) => new Date(t).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });

/* ---------- Tải dữ liệu ---------- */
async function loadAll() {
  [info, jobs, knowledge] = await Promise.all([api('/api/agent'), api('/api/agent/jobs'), api('/api/agent/knowledge')]);
  try {
    voices = ((await api('/api/voices')).voices || []).filter((v) => v.id.startsWith('vn:'));
    if (!voices.some((v) => v.id === form.voice)) form.voice = (voices.find((v) => /Hải Đăng/i.test(v.id)) || voices[0])?.id || '';
  } catch { voices = []; }
}

/* ---------- Khung ngoài ---------- */
function renderSetup() {
  const nodes = [];
  if (!info.runtime) {
    nodes.push(h('button', {
      className: 'primary', textContent: '⬇ Cài thư viện dựng (một lần)', title: 'Tải thư viện vẽ video về thư mục dữ liệu của tool, cần Internet',
      onclick: (e) => busy(e.target, 'Đang cài…', async () => { await api('/api/agent/runtime', { method: 'POST' }); await refresh(); }),
    }));
  }
  if (!info.voice) nodes.push(h('span', { className: 'auWarn', textContent: '⚠ Chưa có giọng đọc: đóng trang, bấm "Cài giọng đọc" ở banner trình dựng.' }));
  else if (!info.checker) nodes.push(h('span', { className: 'muted', textContent: 'Chưa có Whisper kiểm tra giọng: mỗi câu chỉ đọc một lần, từ tiếng Anh có thể bị đọc sai.', title: 'Có iContent Studio trên máy thì tool tự đọc thử nhiều lần và chọn bản đúng nhất' }));
  if (setupNote) nodes.push(h('span', { className: 'muted', textContent: setupNote }));
  $('#agSetup').replaceChildren(...nodes);
}

function renderList() {
  list.replaceChildren(
    h('button', { className: `primary${job ? '' : ' on'}`, textContent: '＋ Video mới', onclick: () => { job = null; renderAll(); } }),
    ...jobs.map((j) => h('button', { className: job?.id === j.id ? 'on' : '', onclick: () => open(j.id) },
      h('b', { textContent: j.topic }),
      h('small', { textContent: `${when(j.createdAt)} · ${j.status === 'done' ? '✓ xong' : j.status === 'running' ? '… đang làm' : j.status === 'review' ? '✎ chờ duyệt kịch bản' : j.status === 'error' ? '✕ lỗi' : 'nháp'}` }))),
  );
}

function renderAll() {
  if (!info) return;
  renderSetup();
  renderList();
  main.replaceChildren(...(job ? jobView() : formView()));
}

async function open(id) {
  job = await api(`/api/agent/jobs/${id}`);
  renderAll();
  showInEditor(job).catch((e) => toast(e.message, true));
}

async function refresh() {
  await loadAll();
  if (job) job = jobs.find((j) => j.id === job.id) ? await api(`/api/agent/jobs/${job.id}`) : null;
  renderAll();
}

/* ---------- Form tạo video ---------- */
const card = (title, ...body) => h('div', { className: 'auCard' }, h('h3', {}, title), ...body);

function topicCard() {
  const cat = info.categories.find((c) => c.id === form.category);
  const chips = h('div', { className: 'agChips' }, ...info.categories.map((c) => h('button', {
    className: `agChip${c.id === form.category ? ' on' : ''}`, textContent: c.name, title: c.hint,
    onclick: () => { form.category = c.id; localStorage.setItem('agCategory', c.id); form.ideas = []; form.shown = []; renderAll(); },
  })));
  const query = h('input', { placeholder: 'Từ khóa hoặc hướng muốn làm (có thể để trống rồi bấm Gợi ý)', value: form.query, oninput: () => { form.query = query.value; } });
  query.onkeydown = (e) => { if (e.key === 'Enter') suggest.click(); };
  const suggest = h('button', {
    className: 'primary', textContent: form.ideas.length ? '↻ Gợi ý thêm' : '✨ Gợi ý chủ đề',
    onclick: (e) => busy(e.target, 'AI đang nghĩ…', async () => {
      const more = await api('/api/agent/topics', { method: 'POST', json: { category: form.category, query: form.query, notes: form.notes, knowledgeId: form.knowledgeId, avoid: form.shown, provider: provider(), count: 8 } });
      form.ideas = more;
      form.shown.push(...more.map((x) => x.title));
      renderAll();
    }),
  });
  const ideas = h('div', { className: 'agIdeas' }, ...form.ideas.map((x) => h('button', {
    className: form.topic === x.title ? 'on' : '', onclick: () => { form.topic = x.title; renderAll(); },
  }, h('b', { textContent: x.title }), x.hook && h('small', { textContent: x.hook }))));
  const topic = h('input', { placeholder: 'Chủ đề video (bấm một gợi ý ở trên hoặc tự gõ)', value: form.topic, oninput: () => { form.topic = topic.value; } });
  return card('1 · Chủ đề',
    h('div', { className: 'muted', textContent: cat?.hint || '' }), chips,
    h('div', { className: 'row' }, query, suggest), ideas,
    h('label', { textContent: 'Chủ đề sẽ làm' }), topic);
}

function notesCard() {
  const notes = h('textarea', {
    rows: 3, value: form.notes, placeholder: 'VD: Người xem là chủ shop nhỏ, giọng thân thiện, kết bằng lời mời dùng thử miễn phí. Tránh thuật ngữ.',
    oninput: () => { form.notes = notes.value; localStorage.setItem('agNotes', notes.value); },
  });
  return card('2 · Mô tả thêm cho AI (không bắt buộc)',
    h('div', { className: 'muted', textContent: 'Nói rõ người xem là ai, giọng văn, mục tiêu, lời kêu gọi... AI dùng cho cả gợi ý chủ đề, kịch bản và phong cách hình ảnh.' }), notes);
}

function knowledgeCard() {
  const sel = h('select', { onchange: () => { form.knowledgeId = sel.value; localStorage.setItem('agKnow', sel.value); renderAll(); } },
    new Option('Không dùng (AI viết từ hiểu biết chung)', ''), ...knowledge.map((k) => new Option(`${k.name} (${k.items.length} tài liệu)`, k.id)));
  sel.value = knowledge.some((k) => k.id === form.knowledgeId) ? form.knowledgeId : '';
  const current = knowledge.find((k) => k.id === sel.value);
  const newBtn = h('button', {
    textContent: '＋ Dự án mới', onclick: async () => {
      const name = prompt('Tên dự án hoặc sản phẩm (VD: Phần mềm kế toán ABC):');
      if (!name) return;
      try { const k = await api('/api/agent/knowledge', { method: 'POST', json: { name } }); form.knowledgeId = k.id; localStorage.setItem('agKnow', k.id); knowledge = await api('/api/agent/knowledge'); renderAll(); } catch (e) { toast(e.message, true); }
    },
  });
  const body = [h('div', { className: 'muted', textContent: 'Nạp mô tả, bảng giá, trang giới thiệu, tài liệu hướng dẫn... để AI gợi ý chủ đề và viết review đúng sản phẩm, không bịa tính năng.' }), h('div', { className: 'row' }, sel, newBtn)];
  if (current) body.push(...knowledgeEditor(current));
  return card('3 · Kiến thức dự án (không bắt buộc)', ...body);
}

function knowledgeEditor(k) {
  const reload = async () => { knowledge = await api('/api/agent/knowledge'); renderAll(); };
  const desc = h('textarea', { rows: 3, value: k.description, placeholder: 'Mô tả ngắn: sản phẩm là gì, dành cho ai, điểm mạnh, giá...' });
  desc.onchange = () => api('/api/agent/knowledge', { method: 'POST', json: { id: k.id, name: k.name, description: desc.value } }).then(() => toast('Đã lưu mô tả dự án')).catch((e) => toast(e.message, true));
  const items = k.items.map((i) => h('div', { className: 'agItem' },
    h('span', { className: 'grow' }, h('b', { textContent: `${i.type === 'url' ? '🔗' : i.type === 'file' ? '📄' : '📝'} ${i.title}` }), h('small', { className: 'muted', textContent: ` ${i.chars.toLocaleString('vi-VN')} ký tự` })),
    h('button', { className: 'ghost', textContent: '✕', title: 'Bỏ tài liệu này', onclick: async () => { await api(`/api/agent/knowledge/${k.id}/items/${i.id}`, { method: 'DELETE' }); await reload(); } })));
  const url = h('input', { placeholder: 'Dán link trang sản phẩm, blog, tài liệu...' });
  const addUrl = h('button', { textContent: 'Đọc link', onclick: (e) => busy(e.target, 'Đang đọc…', async () => { await api(`/api/agent/knowledge/${k.id}/items`, { method: 'POST', json: { type: 'url', url: url.value } }); await reload(); }).catch((x) => toast(x.message, true)) });
  const noteTitle = h('input', { placeholder: 'Tiêu đề (VD: Bảng giá)' });
  const note = h('textarea', { rows: 3, placeholder: 'Dán nội dung bất kỳ: mô tả sản phẩm, FAQ, ghi chú họp, đánh giá khách hàng...' });
  const addNote = h('button', { textContent: 'Thêm nội dung', onclick: (e) => busy(e.target, 'Đang thêm…', async () => { await api(`/api/agent/knowledge/${k.id}/items`, { method: 'POST', json: { type: 'text', title: noteTitle.value, text: note.value } }); await reload(); }).catch((x) => toast(x.message, true)) });
  const file = h('input', { type: 'file', accept: '.txt,.md,.csv,.json,.html,.htm,.log', hidden: true, multiple: true });
  file.onchange = async () => {
    for (const f of [...file.files]) { try { await api(`/api/agent/knowledge/${k.id}/file?name=${encodeURIComponent(f.name)}`, { method: 'POST', body: f }); } catch (e) { toast(`${f.name}: ${e.message}`, true); } }
    await reload();
  };
  const del = h('button', { className: 'ghost danger', textContent: '🗑 Xóa dự án này', onclick: async () => { if (!confirm(`Xóa dự án "${k.name}" và mọi tài liệu của nó?`)) return; await api(`/api/agent/knowledge/${k.id}`, { method: 'DELETE' }); form.knowledgeId = ''; localStorage.removeItem('agKnow'); await reload(); } });
  return [h('label', { textContent: `Mô tả dự án "${k.name}"` }), desc, ...items,
    h('div', { className: 'row' }, url, addUrl),
    noteTitle, note, h('div', { className: 'row' }, addNote, h('button', { textContent: '📄 Tải file chữ (.txt .md .csv .json .html)', onclick: () => file.click() }), file, h('span', { className: 'grow' }), del)];
}

function optionsCard() {
  const secs = h('select', { onchange: () => { form.seconds = secs.value; localStorage.setItem('agSeconds', secs.value); } },
    ...[['45', 'Ngắn · khoảng 45 giây'], ['65', 'Vừa · khoảng 65 giây (khuyên dùng)'], ['90', 'Dài · khoảng 90 giây']].map(([v, t]) => new Option(t, v)));
  secs.value = form.seconds;
  const style = h('select', { onchange: () => { form.style = style.value; } },
    new Option('✨ Tự sáng tạo: AI thiết kế phong cách mới cho video này (khuyên dùng)', 'auto'),
    ...info.styles.map((s) => new Option(`${s.kind === 'sample' ? 'Mẫu' : 'Đã lưu'} · ${s.name}${s.lastUsed ? ` (dùng ${s.lastUsed})` : ''}`, s.id)));
  style.value = info.styles.some((s) => s.id === form.style) ? form.style : 'auto';
  const voice = h('select', { onchange: () => { form.voice = voice.value; localStorage.setItem('agVoice', voice.value); } },
    ...(voices.length ? voices : [{ id: 'vn:Hải Đăng', name: 'Hải Đăng' }]).map((v) => new Option(v.name, v.id)));
  voice.value = form.voice || voice.options[0]?.value;
  const auto = h('input', { type: 'checkbox', checked: form.auto, onchange: () => { form.auto = auto.checked; localStorage.setItem('agAuto', auto.checked ? '1' : '0'); } });
  return card('4 · Tùy chọn',
    h('div', { className: 'auOpts' }, h('label', { textContent: 'Độ dài ' }, secs), h('label', { textContent: 'Giọng ' }, voice)),
    h('label', { textContent: 'Phong cách hình ảnh' }), style,
    h('label', { className: 'check' }, auto, ' Làm một mạch, không dừng cho tôi duyệt kịch bản'));
}

function formView() {
  const go = h('button', {
    className: 'primary wide', textContent: '🎬 Làm video',
    onclick: (e) => busy(e.target, 'Đang bắt đầu…', async () => {
      if (!form.topic.trim()) throw new Error('Hãy chọn hoặc nhập một chủ đề');
      const created = await api('/api/agent/jobs', { method: 'POST', json: { topic: form.topic, category: form.category, notes: form.notes, knowledgeId: form.knowledgeId, seconds: Number(form.seconds), provider: provider(), style: form.style, voice: form.voice, auto: form.auto } });
      jobs = await api('/api/agent/jobs');
      job = created;
      form.topic = ''; form.ideas = [];
      renderAll();
    }).catch((x) => toast(x.message, true)),
  });
  return [topicCard(), notesCard(), knowledgeCard(), optionsCard(), go];
}

/* ---------- Xem và điều khiển một video ---------- */
function stepsBar(j) {
  return h('div', { className: 'agSteps' }, ...STEPS.map(([k, name]) => h('span', { className: j.steps[k] }, `${MARK[j.steps[k]]} ${name}`)));
}

function sceneEditor(j) {
  const inputs = j.scenes.map((s) => ({
    title: h('input', { value: s.title, maxLength: 42 }),
    lead: h('textarea', { rows: 2, value: s.parts[0] }),
    cards: (s.cards || []).map((c, k) => ({ card: h('input', { value: c, maxLength: 40 }), line: h('input', { value: s.parts[k + 1] }) })),
  }));
  const body = j.scenes.map((s, i) => h('div', { className: 'agScene' },
    h('div', { className: 'muted', textContent: `Cảnh ${i + 1} · ${s.tag}` }), inputs[i].title,
    h('label', { textContent: s.cards ? 'Câu dẫn (đọc trước khi hiện các ý)' : 'Lời đọc' }), inputs[i].lead,
    ...inputs[i].cards.map((c, k) => h('div', { className: 'agPair' }, c.card, c.line))));
  const save = h('button', {
    textContent: '💾 Lưu chỉnh sửa', onclick: (e) => busy(e.target, 'Đang lưu…', async () => {
      const scenes = j.scenes.map((s, i) => ({ ...s, title: inputs[i].title.value, cards: s.cards ? inputs[i].cards.map((c) => c.card.value) : undefined, parts: [inputs[i].lead.value, ...inputs[i].cards.map((c) => c.line.value)] }));
      job = await api(`/api/agent/jobs/${j.id}`, { method: 'PUT', json: { scenes } });
      toast('Đã lưu kịch bản');
      renderAll();
    }).catch((x) => toast(x.message, true)),
  });
  const total = j.scenes.reduce((a, s) => a + s.parts.join(' ').split(/\s+/).length, 0);
  return h('details', { className: 'auCard', open: j.status === 'review' },
    h('summary', { textContent: `Kịch bản (${j.scenes.length} cảnh, khoảng ${money(total / 4.2)} lời đọc)` }),
    ...body, h('div', { className: 'row' }, save, h('span', { className: 'muted', textContent: 'Sửa lời xong nhớ bấm Lưu. Con số viết bằng chữ ("ba", "năm") để giọng đọc đúng.' })));
}

function jobView() {
  const j = job;
  const out = [];
  out.push(h('div', { className: 'auCard' },
    h('h3', {}, h('span', { className: 'grow', textContent: j.topic }),
      !j.running && h('button', { className: 'ghost danger', textContent: '🗑', title: 'Xóa video này', onclick: async () => { if (!confirm('Xóa video này và mọi file làm dở?')) return; await api(`/api/agent/jobs/${j.id}`, { method: 'DELETE' }).catch((e) => toast(e.message, true)); job = null; await refresh(); } })),
    stepsBar(j),
    j.message && h('div', { className: j.status === 'running' ? '' : 'muted', textContent: (j.status === 'running' ? '⏳ ' : '') + j.message }),
    j.error && h('div', { className: 'auWarn', textContent: j.error }),
    j.design && h('div', { className: 'muted', textContent: `Phong cách: ${j.design.name} (${j.design.source === 'ai' ? 'AI thiết kế riêng' : j.design.source === 'sample' ? 'mẫu có sẵn' : 'đã lưu'})` }),
    controls(j)));
  if (j.scenes && !j.running) out.push(sceneEditor(j));
  if (j.warnings?.length) out.push(h('div', { className: 'auWarn' }, h('b', { textContent: 'Có câu giọng đọc có thể chưa chuẩn (máy nghe lại thấy lệch):' }), ...j.warnings.map((w) => h('div', { textContent: w })), h('div', { className: 'muted', textContent: 'Sửa lời câu đó rồi bấm "Dựng lại từ giọng đọc".' })));
  if (j.output) {
    out.push(h('div', { className: 'auCard' }, h('h3', { textContent: '✓ Video đã xong' }),
      h('video', { src: `/api/agent/exports/${encodeURIComponent(j.output)}`, controls: true, className: 'agVideo' }),
      h('div', { className: 'row' }, h('button', { className: 'primary', textContent: '🎞 Đưa vào timeline', title: 'Thêm video này vào dự án đang mở để cắt ghép, thêm nhạc, chữ rồi xuất', onclick: (e) => busy(e.target, 'Đang thêm…', () => showInEditor(j).then(() => toast('Video đã nằm trong timeline của dự án này'))).catch((x) => toast(x.message, true)) }), h('button', { textContent: '📤 Đăng bài', title: 'Tự mở trình duyệt và đăng video này lên kênh TikTok, Facebook Reels bạn chọn', onclick: () => openTikTok({ name: j.output, caption: j.topic }) }), h('button', { textContent: '📂 Mở thư mục exports', onclick: () => api('/api/open-exports', { method: 'POST' }).catch((e) => toast(e.message, true)) }), h('span', { className: 'muted', textContent: j.output }))));
  }
  if (j.hasSheet) out.push(h('details', { className: 'auCard', open: !j.output }, h('summary', { textContent: 'Xem trước các cảnh' }), h('img', { className: 'agSheet', src: `/api/agent/jobs/${j.id}/file/sheet?t=${j.updatedAt}`, alt: '' })));
  return out;
}

function controls(j) {
  const run = (from, label, feedback, style) => (e) => busy(e.target, label, async () => {
    job = await api(`/api/agent/jobs/${j.id}/run`, { method: 'POST', json: { from, feedback, style } });
    renderAll();
  }).catch((x) => toast(x.message, true));
  if (j.running) return h('div', { className: 'row' }, h('button', { className: 'danger', textContent: '■ Hủy', onclick: () => api(`/api/agent/jobs/${j.id}/run`, { method: 'DELETE' }) }));
  const row = [];
  if (j.status === 'review') row.push(h('button', { className: 'primary', textContent: '▶ Tiếp tục dựng', onclick: run('design', 'Đang bắt đầu…') }));
  if (j.status === 'error') row.push(h('button', { className: 'primary', textContent: '↻ Làm tiếp', onclick: run(STEPS.find(([k]) => j.steps[k] !== 'ok')?.[0] || 'script', 'Đang chạy…') }));
  if (j.status === 'done') row.push(
    h('button', { textContent: '🎨 Làm lại với phong cách khác', title: 'AI thiết kế một phong cách mới, giữ nguyên kịch bản', onclick: run('design', 'Đang bắt đầu…', undefined, 'auto') }),
    h('button', { textContent: '🎙 Dựng lại từ giọng đọc', onclick: run('voice', 'Đang bắt đầu…') }));
  if (j.scenes && ['review', 'done', 'error'].includes(j.status)) {
    const fb = h('input', { placeholder: 'Yêu cầu viết lại (VD: ngắn hơn, bớt thuật ngữ, thêm ví dụ)', className: 'grow' });
    row.push(h('div', { className: 'row agFeedback' }, fb, h('button', { textContent: '✎ Viết lại kịch bản', onclick: (e) => (fb.value.trim() ? run('script', 'AI đang viết…', fb.value.trim())(e) : toast('Nhập yêu cầu chỉnh sửa trước', true)) })));
  }
  return h('div', { className: 'agControls' }, ...row);
}

/* Mỗi video Agent có một dự án riêng trong trình dựng: chọn video thì xem trước và timeline chuyển theo video đó. */
const projectMap = () => { try { return JSON.parse(localStorage.getItem('agProjects') || '{}'); } catch { return {}; } };
async function projectOf(j) {
  const map = projectMap();
  const all = await api('/api/projects');
  let id = all.some((p) => p.id === map[j.id]) ? map[j.id] : '';
  if (!id) {
    id = (await api('/api/projects', { method: 'POST', json: { name: `Agent: ${j.topic}`.slice(0, 60), ratio: '9:16' } })).id;
    localStorage.setItem('agProjects', JSON.stringify({ ...map, [j.id]: id }));
  }
  return id;
}

// Mở dự án của video này; dự án còn trống thì đưa video đã dựng vào timeline.
async function showInEditor(j, add) {
  if (!j.output) return;
  const id = await projectOf(j);
  if (state.project?.id !== id) await hooks.openProject(id);
  else await hooks.refreshProjects?.();
  if (add || !state.project.clips.length) await toTimeline(j.output);
}

/* Đưa file mp4 đã dựng vào dự án đang mở của video này để chỉnh tiếp trên timeline. */
async function toTimeline(name) {
  if (!state.project) throw new Error('Chưa có dự án nào đang mở');
  const projectId = state.project.id;
  const blob = await api(`/api/agent/exports/${encodeURIComponent(name)}`, { raw: true });
  const media = await api(`/api/projects/${projectId}/media?name=${encodeURIComponent(name)}`, { method: 'POST', body: blob });
  if (state.project.id !== projectId) throw new Error('Đã đổi sang dự án khác, hãy thử lại');
  if (!state.project.media.some((m) => m.id === media.id)) putMedia(media);
  addMediaClip(media, 'main');
  toast('Đã thêm video vào timeline');
}

/* ---------- Mở, đóng trang ---------- */
async function show() {
  pause();
  for (const [pageId, closeId] of [['#autoPage', '#auClose'], ['#productPage', '#prClose']]) if (!$(pageId).hidden) $(closeId).click();
  page.hidden = false;
  document.body.classList.add('auOpen');
  $('#openAgent').classList.add('primary');
  try { await loadAll(); renderAll(); } catch (e) { toast(e.message, true); }
}
function close() {
  page.hidden = true;
  document.body.classList.remove('auOpen');
  $('#openAgent').classList.remove('primary');
}
$('#openAgent').onclick = () => (page.hidden ? show() : close());
$('#agClose').onclick = close;
for (const id of ['#openAuto', '#openProducts']) $(id).addEventListener('click', () => { if (!page.hidden) close(); }, true);

on('agent', (e) => {
  if (e.step) { setupNote = e.step; if (!page.hidden && info) renderSetup(); return; }
  if (!e.job) return;
  const i = jobs.findIndex((j) => j.id === e.job.id);
  const summary = { ...e.job, scenes: undefined, log: undefined };
  if (i >= 0) jobs[i] = summary; else jobs.unshift(summary);
  const wasDone = job?.id === e.job.id && !!job.output;
  if (job?.id === e.job.id) job = e.job;
  if (job?.id === e.job.id && job.output && !wasDone && !page.hidden) showInEditor(job).catch((x) => toast(x.message, true));
  if (!page.hidden && info) { renderList(); if (job?.id === e.job.id) main.replaceChildren(...jobView()); }
});
