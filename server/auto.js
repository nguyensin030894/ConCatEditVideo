// Video AI theo chủ đề: mỗi video là một dự án thường kèm file auto.json ghi các bước đã làm (kịch bản, cảnh, giọng, ảnh),
// nên đóng phần mềm rồi mở lại vẫn làm tiếp được. Việc dựng timeline làm ở giao diện để dùng chung kiểu phụ đề và chữ.
import fs from 'node:fs';
import path from 'node:path';
import { DATA, EXPORTS, HttpError, createProject, getSettings, getProject, listMedia, listProjects, newId, projectDir, readJson, removeMedia, writeJson } from './store.js';
import { importUpload, register } from './media.js';
import { speakToMedia } from './narrate.js';
import { suggestIdeas, writeStory, writeVideoPost, writeThumbConcept } from './ai.js';
import * as chatgpt from './chatgpt.js';
import * as muse from './muse.js';
import * as themes from './themes.js';
import * as styles from './styles.js';
import * as flow from './flow.js';
import * as flowAccounts from './flowaccounts.js';
import { listenClips } from './speechtime.js';

const TRANSITIONS = new Set(['', 'random', 'fade', 'fadeblack', 'fadewhite', 'slideleft', 'slideright', 'wipeleft', 'wiperight', 'circleopen']);
const CHAT_SIZE = 8; // sau ngần này ảnh thì mở cuộc trò chuyện mới, ảnh mẫu gửi lại từ đầu
const RETRY_ROUNDS = 3; // vẽ xong hết thì rà lại, ảnh nào lỗi thì vẽ lại tối đa ngần này lượt
const MAX_THREADS = 6; // số cửa sổ ChatGPT tối đa chạy cùng lúc
const PAUSE = [3000, 6000]; // nghỉ giữa các ảnh cho giống người dùng bình thường

// Chống bị ChatGPT báo "giới hạn tốc độ tạo ảnh": mọi luồng của mọi video dùng chung một nhịp gửi yêu cầu (cách nhau ít nhất gap),
// và khi vẫn bị báo thì cả hệ thống cùng đợi đúng thời gian ChatGPT ghi (cộng chút dư), nới nhịp chậm lại rồi vẽ tiếp.
const GAP = 20000;
const MAX_GAP = 90000;
const MAX_COOLDOWN = 45 * 60000; // chờ lâu hơn mức này (VD hết lượt cả ngày) thì dừng hẳn
const MAX_HITS = 8; // một lần chạy bị báo quá số lần này thì dừng
const rate = { gap: GAP, next: 0, until: 0 };
const clock = (ts) => new Date(ts).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });
const mins = (ms) => (ms >= 90000 ? `${Math.ceil(ms / 60000)} phút` : `${Math.ceil(ms / 1000)} giây`);
const nap = (ms, signal) => new Promise((resolve) => {
  const t = setTimeout(resolve, ms);
  signal?.addEventListener('abort', () => { clearTimeout(t); resolve(); }, { once: true });
});
async function gate(signal, step, label) {
  for (;;) {
    if (signal.aborted) return;
    const now = Date.now();
    const slot = Math.max(rate.next, rate.until);
    if (slot <= now) { rate.next = now + rate.gap; return; }
    if (rate.until > now) step(`ChatGPT báo giới hạn tốc độ tạo ảnh, tự đợi còn ${mins(rate.until - now)} rồi vẽ tiếp…`);
    else if (slot - now > 4000) step(`${label}: giãn nhịp để không vượt giới hạn tốc độ…`);
    await nap(Math.min(slot - now, 10000) + Math.random() * 500, signal);
  }
}
// Lỗi là báo giới hạn tốc độ tạm thời thì ghi giờ nghỉ chung và trả true để nơi gọi vẽ lại sau; hết lượt lâu thì trả false.
function coolDown(e) {
  if (e.status !== 429 || !e.rate) return false;
  const wait = e.waitMs || 10 * 60000;
  if (wait > MAX_COOLDOWN) return false;
  rate.until = Math.max(rate.until, Date.now() + wait + 30000);
  rate.gap = Math.min(MAX_GAP, Math.round(rate.gap * 1.5));
  return true;
}
const eased = () => { rate.gap = Math.max(GAP, Math.round(rate.gap * 0.92)); };

const jobFile = (id) => path.join(projectDir(id), 'auto.json');
export const kindOf = (job) => (job.kind === 'motion' ? 'motion' : 'static');
// Bản cũ có chế độ người dẫn chuyện (SadTalker, đã bỏ): ô ảnh của cảnh là clip người nói, bỏ đi để vẽ ảnh lại và chuyển sang kiểu động.
export function load(id) {
  const job = readJson(jobFile(id), null);
  if (job?.presenter) {
    for (const sc of job.scenes || []) { dropMedia(id, sc.image); Object.assign(sc, { image: null, error: '' }); }
    delete job.presenter;
    Object.assign(job, { kind: 'motion', built: false });
    persist(job);
  }
  return job;
}
function persist(job) {
  job.updatedAt = Date.now();
  writeJson(jobFile(job.projectId), job);
  return job;
}
function need(id) {
  const job = load(id);
  if (!job) throw new HttpError(404, 'Dự án này không phải video AI theo chủ đề');
  return job;
}

/* ---------- Việc đang chạy nền (mỗi video một việc, nhiều video chạy song song được) ---------- */
const runs = new Map(); // projectId -> { projectId, kind, label, abort }
export const running = () => runs.size > 0;
// Có id thì dừng việc của video đó, không thì dừng tất cả.
export const cancel = (id) => { if (id) runs.get(id)?.abort.abort(); else for (const r of runs.values()) r.abort.abort(); };

// Khung hình và phong cách của video (video cũ chưa có thì lấy theo dự án và chủ đề).
const ratioOf = (job) => job.ratio || getProject(job.projectId).ratio;
const styleIdOf = (job) => job.styleId ?? themeOf(job).styleId ?? '';
const styleOf = (job) => styles.find(styleIdOf(job));

// Bản gửi ra giao diện: thêm tên file ảnh để hiện hình thu nhỏ.
export function view(job) {
  // Video người dẫn chuyện: ô "ảnh" của cảnh là clip người nói, hiện ảnh thu nhỏ của clip.
  const media = listMedia(job.projectId);
  const files = new Map(media.map((m) => [m.id, m.type === 'video' ? (m.thumb || '') : m.file]));
  const videos = new Map(media.filter((m) => m.type === 'video').map((m) => [m.id, m.file]));
  return {
    ...job,
    groupId: groupOf(job),
    ratio: ratioOf(job),
    kind: kindOf(job),
    perScene: job.perScene || themeOf(job).perScene || 5,
    styleId: styleIdOf(job),
    scenes: job.scenes.map((s) => ({ ...s, imageFile: files.get(s.image) || '', videoFile: videos.get(s.image) || '', clipFile: videos.get(s.clip) || '' })),
    thumbArtFile: files.get(job.thumbArt) || '',
    thumbReady: !!files.get(job.thumbArt),
    run: runs.has(job.projectId) ? { kind: runs.get(job.projectId).kind, label: runs.get(job.projectId).label } : null,
  };
}

function start(id, kind, work, notify) {
  if (runs.has(id)) throw new HttpError(409, 'Đang có một việc khác chạy cho video này (viết, đọc hoặc tạo ảnh). Đợi xong hoặc bấm Dừng.');
  const mine = { projectId: id, kind, label: 'Đang bắt đầu…', abort: new AbortController() };
  runs.set(id, mine);
  const tell = (extra = {}) => notify({ type: 'auto', projectId: id, job: view(load(id)), ...extra });
  const step = (label) => { mine.label = label; tell(); };
  (async () => {
    try {
      const result = await work(mine.abort.signal, step, tell);
      runs.delete(id);
      tell({ done: kind, ...result });
    } catch (e) {
      runs.delete(id);
      tell({ failed: kind, error: mine.abort.signal.aborted ? 'Đã dừng' : e.message });
    }
  })();
  return view(load(id));
}

/* ---------- Danh sách và tạo video ---------- */
export function list() {
  return listProjects().map((p) => ({ p, job: load(p.id) })).filter(({ job }) => job)
    .map(({ p, job }) => ({
      projectId: p.id, groupId: groupOf(job), name: p.name, themeId: job.themeId, themeName: job.theme?.name || '', topic: job.topic, title: job.title,
      scenes: job.scenes.length, voices: job.scenes.filter((s) => s.voice).length, images: job.scenes.filter((s) => s.image).length,
      built: !!job.built, thumb: !!job.thumbArt, post: !!job.post, updatedAt: job.updatedAt,
    })).sort((a, b) => b.updatedAt - a.updatedAt);
}

// Mỗi video thuộc một dự án (nhóm); video làm từ trước khi có nhóm thì gom chung vào nhóm 'cu'.
const groupOf = (job) => job.groupId || 'cu';

/* ---------- Cài đặt theo dự án (nhóm video): kiểu chữ phụ đề dùng chung cho mọi video của dự án ---------- */
const GROUPS = path.join(DATA, 'auto-groups.json');
const groupKey = (id) => (/^[a-z0-9_-]{1,40}$/i.test(String(id || '')) ? String(id) : null);

// Thư mục xuất của dự án: "01-0712-ten du an" (số thứ tự dự án, ngày tháng tạo, tên không dấu). Đặt một lần rồi giữ nguyên để video cùng dự án nằm chung.
const plain = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/[<>:"/\|?*\x00-\x1f.]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 50) || 'du an';

export function exportFolder(projectId) {
  const job = load(projectId);
  if (!job) return '';
  const key = groupKey(groupOf(job));
  if (!key) return '';
  const all = readJson(GROUPS, {});
  const g = (all[key] ||= { sub: null });
  if (!g.folder) {
    let name = key === 'cu' ? 'du an cu' : 'du an';
    let created = Date.now();
    try { name = getProject(key).name || name; created = fs.statSync(projectDir(key)).birthtimeMs || created; } catch { /* dự án gốc đã xóa */ }
    const no = Math.max(0, ...Object.values(all).map((x) => x.no || 0)) + 1;
    const d = new Date(created);
    const two = (n) => String(n).padStart(2, '0');
    g.no = no;
    g.folder = `${two(no)}-${two(d.getDate())}${two(d.getMonth() + 1)}-${plain(name)}`;
    writeJson(GROUPS, all);
  }
  // Mỗi video một thư mục riêng trong thư mục dự án: video, ảnh bìa và ghi chú nằm chung ở đó.
  let sub = job.exportDir;
  if (!sub) {
    const base = plain(job.title || job.topic) === 'du an' ? 'video' : plain(job.title || job.topic);
    const used = new Set(listProjects().map((p) => load(p.id)).filter((j) => j && j.projectId !== projectId && groupOf(j) === groupOf(job) && j.exportDir).map((j) => j.exportDir));
    sub = base;
    while (used.has(sub)) sub = `${base}-${newId().slice(0, 4)}`;
    job.exportDir = sub;
    persist(job);
  }
  return `${g.folder}/${sub}`;
}

export function groupGet(id) {
  const key = groupKey(id);
  if (!key) throw new HttpError(400, 'Mã dự án không hợp lệ');
  return readJson(GROUPS, {})[key] || { sub: null };
}

// sub: { font, size, look } hoặc null để về kiểu phụ đề đang chỉnh ở tab Giọng nói.
export function groupSave(id, patch) {
  const key = groupKey(id);
  if (!key) throw new HttpError(400, 'Mã dự án không hợp lệ');
  const all = readJson(GROUPS, {});
  const next = all[key] || { sub: null };
  if (typeof patch.themeId === 'string') next.themeId = patch.themeId.slice(0, 60);
  if ('sub' in patch) {
    const s = patch.sub;
    if (!s) next.sub = null;
    else {
      const look = {};
      for (const [k, v] of Object.entries(s.look && typeof s.look === 'object' ? s.look : {}).slice(0, 60)) {
        if (/^\w{1,30}$/.test(k) && (typeof v === 'number' || typeof v === 'boolean' || (typeof v === 'string' && v.length <= 120))) look[k] = v;
      }
      look.font = String(s.font ?? look.font ?? '').slice(0, 100);
      look.size = Math.min(300, Math.max(12, Math.round(Number(s.size ?? look.size) || 60)));
      next.sub = { look, perLine: Math.min(20, Math.max(2, Math.round(Number(s.perLine) || 8))) };
    }
  }
  all[key] = next;
  writeJson(GROUPS, all);
  return next;
}

export function create(themeId, topic, groupId) {
  const theme = themes.get(themeId);
  // Nhóm là dự án gốc, không phải một video: truyền vào mã của video thì lấy nhóm của video đó.
  if (/^[a-z0-9_-]{1,40}$/i.test(groupId || '')) { const own = load(groupId); if (own?.groupId && own.groupId !== groupId) groupId = own.groupId; }
  const name = String(topic || '').trim().slice(0, 80) || `Video ${theme.name}`;
  const project = createProject(name, theme.ratio);
  const job = {
    projectId: project.id, groupId: /^[a-z0-9_-]{1,40}$/i.test(groupId || '') ? groupId : project.id, themeId, theme, ratio: theme.ratio, perScene: theme.perScene, styleId: theme.styleId || '', lead: theme.lead || theme.characters?.[0]?.name || '', kind: 'static', topic: String(topic || '').trim().slice(0, 200), title: '', script: '', seconds: theme.seconds,
    voiceId: theme.voiceId || getSettings().voiceId, voiceSpeed: theme.voiceSpeed, options: { motion: theme.motion, transition: theme.transition, subtitles: theme.subtitles, musicId: theme.musicId }, scenes: [], built: false, createdAt: Date.now(),
  };
  persist(job);
  return view(job);
}

// Luôn dùng cài đặt chủ đề mới nhất; chủ đề đã bị xóa thì dùng bản chụp lúc tạo video.
// Nhân vật chính: đã chọn thì dùng, chưa chọn thì lấy nhân vật đầu tiên của chủ đề (mỗi video chỉ có một nhân vật chính).
const leadOf = (job, theme) => (job.lead && (theme.characters || []).find((c) => c.name === job.lead)) || (theme.characters || [])[0] || null;
const themeOf = (job) => { try { return themes.get(job.themeId); } catch { return job.theme; } };

export const get = (id) => view(need(id));

export async function ideas(themeId, avoid, provider) {
  return { ideas: await suggestIdeas({ theme: themes.get(themeId), avoid, provider }) };
}

/* ---------- Kịch bản và cảnh ---------- */
const sceneOf = (s) => ({ id: newId(), text: s.text, visual: s.visual, characters: s.characters, voice: null, duration: 0, image: null, error: '' });

function dropMedia(id, mediaId) {
  if (mediaId && listMedia(id).some((m) => m.id === mediaId)) removeMedia(id, mediaId);
}
// Bỏ giọng và ảnh của các cảnh cũ khi viết lại cả kịch bản.
function clearScenes(job) {
  for (const s of job.scenes) { dropMedia(job.projectId, s.voice); dropMedia(job.projectId, s.image); dropMedia(job.projectId, s.clip); }
  job.scenes = [];
}

export function script(id, { topic, seconds, provider }, notify) {
  const job = need(id);
  if (!String(topic || '').trim()) throw new HttpError(400, 'Hãy nhập chủ đề cho video');
  return start(id, 'script', async (signal, step) => {
    const theme = themeOf(job);
    const lead = leadOf(job, theme);
    const story = await writeStory({ theme, style: styleOf(job), lead: lead?.name, topic, seconds, perScene: kindOf(job) === 'motion' ? Math.min(8, job.perScene || 5) : job.perScene, speed: job.voiceSpeed, provider }, step);
    const next = load(id);
    clearScenes(next);
    Object.assign(next, { topic: String(topic).trim().slice(0, 200), seconds: Number(seconds) || theme.seconds, title: story.title, script: story.script, built: false });
    next.scenes = story.scenes.map(sceneOf);
    // Các cảnh mặc định theo nhân vật chính; người dùng có thể tự chọn thêm hoặc đổi nhân vật cho từng cảnh.
    if (lead) for (const s of next.scenes) s.characters = [lead.name];
    persist(next);
    return { guessed: story.guessed };
  }, notify);
}

// Người dùng sửa kịch bản, mô tả ảnh, giọng và các lựa chọn dựng. Cảnh đổi lời thì giọng cũ bỏ đi, cảnh đổi mô tả thì ảnh giữ nguyên tới khi tạo lại.
export function edit(id, patch) {
  const job = need(id);
  if (runs.has(id)) throw new HttpError(409, 'Đang chạy một việc cho video này, hãy bấm Dừng rồi sửa.');
  if (typeof patch.topic === 'string') job.topic = patch.topic.slice(0, 200);
  if (typeof patch.title === 'string') job.title = patch.title.slice(0, 100);
  if (patch.post && typeof patch.post === 'object') {
    const tags = Array.isArray(patch.post.hashtags) ? patch.post.hashtags : String(patch.post.hashtags || '').split(/[\s,]+/);
    job.post = {
      title: String(patch.post.title || '').slice(0, 200),
      short: String(patch.post.short || '').replace(/\s+/g, ' ').trim().slice(0, 60),
      description: String(patch.post.description || '').slice(0, 3000),
      hashtags: tags.map((t) => String(t).trim().replace(/^#*/, '#')).filter((t) => t.length > 1).slice(0, 30),
    };
  }
  if (typeof patch.voiceId === 'string' && patch.voiceId !== job.voiceId) {
    job.voiceId = patch.voiceId.slice(0, 200);
    for (const s of job.scenes) { dropMedia(id, s.voice); Object.assign(s, { voice: null, duration: 0 }); }
  }
  if (Number.isFinite(patch.voiceSpeed) && patch.voiceSpeed !== job.voiceSpeed) {
    job.voiceSpeed = Math.min(2, Math.max(0.7, patch.voiceSpeed));
    for (const s of job.scenes) { dropMedia(id, s.voice); Object.assign(s, { voice: null, duration: 0 }); }
  }
  // Đổi khung hình hoặc phong cách thì ảnh đã vẽ không còn đúng thiết lập: bỏ đi để vẽ lại.
  const newRatio = ['9:16', '16:9', '1:1'].includes(patch.ratio) && patch.ratio !== ratioOf(job) ? patch.ratio : null;
  const newStyle = typeof patch.styleId === 'string' && patch.styleId !== styleIdOf(job) && (patch.styleId === '' || styles.find(patch.styleId)) ? patch.styleId : null;
  if (newRatio) job.ratio = newRatio;
  if (newStyle !== null) job.styleId = newStyle;
  if (newRatio || newStyle !== null) {
    for (const s of job.scenes) { dropMedia(id, s.image); dropMedia(id, s.clip); Object.assign(s, { image: null, clip: null, error: '' }); }
    job.built = false;
  }
  // Kiểu video: tĩnh (ảnh + chữ + giọng đọc) hoặc động (Flow tạo clip và tự nói). Ảnh vẫn giữ; clip Flow chỉ dùng cho kiểu động.
  if (['static', 'motion'].includes(patch.kind) && patch.kind !== kindOf(job)) {
    job.kind = patch.kind;
    job.built = false;
  }
  // Nhân vật vừa chọn thành mặc định cho các video tạo sau của chủ đề.
  if (patch.lead && (themeOf(job).characters || []).some((c) => c.name === patch.lead) && themeOf(job).lead !== patch.lead) {
    try { themes.setLead(job.themeId, patch.lead); } catch { /* chủ đề đã bị xóa */ }
  }
  // Đổi nhân vật chính: ảnh/clip đã làm là của người cũ nên bỏ đi để làm lại.
  if (typeof patch.lead === 'string' && patch.lead !== (job.lead || '') && (patch.lead === '' || (themeOf(job).characters || []).some((c) => c.name === patch.lead))) {
    const prevLead = job.lead || (themeOf(job).characters || [])[0]?.name || '';
    job.lead = patch.lead;
    const before = prevLead;
    for (const s of job.scenes) {
      dropMedia(id, s.image); dropMedia(id, s.clip); Object.assign(s, { image: null, clip: null, error: '' });
      // Cảnh đang dùng nhân vật chính cũ thì đổi sang nhân vật mới; cảnh người dùng tự chọn nhân vật khác thì giữ nguyên.
      if (patch.lead) s.characters = [...new Set((s.characters || []).map((n) => (n === before || !before ? patch.lead : n)))].slice(0, 2);
      if (patch.lead && !(s.characters || []).length) s.characters = [patch.lead];
    }
    job.built = false;
  }
  if (Number.isFinite(patch.perScene)) job.perScene = Math.min(30, Math.max(2, Math.round(patch.perScene)));
  if (Number.isFinite(patch.seconds)) job.seconds = Math.min(900, Math.max(10, Math.round(patch.seconds)));
  if (patch.options && typeof patch.options === 'object') {
    const o = patch.options;
    job.options = { ...job.options,
      ...(typeof o.motion === 'boolean' && { motion: o.motion }),
      ...(typeof o.sfx === 'boolean' && { sfx: o.sfx }),
      ...(typeof o.angles === 'boolean' && { angles: o.angles }),
      ...(typeof o.subtitles === 'boolean' && { subtitles: o.subtitles }),
      ...(Number.isFinite(o.pace) && { pace: Math.min(1.5, Math.max(1, o.pace)) }),
      ...(typeof o.transition === 'string' && TRANSITIONS.has(o.transition) && { transition: o.transition }),
      ...(typeof o.musicId === 'string' && { musicId: o.musicId.slice(0, 40) }) };
    job.built = false;
  }
  if (typeof patch.built === 'boolean') job.built = patch.built;
  if (Array.isArray(patch.scenes)) {
    const old = new Map(job.scenes.map((s) => [s.id, s]));
    const names = new Set((themeOf(job).characters || []).map((c) => c.name));
    const next = patch.scenes.slice(0, 200).map((p) => {
      const text = String(p.text || '').replace(/\s+/g, ' ').trim().slice(0, 1500);
      const before = old.get(p.id);
      const scene = before ? { ...before } : sceneOf({ text, visual: '', characters: [] });
      if (before && before.text !== text) { dropMedia(id, before.voice); Object.assign(scene, { voice: null, duration: 0 }); }
      Object.assign(scene, { text, visual: String(p.visual || '').replace(/\s+/g, ' ').trim().slice(0, 800), characters: (Array.isArray(p.characters) ? p.characters : []).filter((n) => names.has(n)) });
      return scene;
    }).filter((s) => s.text);
    const kept = new Set(next.map((s) => s.id));
    for (const s of job.scenes) if (!kept.has(s.id)) { dropMedia(id, s.voice); dropMedia(id, s.image); }
    job.scenes = next;
    job.script = next.map((s) => s.text).join(' ');
    job.built = false;
  }
  persist(job);
  return view(job);
}

/* ---------- Giọng đọc ---------- */
export function voices(id, notify) {
  const job = need(id);
  if (!job.scenes.length) throw new HttpError(400, 'Chưa có kịch bản để đọc');
  return start(id, 'voice', async (signal, step) => {
    let made = 0;
    for (const [i, scene] of job.scenes.entries()) {
      if (signal.aborted) throw new HttpError(499, 'Đã dừng');
      if (scene.voice && listMedia(id).some((m) => m.id === scene.voice)) continue;
      step(`Đang tạo giọng cảnh ${i + 1}/${job.scenes.length}…`);
      const media = await speakToMedia(id, scene.text, job.voiceId || undefined, job.voiceSpeed, notify);
      const next = load(id);
      const target = next.scenes.find((s) => s.id === scene.id);
      if (!target) { dropMedia(id, media.id); continue; }
      Object.assign(target, { voice: media.id, duration: media.duration });
      next.built = false;
      persist(next);
      made++;
    }
    return { made };
  }, notify);
}

/* ---------- Ảnh ---------- */
const SHAPES = { '16:9': 'a wide horizontal 16:9 landscape image', '9:16': 'a tall vertical 9:16 portrait image', '1:1': 'a square 1:1 image' };

// Các kiểu góc máy luân phiên theo số thứ tự cảnh: hai cảnh liền nhau không bao giờ cùng góc, dù cùng bối cảnh.
const SHOTS = [
  'wide establishing shot showing the whole place',
  'medium shot at eye level',
  'close-up of the face and expression',
  'low angle looking up at the subject',
  'side profile shot',
  'extreme close-up of a meaningful detail (hands, leaves, light, an object)',
  'high angle looking down',
  'over-the-shoulder or from-behind shot looking at what the subject sees',
  'silhouette against the light, subject small in a vast landscape',
];

export function imagePrompt(theme, style, scene, ratio, withRefs, number = 0) {
  const who = (scene.characters || []).map((n) => theme.characters.find((c) => c.name === n)).filter((c) => c?.look);
  return [
    `Create ${SHAPES[ratio] || SHAPES['16:9']}, strictly in ${ratio || '16:9'} aspect ratio. Do not put any text, captions, logos or watermarks in the picture.`,
    withRefs && 'The attached reference images show the art style and the characters of this series: match them exactly.',
    style && `Visual style, identical in every image of this series. ${styles.describe(style)}`,
    theme.style && `Extra style notes: ${theme.style}`,
    who.length && `Characters, always drawn exactly like this (same face, hair, clothes and proportions): ${who.map((c) => `${c.name} - ${c.look}`).join(' ')}`,
    `Scene: ${scene.visual || scene.text}`,
    number > 0 && `Camera for this shot: ${SHOTS[(number - 1) % SHOTS.length]} (follow the camera angle written in the scene if it names one). Each image in this series must have a clearly different camera angle, distance and composition from the previous images, even when the place and characters stay the same, so no two pictures look alike.`,
    [style?.avoid, theme.avoid].some(Boolean) && `Avoid: ${[style?.avoid, theme.avoid].filter(Boolean).map((x) => x.replace(/[.\s]+$/, '')).join(', ')}.`,
    'Keep the same look as the previous images in this conversation. Reply with the image only, without commentary.',
  ].filter(Boolean).join(' ').replace(/\s+/g, ' ');
}

// Ảnh mẫu gửi cho ChatGPT: ảnh phong cách (nếu withStyle) và ảnh của đúng các nhân vật có trong cảnh (names); không truyền names thì lấy mọi nhân vật.
function refPaths(theme, style, names, withStyle = true) {
  const own = withStyle && style ? style.refs.map((f) => styles.refFile(style.id, f)) : [];
  const cast = names ? theme.characters.filter((c) => names.includes(c.name)) : theme.characters;
  const files = [...(withStyle ? theme.styleRefs : []), ...cast.flatMap((c) => c.refs)];
  return [...own, ...[...new Set(files)].map((f) => themes.refFile(theme.id, f))].slice(0, 6);
}

const pause = (signal) => new Promise((resolve) => {
  const t = setTimeout(resolve, PAUSE[0] + Math.random() * (PAUSE[1] - PAUSE[0]));
  signal.addEventListener('abort', () => { clearTimeout(t); resolve(); }, { once: true });
});

// only: tạo lại ảnh cho đúng một cảnh. Không có thì tạo cho mọi cảnh chưa có ảnh.
// threads: số cửa sổ ChatGPT chạy cùng lúc, mỗi cửa sổ vẽ dần các cảnh lấy từ chung một hàng đợi.
// fallback: ChatGPT báo giới hạn thì chuyển sang Muse vẽ nốt các ảnh còn thiếu (không đợi hết giờ chờ).
export function images(id, { only, all, show, threads, fallback }, notify) {
  const job = need(id);
  // all: tạo lại toàn bộ — bỏ ảnh và clip hiện có của mọi cảnh rồi vẽ lại từ đầu.
  if (all && !only) {
    for (const s of job.scenes) { dropMedia(id, s.image); dropMedia(id, s.clip); Object.assign(s, { image: null, clip: null, error: '' }); }
    job.built = false;
    persist(job);
  }
  const todo = job.scenes.filter((s) => (only ? s.id === only : !s.image || !listMedia(id).some((m) => m.id === s.image)));
  if (!todo.length) throw new HttpError(400, 'Mọi cảnh đã có ảnh');
  const count = Math.min(todo.length, Math.max(1, Math.min(MAX_THREADS, Math.round(Number(threads)) || 1)));
  return start(id, 'images', async (signal, step) => {
    const theme = themeOf(job);
    const style = styleOf(job);
    const ratio = ratioOf(job);
    // Một việc nặng lỗi nghiêm trọng (hết lượt, cần đăng nhập) thì dừng mọi luồng còn lại.
    let inner = new AbortController();
    signal.addEventListener('abort', () => inner.abort(), { once: true });
    // ChatGPT đang hết lượt (đã ghi giờ dùng lại): không mở ChatGPT, có Muse thì chuyển thẳng sang Muse.
    const blocked = chatgpt.blockedUntil();
    if (blocked && !fallback) throw new HttpError(429, `ChatGPT hết lượt vẽ ảnh, dùng lại được lúc ${clock(blocked)}. Bật Muse dự phòng để vẽ ngay.`);
    let workers = [];
    let release = () => {};
    if (blocked) step(`ChatGPT hết lượt vẽ ảnh đến ${clock(blocked)}, chuyển sang Muse…`);
    else {
      step(count > 1 ? `Mở ${count} cửa sổ ChatGPT…` : 'Mở ChatGPT…');
      ({ workers, release } = await chatgpt.session({ show: !!show, signal: inner.signal, count }));
    }
    let queue = [...todo];
    let made = 0;
    let hits = 0;
    let fatal = blocked ? Object.assign(new HttpError(429, 'ChatGPT hết lượt vẽ ảnh'), { rate: true }) : null;
    let busy = Promise.resolve(); // ghi ảnh vào dự án lần lượt, tránh hai luồng cùng sửa một file
    const locked = (fn) => (busy = busy.then(fn, fn));

    // viaGpt: luồng ChatGPT (theo nhịp chung và giờ nghỉ của ChatGPT); false là luồng Muse.
    const lane = async (g, index, retry, viaGpt = true) => {
      let inChat = retry ? CHAT_SIZE : 0; // lượt vẽ lại thì mở cuộc trò chuyện mới cho sạch
      let first = true;
      const sent = new Set(); // nhân vật đã gửi ảnh mẫu trong cuộc trò chuyện hiện tại
      const tag = count > 1 ? `[luồng ${index + 1}] ` : '';
      while (!inner.signal.aborted) {
        const scene = queue.shift();
        if (!scene) return;
        first = false;
        const number = job.scenes.findIndex((s) => s.id === scene.id) + 1;
        const label = `${tag}cảnh ${number}/${job.scenes.length}`;
        if (viaGpt) await gate(inner.signal, step, label);
        else inChat = CHAT_SIZE; // Muse: mỗi cảnh một cuộc trò chuyện mới để ảnh của lệnh trước không lẫn sang cảnh sau
        if (inner.signal.aborted) return;
        try {
          if (inChat >= CHAT_SIZE) { step(`${tag}Mở cuộc trò chuyện mới…`); await g.fresh(); inChat = 0; }
          step(`Tạo ảnh ${label}…`);
          // Chỉ gửi ảnh mẫu của nhân vật có trong cảnh này (đầu cuộc trò chuyện kèm cả ảnh phong cách); nhân vật mới xuất hiện giữa chừng thì gửi bổ sung.
          const chars = scene.characters || [];
          if (inChat === 0) sent.clear();
          const sendRefs = inChat === 0 ? refPaths(theme, style, chars) : (chars.some((n) => !sent.has(n)) ? refPaths(theme, style, chars.filter((n) => !sent.has(n)), false) : []);
          const { bytes, ext } = await g.image({
            prompt: imagePrompt(theme, style, scene, ratio, sendRefs.length > 0, number),
            refs: sendRefs,
            onStep: (s) => step(`${label}: ${s}`),
          });
          await locked(async () => {
            const mediaId = newId();
            const file = `${mediaId}.${ext}`;
            fs.writeFileSync(path.join(projectDir(id), 'media', file), bytes);
            const media = await register(id, { id: mediaId, name: `Cảnh ${number}`, type: 'image', file }, notify);
            const next = load(id);
            const target = next.scenes.find((s) => s.id === scene.id);
            if (!target) { dropMedia(id, media.id); return; }
            dropMedia(id, target.image);
            dropMedia(id, target.clip); Object.assign(target, { image: media.id, clip: null, error: '' });
            next.built = false;
            persist(next);
            made++;
            notify({ type: 'auto', projectId: id, job: view(next) });
          });
          for (const n of chars) sent.add(n);
          inChat++;
          eased();
        } catch (e) {
          // Báo giới hạn tốc độ: xếp cảnh này lại hàng đợi, cả hệ thống đợi đủ giờ ChatGPT ghi rồi vẽ tiếp.
          // Có Muse dự phòng thì gặp giới hạn là chuyển ngay, không đợi.
          if (viaGpt && e.rate && e.waitMs >= 30 * 60000) chatgpt.setBlock(Date.now() + e.waitMs);
          if (viaGpt && fallback && e.rate) { fatal = e; inner.abort(); return; }
          if (viaGpt && coolDown(e) && ++hits <= MAX_HITS) { queue.unshift(scene); inChat = CHAT_SIZE; continue; }
          // Hết lượt, cần đăng nhập hay bị dừng thì không thử tiếp; lỗi riêng một ảnh thì làm các ảnh còn lại.
          if ([409, 429, 499].includes(e.status)) {
            if (!fatal && (e.status !== 499 || signal.aborted)) fatal = e;
            inner.abort();
            return;
          }
          await locked(() => {
            const next = load(id);
            const target = next.scenes.find((s) => s.id === scene.id);
            if (target) { target.error = e.message.slice(0, 300); persist(next); }
            notify({ type: 'auto', projectId: id, job: view(next) });
          });
        }
      }
    };

    // Rà lại: sau mỗi lượt, cảnh nào còn thiếu ảnh (do lỗi) thì xếp lại hàng đợi và vẽ lại, tối đa RETRY_ROUNDS lượt.
    const missing = () => {
      const ok = new Set(listMedia(id).map((m) => m.id));
      const now = load(id);
      return todo.filter((t) => { const s = now.scenes.find((x) => x.id === t.id); return s && !(s.image && ok.has(s.image)); });
    };
    try {
      for (let round = 0; round <= RETRY_ROUNDS && !inner.signal.aborted && !blocked; round++) {
        if (round > 0) {
          queue = missing();
          if (!queue.length) break;
          step(`Rà lại: vẽ lại ${queue.length} ảnh bị lỗi (lần ${round}/${RETRY_ROUNDS})…`);
          await pause(inner.signal);
          workers.length = Math.min(workers.length, queue.length); // ít ảnh thì không cần mở hết các cửa sổ
        }
        await Promise.all(workers.map((g, index) => lane(g, index, round > 0)));
      }
      // ChatGPT hết lượt: Muse vẽ nốt các cảnh còn thiếu.
      if (fallback && fatal?.rate && !signal.aborted) {
        const until = chatgpt.blockedUntil();
        step(until ? `ChatGPT hết lượt vẽ ảnh đến ${clock(until)}, chuyển sang Muse…` : 'ChatGPT đang giới hạn tạo ảnh, chuyển sang Muse…');
        fatal = null;
        inner = new AbortController();
        signal.addEventListener('abort', () => inner.abort(), { once: true });
        queue = missing();
        const m = await muse.session({ show: !!show, signal: inner.signal, count: Math.max(1, Math.min(count, queue.length)) });
        try {
          await Promise.all(m.workers.map((w, index) => lane(w, index, true, false)));
        } finally {
          m.release();
        }
      }
    } finally {
      release();
    }
    if (fatal) throw fatal;
    if (signal.aborted) throw new HttpError(499, 'Đã dừng');
    return { made, failed: missing().length };
  }, notify);
}

// Người dùng tự đưa ảnh của mình vào một cảnh (khi ChatGPT không vẽ được).
export async function ownImage(id, sceneId, req, name, notify) {
  const job = need(id);
  if (!job.scenes.some((s) => s.id === sceneId)) throw new HttpError(404, 'Không tìm thấy cảnh này');
  const media = await importUpload(id, req, name, notify);
  if (media.type !== 'image') { dropMedia(id, media.id); throw new HttpError(400, 'Hãy chọn một file ảnh'); }
  const next = load(id);
  const target = next.scenes.find((s) => s.id === sceneId);
  dropMedia(id, target.image);
  dropMedia(id, target.clip); Object.assign(target, { image: media.id, clip: null, error: '' });
  next.built = false;
  persist(next);
  return view(next);
}

/* ---------- Video từ ảnh bằng Google Flow ---------- */
// Mỗi cảnh đã có ảnh (bước 5) được Flow làm thành một clip: ảnh là khung hình đầu. speech: Flow tự nói lời của cảnh bằng giọng của Flow.
export const speech = (id) => listenClips(id, need(id).scenes);

export function flowVideos(id, { only, quality, show, threads }, notify) {
  const job = need(id);
  const speech = true; // video động: Flow tự nói lời của cảnh, không dùng giọng đọc
  const has = (s) => s.clip && listMedia(id).some((m) => m.id === s.clip);
  const ready = (s) => s.image && listMedia(id).some((m) => m.id === s.image && m.type === 'image');
  const todo = job.scenes.filter((s) => (only ? s.id === only : !has(s)));
  if (!todo.length) throw new HttpError(400, 'Mọi cảnh đã có video Flow');
  if (todo.some((s) => !ready(s))) throw new HttpError(400, 'Cần có ảnh cho mọi cảnh trước khi tạo video bằng Flow (bước 5)');
  if (!speech && todo.some((s) => !s.voice)) throw new HttpError(400, 'Cần tạo giọng đọc (bước 4) cho mọi cảnh trước. Hoặc tick "Cho nhân vật nói lời thoại bằng giọng Flow" để bỏ qua bước giọng đọc.');
  const q = quality === '720p' ? '720p' : '360p';
  job.flow = { ...job.flow, quality: q, speech: true };
  persist(job);
  return start(id, 'flow', async (signal, step) => {
    const theme = themeOf(job);
    const dir = path.join(projectDir(id), 'media');
    // Mỗi lượt chạy dùng cửa sổ và dự án Flow mới, đóng cửa sổ Flow cũ để không lẫn video của lượt trước.
    // Tài khoản hết tín dụng thì tự chuyển sang tài khoản kế tiếp còn đủ.
    const count = Math.max(1, Math.min(4, todo.length, Math.round(Number(threads)) || 1));
    const inner = new AbortController();
    signal.addEventListener('abort', () => inner.abort(), { once: true });
    const lanes = []; // { account, session } đang dùng của từng luồng
    const left = new Map(); // tài khoản -> tín dụng còn lại trong lượt này (null: chưa rõ, -1: không dùng được)
    const cleaned = new Set();
    let made = 0;
    let failed = 0;
    let fatal = null;
    let busy = Promise.resolve(); // ghi video vào dự án lần lượt, tránh hai luồng cùng sửa một file
    const locked = (fn) => (busy = busy.then(fn, fn));
    let opening = Promise.resolve(); // chọn tài khoản và mở cửa sổ lần lượt
    const queued = (fn) => (opening = opening.then(fn, fn));
    const queue = job.scenes.map((scene, i) => ({ scene, i })).filter(({ scene }) => todo.some((s) => s.id === scene.id));
    const pick = async (cost) => {
      for (const acc of flowAccounts.all()) {
        if (!left.has(acc.id)) {
          step(`Kiểm tra tín dụng ${acc.name}…`);
          try { left.set(acc.id, (await flow.credits(acc.id)).credits); }
          catch (err) { left.set(acc.id, err.status === 409 ? -1 : null); }
        }
        const have = left.get(acc.id);
        if (have === null || have >= cost) return acc;
      }
      return null;
    };
    // Trả về cửa sổ đúng tài khoản cho luồng này, hoặc null khi không còn tài khoản đủ tín dụng.
    const windowFor = (lane, cost) => queued(async () => {
      const acc = await pick(cost);
      if (!acc) return null;
      if (lanes[lane]?.account !== acc.id) {
        lanes[lane]?.session.release(false);
        const old = cleaned.has(acc.id) ? [] : await flow.tabs(acc.id);
        step(`Mở Google Flow (${acc.name})…`);
        lanes[lane] = { account: acc.id, session: await flow.session({ show: !!show, signal: inner.signal, own: true, slot: lane, account: acc.id }) };
        await flow.closeTabs(acc.id, old);
        cleaned.add(acc.id);
      }
      if (left.get(acc.id) !== null) left.set(acc.id, left.get(acc.id) - cost);
      return { acc, worker: lanes[lane].session.worker };
    });
    const run = async (lane) => {
      const tag = count > 1 ? `[luồng ${lane + 1}] ` : '';
      while (!inner.signal.aborted) {
        const item = queue.shift();
        if (!item) return;
        const { scene, i } = item;
        const cur = load(id).scenes.find((s) => s.id === scene.id) || scene;
        const image = listMedia(id).find((m) => m.id === cur.image);
        const voice = listMedia(id).find((m) => m.id === cur.voice);
        // Có giọng thì lấy theo giọng; Flow tự nói mà chưa có giọng thì ước theo số chữ (khoảng 3 chữ mỗi giây).
        const spoken = voice?.duration || String(cur.text || '').trim().split(/\s+/).length / 3;
        const seconds = Math.max(3, Math.min(10, Math.ceil(spoken + (speech ? 1.5 : 0.6))));
        const cost = seconds * (q === '720p' ? 3 : 1);
        const win = await windowFor(lane, cost);
        if (!win) {
          queue.unshift(item);
          fatal = Object.assign(new HttpError(429, `Không còn tài khoản Flow nào đủ tín dụng (cảnh ${i + 1} cần ${cost}). Thêm tài khoản hoặc đợi tín dụng được làm mới.`), { rate: true });
          inner.abort();
          return;
        }
        const label = `${tag}Cảnh ${i + 1}/${job.scenes.length} (${win.acc.name})`;
        step(`${label}: Flow đang làm video (khoảng 1-3 phút)…`);
        const mediaId = newId();
        const file = `${mediaId}.mp4`;
        let error = '';
        let media = null;
        try {
          const who = (cur.characters || []).map((n) => theme.characters.find((c) => c.name === n)).find((c) => c?.look);
          const person = who ? (/\bmale\b/i.test(who.look) && !/\bfemale\b/i.test(who.look) ? 'The man' : /\bfemale\b/i.test(who.look) ? 'The woman' : 'The person') : 'The person';
          const prompt = flow.promptOf({ motion: cur.visual ? `Bring this scene to life: ${cur.visual.slice(0, 300)}. Natural camera movement.` : '', speech: speech ? cur.text : '', character: person });
          const { bytes } = await win.worker.video({ image: path.join(dir, image.file), prompt, seconds, ratio: ratioOf(job) === '16:9' ? '16:9' : '9:16', quality: q, onStep: (m) => step(`${label}: ${m}`) });
          fs.writeFileSync(path.join(dir, file), bytes);
          await locked(async () => { media = await register(id, { id: mediaId, name: `Flow cảnh ${i + 1}`, type: 'video', file }, notify); });
          if (left.get(win.acc.id) !== null) flowAccounts.setInfo(win.acc.id, { credits: Math.max(0, left.get(win.acc.id)) });
        } catch (e) {
          fs.rmSync(path.join(dir, file), { force: true });
          if (inner.signal.aborted) return;
          // Tài khoản này không đủ: làm lại cảnh bằng tài khoản khác.
          if (e.rate) {
            left.set(win.acc.id, cost - 1);
            step(`${win.acc.name} không đủ tín dụng, chuyển tài khoản khác…`);
            queue.unshift(item);
            continue;
          }
          error = e.message;
        }
        await locked(() => {
          const next = load(id);
          const target = next.scenes.find((s) => s.id === scene.id);
          if (!target) { if (media) dropMedia(id, media.id); return; }
          if (media) { dropMedia(id, target.clip); Object.assign(target, { clip: media.id, error: '' }); made++; next.built = false; } else { target.error = error; failed++; }
          persist(next);
          notify({ type: 'auto', projectId: id, job: view(next) });
        });
      }
    };
    try {
      await Promise.all(Array.from({ length: count }, (_, n) => run(n)));
    } finally {
      for (const l of lanes) l?.session.release(failed > 0);
    }
    // Hết tín dụng: ghi cảnh báo lên mọi cảnh chưa tạo được.
    if (fatal) {
      const next = load(id);
      for (const { scene } of queue) {
        const target = next.scenes.find((s) => s.id === scene.id);
        if (target) target.error = 'Không đủ tín dụng Flow, cảnh này chưa được tạo video';
      }
      persist(next);
      notify({ type: 'auto', projectId: id, job: view(next) });
    }
    if (fatal) throw fatal;
    if (signal.aborted) throw new HttpError(499, 'Đã dừng');
    return { made, failed };
  }, notify);
}

/* ---------- Ảnh bìa (thumbnail) và ghi chú đăng bài ---------- */
// Chữ trên ảnh bìa do chính ChatGPT vẽ vào ảnh (phần mềm không gắn chữ); chỉ đưa nội dung chữ và màu chủ đạo, kiểu chữ để ChatGPT tự sáng tạo.
const shortTitle = (text) => String(text || '').replace(/\s+/g, ' ').trim().split(' ').slice(0, 7).join(' ').slice(0, 48);

// Nhân vật đại diện của chủ đề cho ảnh bìa: nhân vật xuất hiện nhiều nhất trong video này, chưa có thì nhân vật đầu tiên của chủ đề.
function heroesOf(theme, job) {
  const uses = new Map();
  for (const sc of job.scenes) for (const n of sc.characters || []) uses.set(n, (uses.get(n) || 0) + 1);
  const known = (theme.characters || []).filter((c) => c.look || c.refs?.length);
  const lead = leadOf(job, theme);
  // Ảnh bìa lấy nhân vật chính, thêm nhân vật khác chỉ khi cảnh nào đó có dùng nhân vật đó.
  if (lead) return [lead, ...known.filter((c) => c.name !== lead.name && uses.get(c.name))].slice(0, 2);
  return known.sort((a, b) => (uses.get(b.name) || 0) - (uses.get(a.name) || 0)).slice(0, 2);
}
// Ảnh mẫu của nhân vật đại diện xếp trước để ChatGPT vẽ đúng người đó.
function thumbRefs(theme, style, heroes) {
  const own = heroes.flatMap((c) => (c.refs || []).map((f) => themes.refFile(theme.id, f)));
  return [...new Set([...own, ...refPaths(theme, style)])].slice(0, 6);
}

function thumbPrompt(theme, style, job, ratio, withRefs, concept, text, heroes, lettering) {
  const first = job.scenes.find((s) => s.visual) || job.scenes[0];
  const who = heroes;
  return [
    `Create ${SHAPES[ratio] || SHAPES['16:9']}, strictly in ${ratio || '16:9'} aspect ratio, to be the cover thumbnail of a video, with the video title written on the picture.`,
    withRefs && 'The attached reference images show the art style and the characters of this series: match them exactly.',
    style && `Visual style, identical to the rest of the series. ${styles.describe(style)}`,
    theme.style && `Extra style notes: ${theme.style}`,
    who.length && `HERO OF THE THUMBNAIL: the recurring main character of this series must be the hero of the picture, drawn exactly like the character in the attached reference images (same face, hair, clothes and proportions)${who.some((c) => c.look) ? `: ${who.map((c) => `${c.name} - ${c.look}`).join(' ')}` : ''}. Do not replace them with any other person.`,
    `Concept of the picture: ${concept || first?.visual || first?.text || job.title || job.topic}`,
    'Quality and composition: premium cinematic poster quality, ultra-detailed, tack-sharp focus on the hero subject, natural realistic textures, professional color grading with rich contrast so it pops even at small size, shallow depth of field with a softly blurred background, strong visual hierarchy with ONE clear focal subject and a readable emotion.',
    text && `Write this Vietnamese title on the picture, exactly as given, with every diacritic correct: "${text}".${lettering ? ` Dominant color of the lettering: ${lettering}.` : ''} Everything else about the typography, size, position and effects is up to you: be creative and make it look like a professional thumbnail.`,
    !text && 'Do not draw any text, letters, logos or watermarks.',
    [style?.avoid, theme.avoid].some(Boolean) && `Avoid: ${[style?.avoid, theme.avoid].filter(Boolean).map((x) => x.replace(/[.\s]+$/, '')).join(', ')}.`,
    'Reply with the image only, without commentary.',
  ].filter(Boolean).join(' ').replace(/\s+/g, ' ');
}

// ChatGPT vẽ trọn ảnh bìa gồm cả chữ tiêu đề rút gọn. Ảnh vẽ xong chính là ảnh bìa, đem đi xuất luôn.
export function thumbArt(id, { show, provider, fallback }, notify) {
  const job = need(id);
  if (!job.scenes.length) throw new HttpError(400, 'Cần có kịch bản trước khi tạo ảnh bìa');
  return start(id, 'thumb', async (signal, step) => {
    const theme = themeOf(job);
    const style = styleOf(job);
    const ratio = ratioOf(job);
    const heroes = heroesOf(theme, job);
    const refs = thumbRefs(theme, style, heroes);
    step('AI đang nghĩ ý tưởng ảnh bìa…');
    const now = load(id);
    // Không nghĩ được ý tưởng thì vẫn vẽ theo cảnh mở đầu của video.
    const idea = await writeThumbConcept({ theme, style, title: now.post?.title || now.title, topic: now.topic, script: now.script, ratio, provider, heroes }).catch(() => ({}));
    // Chữ trên ảnh: bản người dùng đã sửa, rồi tới bản AI rút gọn, cuối cùng là cắt ngắn từ tiêu đề.
    const text = String(now.post?.short || '').trim() || idea.text || shortTitle(now.post?.title || now.title || now.topic);
    // Màu chủ đạo của chữ: bảng màu của phong cách video, không có thì màu chữ phụ đề của dự án.
    const lettering = String(style?.palette || '').replace(/\s+/g, ' ').trim().slice(0, 140) || groupGet(groupOf(now)).sub?.look?.color || '';
    const draw = async (worker) => {
      step('Vẽ ảnh bìa…');
      const { bytes, ext } = await worker.image({ prompt: thumbPrompt(theme, style, load(id), ratio, refs.length > 0, idea.concept, text, heroes, lettering), refs, onStep: (s) => step(`Ảnh bìa: ${s}`) });
      const mediaId = newId();
      const file = `${mediaId}.${ext}`;
      fs.writeFileSync(path.join(projectDir(id), 'media', file), bytes);
      const media = await register(id, { id: mediaId, name: 'Ảnh bìa', type: 'image', file }, notify);
      const next = load(id);
      dropMedia(id, next.thumbArt);
      Object.assign(next, { thumbArt: media.id, thumbText: text });
      persist(next);
      return {};
    };
    const viaChatGpt = async () => {
      step('Mở ChatGPT…');
      const { workers, release } = await chatgpt.session({ show: !!show, signal, count: 1 });
      try {
        for (let hits = 0; ; hits++) {
          await gate(signal, step, 'Ảnh bìa');
          if (signal.aborted) throw new HttpError(499, 'Đã dừng');
          try {
            await draw(workers[0]);
            eased();
            return {};
          } catch (e) {
            if (e.rate && e.waitMs >= 30 * 60000) chatgpt.setBlock(Date.now() + e.waitMs);
            // Có Muse dự phòng thì không đợi hết giờ chờ.
            if (!fallback && coolDown(e) && hits < MAX_HITS) { await workers[0].fresh().catch(() => {}); continue; }
            throw e;
          }
        }
      } finally {
        release();
      }
    };
    // ChatGPT đang hết lượt hay đang phải đợi, hoặc vẽ lỗi: có Muse dự phòng thì Muse vẽ ảnh bìa.
    const blocked = chatgpt.blockedUntil();
    if (!fallback) {
      if (blocked) throw new HttpError(429, `ChatGPT hết lượt vẽ ảnh, dùng lại được lúc ${clock(blocked)}. Bật Muse dự phòng để vẽ ngay.`);
      return viaChatGpt();
    }
    if (!blocked && rate.until <= Date.now()) {
      try { return await viaChatGpt(); } catch (e) { if (signal.aborted || e.status === 499) throw e; }
    }
    step('ChatGPT chưa vẽ được ảnh bìa, chuyển sang Muse…');
    const { workers, release } = await muse.session({ show: !!show, signal, count: 1 });
    try {
      return await draw(workers[0]);
    } finally {
      release();
    }
  }, notify);
}

const thumbFileOf = (job) => {
  const m = job.thumbArt && listMedia(job.projectId).find((x) => x.id === job.thumbArt);
  return m ? path.join(projectDir(job.projectId), 'media', m.file) : '';
};
export function thumbPath(id) {
  const file = thumbFileOf(need(id));
  if (!file || !fs.existsSync(file)) throw new HttpError(404, 'Chưa có ảnh bìa');
  return file;
}

// AI viết tiêu đề, mô tả, hashtag để đăng video.
export function post(id, { provider }, notify) {
  const job = need(id);
  if (!job.scenes.length) throw new HttpError(400, 'Cần có kịch bản trước');
  return start(id, 'post', async (signal, step) => {
    step('AI viết tiêu đề, mô tả, hashtag…');
    const result = await writeVideoPost({ theme: themeOf(job), title: job.title, topic: job.topic, script: job.script || job.scenes.map((s) => s.text).join(' '), provider });
    const next = load(id);
    next.post = result;
    persist(next);
    return {};
  }, notify);
}

// Xuất xong thì bỏ thêm ảnh bìa và file ghi chú vào đúng thư mục của video.
export function afterExport(id, name) {
  const job = load(id);
  if (!job || !name) return;
  const dir = path.dirname(path.join(EXPORTS, name));
  const thumb = thumbFileOf(job);
  if (thumb && fs.existsSync(thumb)) fs.copyFileSync(thumb, path.join(dir, `thumbnail${path.extname(thumb)}`));
  const p = job.post;
  if (p && (p.title || p.description || (p.hashtags || []).length)) {
    const text = ['TIÊU ĐỀ', p.title || job.title || '', '', 'MÔ TẢ', p.description || '', '', 'HASHTAG', (p.hashtags || []).join(' ')].join('\r\n');
    fs.writeFileSync(path.join(dir, 'ghi-chu.txt'), `\uFEFF${text}\r\n`, 'utf8');
  }
}
