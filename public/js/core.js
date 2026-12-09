// Trạng thái dự án, lưu tự động, hoàn tác và các thao tác trên clip.
import { TEXT_LOOK } from './text.js';
export const $ = (s) => document.querySelector(s);
export const FPS = 30;
export const SIZES = { '9:16': [1080, 1920], '16:9': [1920, 1080], '1:1': [1080, 1080] };
export const TRACKS = [
  { id: 'text', label: 'Chữ', accepts: ['text'] },
  { id: 'sub', label: 'Phụ đề', accepts: ['text'] },
  { id: 'overlay', label: 'Lớp phủ', accepts: ['video', 'image'] },
  { id: 'main', label: 'Video chính', accepts: ['video', 'image'] },
  { id: 'sound', label: 'Tiếng gốc', accepts: ['audio'] },
  { id: 'voice', label: 'Giọng đọc', accepts: ['audio'] },
  { id: 'music', label: 'Nhạc nền', accepts: ['audio'] },
];

// Tên kiểu trùng với bộ lọc xfade của FFmpeg.
export const TRANSITIONS = {
  fade: 'Mờ chồng', fadeblack: 'Mờ qua đen', fadewhite: 'Lóe trắng',
  slideleft: 'Trượt sang trái', slideright: 'Trượt sang phải', slideup: 'Trượt lên', slidedown: 'Trượt xuống',
  wipeleft: 'Quét sang trái', wiperight: 'Quét sang phải', circleopen: 'Mở vòng tròn',
};

// "selected": một clip đang chỉnh. "multi": nhóm nhiều clip đang chọn (khi đó selected để trống).
export const state = { project: null, selected: null, multi: [], time: 0, playing: false, zoom: 40 };

/* ---------- Các hàng: lớp phủ có thể thêm bớt ---------- */
export const MAX_OVERLAYS = 8;
export const isOverlay = (track) => /^overlay[2-8]?$/.test(track);
export const overlayId = (n) => (n === 1 ? 'overlay' : `overlay${n}`);
const overlayNumber = (track) => Number(track.slice(7) || 1);
export const overlayCount = () => Math.max(state.project?.overlays || 1, ...(state.project?.clips || []).filter((c) => isOverlay(c.track)).map((c) => overlayNumber(c.track)));
export const layerOf = (track) => (track === 'main' ? 0 : isOverlay(track) ? overlayNumber(track) : -1);
export const trackInfo = (id) => {
  if (isOverlay(id)) return { id, label: overlayNumber(id) === 1 ? 'Lớp phủ' : `Lớp phủ ${overlayNumber(id)}`, accepts: ['video', 'image'] };
  if (isSub(id)) return { id, label: subNumber(id) === 1 ? 'Phụ đề' : `Phụ đề ${subNumber(id)}`, accepts: ['text'] };
  if (isVoiceRow(id) && id !== 'voice') return { id, label: `Giọng đọc ${voiceNumber(id)}`, accepts: ['audio'] };
  return TRACKS.find((t) => t.id === id);
};
// Danh sách hàng từ trên xuống: lớp phủ và phụ đề số lớn nằm trên.
const stacked = (count, id) => Array.from({ length: count }, (_, i) => trackInfo(id(count - i)));
export const trackList = () => TRACKS.flatMap((t) => {
  if (t.id === 'overlay') return stacked(overlayCount(), overlayId);
  if (t.id === 'sub') return stacked(subCount(), subId);
  // Hàng giọng đọc thêm nằm bên dưới hàng Giọng đọc chính.
  if (t.id === 'voice') return Array.from({ length: voiceCount() }, (_, i) => trackInfo(voiceRowId(i + 1)));
  return [t];
});

/* ---------- Tắt / bật tiếng cả hàng âm thanh ---------- */
export const hasSpeaker = (track) => ['sound', 'music'].includes(track) || isVoiceRow(track);
export const trackMuted = (track) => !!state.project?.mutedTracks?.includes(track);
export function toggleTrackMute(track) {
  const muted = state.project.mutedTracks || [];
  state.project.mutedTracks = trackMuted(track) ? muted.filter((t) => t !== track) : [...muted, track];
  commit();
}

/* ---------- Nhiều hàng giọng đọc (Giọng đọc, Giọng đọc 2…) ---------- */
export const MAX_VOICE_ROWS = 4;
export const isVoiceRow = (track) => /^voice[2-4]?$/.test(track);
export const voiceRowId = (n) => (n === 1 ? 'voice' : `voice${n}`);
const voiceNumber = (track) => Number(track.slice(5) || 1);
export const voiceCount = () => Math.max(state.project?.voiceRows || 1, ...(state.project?.clips || []).filter((c) => isVoiceRow(c.track)).map((c) => voiceNumber(c.track)));

export function addVoiceRow() {
  const count = voiceCount();
  if (count >= MAX_VOICE_ROWS) return toast(`Tối đa ${MAX_VOICE_ROWS} hàng giọng đọc`, true);
  state.project.voiceRows = count + 1;
  commit();
  emit('select');
  return voiceRowId(count + 1);
}

export function removeVoiceRow(track) {
  const number = voiceNumber(track);
  const count = voiceCount();
  state.project.clips = state.project.clips.filter((c) => c.track !== track);
  for (const c of state.project.clips) {
    if (isVoiceRow(c.track) && voiceNumber(c.track) > number) c.track = voiceRowId(voiceNumber(c.track) - 1);
  }
  state.project.voiceRows = Math.max(1, count - 1);
  state.project.mutedTracks = (state.project.mutedTracks || []).filter((t) => t !== track);
  state.selected = null;
  state.multi = [];
  commit();
  seek(state.time);
  emit('select');
}

/* ---------- Nhiều hàng phụ đề ---------- */
export const MAX_SUBS = 8;
export const isSub = (track) => /^sub[2-8]?$/.test(track);
export const subId = (n) => (n === 1 ? 'sub' : `sub${n}`);
export const subNumber = (track) => Number(track.slice(3) || 1);
export const subCount = () => Math.max(state.project?.subRows || 1, ...(state.project?.clips || []).filter((c) => isSub(c.track)).map((c) => subNumber(c.track)));

export function addSubRow() {
  const count = subCount();
  if (count >= MAX_SUBS) return toast(`Tối đa ${MAX_SUBS} hàng phụ đề`, true);
  state.project.subRows = count + 1;
  commit();
  emit('select');
  return subId(count + 1);
}

export function removeSubRow(track) {
  const number = subNumber(track);
  const count = subCount();
  state.project.clips = state.project.clips.filter((c) => c.track !== track);
  for (const c of state.project.clips) {
    if (isSub(c.track) && subNumber(c.track) > number) c.track = subId(subNumber(c.track) - 1);
  }
  state.project.subRows = Math.max(1, count - 1);
  state.selected = null;
  state.multi = [];
  commit();
  seek(state.time);
  emit('select');
}

export function addOverlay() {
  const count = overlayCount();
  if (count >= MAX_OVERLAYS) return toast(`Tối đa ${MAX_OVERLAYS} lớp phủ`, true);
  state.project.overlays = count + 1;
  commit();
  emit('select');
  return overlayId(count + 1);
}

// Xóa một lớp phủ cùng clip trên đó; các lớp phía trên dồn xuống.
export function removeOverlay(track) {
  const number = overlayNumber(track);
  const count = overlayCount();
  state.project.clips = state.project.clips.filter((c) => c.track !== track);
  for (const c of state.project.clips) {
    if (isOverlay(c.track) && overlayNumber(c.track) > number) c.track = overlayId(overlayNumber(c.track) - 1);
  }
  state.project.overlays = Math.max(1, count - 1);
  state.selected = null;
  state.multi = [];
  commit();
  seek(state.time);
  emit('select');
}

// Lớp phủ còn trống tại khoảng thời gian này; kín hết thì thêm lớp mới.
export function freeOverlay(start, dur) {
  for (let n = 1; n <= overlayCount(); n++) {
    if (!state.project.clips.some((c) => c.track === overlayId(n) && c.start < start + dur - 1e-3 && end(c) > start + 1e-3)) return overlayId(n);
  }
  return addOverlay() || 'overlay';
}

// Cầu nối cho các trang ngoài trình dựng (app.js gắn vào lúc khởi động) để mở dự án mà không phải import vòng.
export const hooks = {};

const listeners = {};
export const on = (name, fn) => (listeners[name] ||= []).push(fn);
export const emit = (name, data) => (listeners[name] || []).forEach((fn) => fn(data));

export const uid = () => Math.random().toString(36).slice(2, 10);
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const snapFrame = (t) => Math.round(t * FPS) / FPS;
export const end = (c) => c.start + c.dur;
export const mediaOf = (c) => state.project.media.find((m) => m.id === c.mediaId);
export const mediaUrl = (file) => `/media/${state.project.id}/${file}`;
export const clipById = (id) => state.project.clips.find((c) => c.id === id);
export const selectedClip = () => clipById(state.selected);
export const duration = () => Math.max(0, ...state.project.clips.map(end));
// Độ dài video đang làm: phần hình trên timeline; chưa xếp gì thì lấy video đã tải lên.
export function videoLength() {
  if (!state.project) return 0;
  const shown = Math.max(0, ...state.project.clips.filter((c) => layerOf(c.track) >= 0).map(end));
  if (shown) return shown;
  return state.project.media.find((m) => m.type === 'video' && m.duration)?.duration || 0;
}

const frameAt = (t) => Math.round(t * FPS);

// Clip đứng sát ngay trước trên hàng video chính (nơi có thể đặt chuyển cảnh).
export const previousClip = (c) => c.track === 'main'
  ? state.project.clips.find((x) => x !== c && x.track === 'main' && frameAt(end(x)) === frameAt(c.start))
  : undefined;

// Chuyển cảnh nằm ở đầu clip sau; clip trước chạy nối thêm nên tổng thời lượng không đổi.
export function transitionOf(c) {
  if (!TRANSITIONS[c.transition?.type]) return null;
  const prev = previousClip(c);
  if (!prev) return null;
  const frames = Math.min(frameAt(c.transition.dur), frameAt(c.dur), frameAt(prev.dur));
  return frames >= 2 ? { prev, type: c.transition.type, dur: frames / FPS } : null;
}

// Điểm nối trên hàng lớp phủ: hai clip đứng sát nhau.
export const touchesPrevious = (c) => state.project.clips.some((x) => x !== c && x.track === c.track && frameAt(end(x)) === frameAt(c.start));

// Chuyển cảnh chỉ chạy trên hàng video chính, nên đưa cả hàng lớp phủ xuống nếu không đè lên gì.
export function moveOverlayToMain(track = 'overlay') {
  const of = (id) => state.project.clips.filter((c) => c.track === id);
  const clash = of(track).some((a) => of('main').some((b) => a.start < end(b) - 1e-3 && end(a) > b.start + 1e-3));
  if (clash) return false;
  for (const c of of(track)) c.track = 'main';
  commit();
  return true;
}

// Các mốc cắt (đầu và cuối mọi clip).
export const cutPoints = () => [...new Set([0, ...state.project.clips.flatMap((c) => [c.start, end(c)])])].sort((a, b) => a - b);
export function jumpCut(direction) {
  const points = cutPoints();
  const next = direction > 0 ? points.find((p) => p > state.time + 0.01) : points.findLast((p) => p < state.time - 0.01);
  if (next !== undefined) seek(next);
}

export function applyTransitionToAll(source) {
  for (const c of state.project.clips) {
    if (c.track !== 'main' || !previousClip(c)) continue;
    if (source.transition) c.transition = { ...source.transition };
    else delete c.transition;
  }
  commit();
}

export function formatTime(t) {
  const m = Math.floor(t / 60);
  return `${String(m).padStart(2, '0')}:${(t - m * 60).toFixed(1).padStart(4, '0')}`;
}

export function toast(message, isError) {
  const el = document.createElement('div');
  el.className = 'toast' + (isError ? ' error' : '');
  el.textContent = message;
  $('#toasts').append(el);
  setTimeout(() => el.remove(), isError ? 9000 : 4000);
}

export async function api(url, { method = 'GET', json, body, raw } = {}) {
  const payload = json ? JSON.stringify(json) : body;
  const res = await fetch(url, {
    method,
    headers: json ? { 'Content-Type': 'application/json' } : undefined,
    body: payload,
    // Yêu cầu nhỏ vẫn được gửi xong dù cửa sổ vừa đóng (giới hạn 64 KB).
    keepalive: typeof payload === 'string' && payload.length < 15000,
  }).catch(() => {
    // fetch chỉ hỏng khi không tới được máy chủ chạy ngầm; câu gốc "Failed to fetch" người dùng không hiểu.
    throw new Error('Không kết nối được với phần mềm đang chạy ngầm. Đóng cửa sổ này, mở lại Con Cat Edit Video rồi thử lại.');
  });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `Lỗi ${res.status}`);
  return raw ? res.blob() : res.json();
}

// Việc tạo giọng theo phụ đề đang chạy ngầm (sống qua việc dựng lại bảng chi tiết).
export const speakJob = { label: '' };
export function speakShow() {
  for (const b of document.querySelectorAll('[data-speak]')) {
    b.disabled = !!speakJob.label;
    b.textContent = speakJob.label || b.dataset.speak;
  }
}

// Chạy một việc lâu: khóa nút, báo lỗi nếu có.
export async function busy(button, label, task) {
  const old = button.textContent;
  button.disabled = true;
  button.textContent = label;
  try { await task(); }
  catch (e) { toast(e.message, true); }
  finally { button.disabled = false; button.textContent = old; }
}

/* ---------- Lưu và hoàn tác ---------- */
let past = [];
let future = [];
let last = '';
let saveTimer = null;
let dirty = false;

const snapshot = () => JSON.stringify({ clips: state.project.clips, ratio: state.project.ratio, overlays: state.project.overlays || 1, subRows: state.project.subRows || 1, mutedTracks: state.project.mutedTracks || [] });

export function resetHistory() {
  past = [];
  future = [];
  last = snapshot();
}
export function commit() {
  const now = snapshot();
  if (now !== last) {
    past.push(last);
    if (past.length > 100) past.shift();
    future = [];
    last = now;
  }
  changed();
}
export function changed() {
  dirty = true;
  $('#saveState').textContent = 'Đang lưu…';
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => save().catch((e) => toast(e.message, true)), 600);
  emit('change');
}
export async function save() {
  clearTimeout(saveTimer);
  if (!dirty || !state.project) return;
  dirty = false;
  const { id, name, ratio, clips, script, voiceText, overlays, subRows, mutedTracks, topic, notes, sourceMode, links, platform, post, skillId, provider, voiceId, voiceSpeed, seconds } = state.project;
  try {
    await api(`/api/projects/${id}`, { method: 'PUT', json: { name, ratio, clips, script, voiceText, overlays, subRows, mutedTracks, topic, notes, sourceMode, links, platform, post, skillId, provider, voiceId, voiceSpeed, seconds } });
    $('#saveState').textContent = 'Đã lưu';
  } catch (e) {
    dirty = true;
    $('#saveState').textContent = 'Chưa lưu được';
    throw e;
  }
}
function travel(from, to) {
  if (!from.length) return;
  to.push(last);
  last = from.pop();
  Object.assign(state.project, JSON.parse(last));
  if (!selectedClip()) state.selected = null;
  state.multi = state.multi.filter(clipById);
  changed();
  emit('select');
}
export const undo = () => travel(past, future);
export const redo = () => travel(future, past);

/* ---------- Thao tác clip ---------- */
export function select(id) {
  state.selected = id;
  state.multi = [];
  emit('select');
}
export function selectMany(ids) {
  const list = [...new Set(ids)];
  if (list.length < 2) return select(list[0] ?? null);
  state.selected = null;
  state.multi = list;
  emit('select');
}
export const selectedIds = () => (state.multi.length ? state.multi : state.selected ? [state.selected] : []);
export const selectedClips = () => selectedIds().map(clipById).filter(Boolean);
// Phóng cả nhóm chữ cùng lúc, tính từ độ phóng lúc bắt đầu nên tỉ lệ giữa các dòng được giữ. Còn kéo dời
// thì đưa cả nhóm về chung đúng một vị trí (kể cả dòng đang lệch chỗ khác), để đồng bộ vị trí cả nhóm.
export function textGroup(clips) {
  const from = clips.map((c) => ({ c, scale: c.scale }));
  return {
    move(x, py) { for (const c of clips) Object.assign(c, { x, py: clamp(py, 0, 1) }); },
    zoom(k) { for (const s of from) s.c.scale = Math.round(clamp(s.scale * k, 0.1, 4) * 1000) / 1000; },
  };
}
export function seek(t) {
  state.time = clamp(t, 0, Math.max(duration(), 0));
  emit('seek');
}

// Tìm vị trí trống gần nhất trên một track để clip không đè lên nhau.
export function freeStart(track, start, dur, ignoreId) {
  const others = state.project.clips.filter((c) => c.track === track && c.id !== ignoreId);
  const fits = (s) => s >= 0 && others.every((c) => s + dur <= c.start + 1e-3 || s >= end(c) - 1e-3);
  const wanted = Math.max(0, start);
  const options = [wanted, 0, ...others.flatMap((c) => [end(c), c.start - dur])].filter(fits);
  return snapFrame(options.sort((a, b) => Math.abs(a - wanted) - Math.abs(b - wanted))[0] ?? Math.max(0, ...others.map(end)));
}
export const trackEnd = (track) => Math.max(0, ...state.project.clips.filter((c) => c.track === track).map(end));

export const defaults = () => ({
  in: 0, speed: 1, volume: 1, muted: false, fadeIn: 0, fadeOut: 0,
  fit: 'contain', scale: 1, x: 0, y: 0, opacity: 1, brightness: 1, contrast: 1, saturation: 1,
});

export function addMediaClip(media, track, start) {
  track ||= media.type === 'audio' ? (media.voice ? 'voice' : 'music') : 'main';
  if (!trackInfo(track).accepts.includes(media.type)) return toast('Loại file này không đặt được vào track đó', true);
  const dur = snapFrame(media.type === 'image' ? 4 : media.duration) || 1;
  const clip = { ...defaults(), id: uid(), track, type: media.type, mediaId: media.id, dur, start: freeStart(track, start ?? trackEnd(track), dur) };
  if (layerOf(track) >= 0) {
    clip.fit = 'cover';
    // Chỉ thu nhỏ lớp phủ khi bên dưới đã có video chính để đè lên.
    const below = state.project.clips.some((c) => layerOf(c.track) >= 0 && layerOf(c.track) < layerOf(track) && c.start < end(clip) && end(c) > clip.start);
    // Mỗi lớp phủ đặt lệch một chỗ để không che khuất nhau.
    const n = layerOf(track) - 1;
    if (isOverlay(track) && below) Object.assign(clip, { fit: 'contain', scale: 0.4, x: [0, 0.28, -0.28][n % 3], y: [-0.25, 0.2, 0.02][Math.floor(n / 3)] });
  }
  if (track === 'music') clip.volume = 0.3;
  state.project.clips.push(clip);
  state.selected = clip.id;
  state.multi = [];
  if (autoDetach() && canDetach(clip)) addDetachedAudio(clip);
  commit();
  emit('select');
  return clip;
}

/* ---------- Tách âm thanh ---------- */
export const autoDetach = () => localStorage.getItem('autoDetach') === '1';
export const canDetach = (c) => c?.type === 'video' && !c.muted && !!mediaOf(c)?.hasAudio;
const isFree = (track, c) => !state.project.clips.some((x) => x.track === track && x.start < end(c) - 1e-3 && end(x) > c.start + 1e-3);
// Tiếng đi kèm hình: còn nằm đúng vị trí so với clip video đã tách ra nó.
const pairedAudio = (video) => state.project.clips.filter((x) => x.linked === video.id && Math.abs(x.start - video.start) < 1e-3);

function addDetachedAudio(video) {
  // Phải đặt đúng vị trí để khớp hình, nên chọn hàng âm thanh còn trống tại đó.
  const track = ['sound', 'voice', 'music'].find((t) => isFree(t, video));
  if (!track) return toast('Các hàng âm thanh tại vị trí này đã kín, hãy dời bớt rồi tách lại', true);
  const { start, dur, speed, volume, fadeIn, fadeOut } = video;
  state.project.clips.push({ ...defaults(), id: uid(), track, type: 'audio', mediaId: video.mediaId, linked: video.id, start, dur, in: video.in, speed, volume, fadeIn, fadeOut });
  video.muted = true;
  emit('wave', mediaOf(video));
  return true;
}
// Đổi tốc độ cả nhóm, luôn tính từ trạng thái lúc bắt đầu kéo. Clip phía sau trên cùng hàng
// được dồn theo nên không đè nhau và không clip nào bị cắt mất nội dung.
export function speedGroup(clips) {
  const targets = new Set(clips.flatMap((c) => (c.type === 'video' ? [c, ...pairedAudio(c)] : [c])));
  const from = new Map(state.project.clips.map((c) => [c, { start: c.start, dur: c.dur, source: c.dur * c.speed }]));
  const pairs = state.project.clips.filter((c) => c.type === 'video').map((v) => [v, pairedAudio(v)]);
  const tracks = [...new Set([...targets].map((c) => c.track))]
    .map((track) => state.project.clips.filter((c) => c.track === track).sort((a, b) => a.start - b.start));
  return (speed) => {
    for (const list of tracks) {
      let shift = 0;
      for (const c of list) {
        const old = from.get(c);
        c.start = snapFrame(old.start + shift);
        if (!targets.has(c)) continue;
        c.speed = speed;
        c.dur = Math.max(0.1, snapFrame(old.source / speed));
        shift += c.dur - old.dur;
      }
    }
    // Tiếng đã tách luôn đi theo hình của nó.
    for (const [video, sounds] of pairs) for (const a of sounds) a.start = video.start;
  };
}
export function detachAudio(clip = selectedClip()) {
  if (!canDetach(clip)) return toast('Clip này không có tiếng để tách', true);
  if (!addDetachedAudio(clip)) return;
  commit();
  emit('select');
}
export function toggleMute(clip) {
  clip.muted = !clip.muted;
  commit();
  emit('select');
}

export const TEXT_STYLES = {
  title: { text: 'Tiêu đề của bạn', size: 96, py: 0.25, anim: 'pop' },
  sub: { text: 'Phụ đề', size: 56, py: 0.78, color: '#ffe45c' },
  box: { text: 'Nội dung nổi bật', size: 60, py: 0.6, box: true, strokeOn: false },
};
export function textClip(style, text, start, dur) {
  return { ...defaults(), ...TEXT_LOOK, ...TEXT_STYLES[style], id: uid(), track: 'text', type: 'text', text, start, dur };
}
// Bổ sung thuộc tính còn thiếu cho clip lưu từ bản cũ.
export const normalizeClip = (c) => (c.type === 'text'
  ? { ...defaults(), ...TEXT_LOOK, size: 56, py: 0.7, strokeOn: !c.box, ...c }
  : { ...defaults(), ...c });
export function addText(style) {
  const clip = textClip(style, TEXT_STYLES[style].text, freeStart('text', state.time, 3), 3);
  state.project.clips.push(clip);
  state.selected = clip.id;
  commit();
  seek(clip.start);
  emit('select');
}

export function splitClip() {
  const t = snapFrame(state.time);
  const inside = (c) => t > c.start + 0.05 && t < end(c) - 0.05;
  let targets = selectedClips().filter(inside);
  // Không chọn clip nào thì cắt video dưới con trỏ: ưu tiên hàng chính, rồi tới các lớp phủ.
  for (const track of ['main', ...Array.from({ length: overlayCount() }, (_, i) => overlayId(i + 1))]) {
    if (!targets.length) targets = state.project.clips.filter((c) => c.track === track && inside(c));
  }
  if (!targets.length) return toast('Đặt con trỏ vào giữa clip cần cắt', true);
  const cut = (c) => {
    const left = t - c.start;
    const second = { ...c, id: uid(), start: t, dur: c.dur - left, in: c.type === 'text' ? 0 : c.in + left * c.speed, fadeIn: 0 };
    delete second.transition;
    if (c.type === 'text') {
      second.wordOffset = (c.wordOffset || 0) + left;
      if (c.words) second.words = c.words.map(([a, b]) => [a - left, b - left]);
    }
    c.dur = left;
    c.fadeOut = 0;
    state.project.clips.push(second);
    return second;
  };
  for (const c of targets) {
    const sounds = c.type === 'video' ? pairedAudio(c).filter(inside) : [];
    const second = cut(c);
    // Cắt hình thì cắt luôn tiếng đã tách đang đi kèm.
    for (const a of sounds) cut(a).linked = second.id;
    state.selected = second.id;
  }
  state.multi = [];
  commit();
  emit('select');
}

export function removeClip(ripple) {
  const targets = selectedClips();
  if (!targets.length) return;
  const dropped = new Set(targets);
  let paired = false;
  // Xóa từ cuối lên để việc dồn clip phía sau không làm lệch các clip còn chờ xóa.
  for (const clip of [...targets].sort((a, b) => b.start - a.start)) {
    if (!ripple || clip.track !== 'main') continue;
    // Khi dồn clip, tiếng đã tách phải đi theo hình của nó để không lệch.
    for (const a of pairedAudio(clip)) { if (!dropped.has(a)) paired = true; dropped.add(a); }
    const later = state.project.clips.filter((c) => !dropped.has(c) && c.track === 'main' && c.start >= end(clip) - 1e-3);
    const moving = later.flatMap((c) => [c, ...pairedAudio(c)]);
    for (const c of moving) c.start = snapFrame(c.start - clip.dur);
  }
  state.project.clips = state.project.clips.filter((c) => !dropped.has(c));
  if (paired) toast('Đã xóa cả phần tiếng đi kèm (Ctrl+Z để hoàn tác)');
  else if (targets.length > 1) toast(`Đã xóa ${targets.length} clip (Ctrl+Z để hoàn tác)`);
  state.selected = null;
  state.multi = [];
  commit();
  seek(state.time);
  emit('select');
}

export function duplicateClip() {
  const targets = selectedClips().sort((a, b) => a.start - b.start);
  if (!targets.length) return;
  // Cả nhóm được chép nối tiếp sau nhóm cũ, giữ khoảng cách giữa các clip.
  const offset = Math.max(...targets.map(end)) - targets[0].start;
  const copies = targets.map((clip) => {
    const copy = { ...clip, id: uid(), start: freeStart(clip.track, clip.start + offset, clip.dur) };
    delete copy.transition;
    delete copy.linked;
    state.project.clips.push(copy);
    return copy.id;
  });
  commit();
  selectMany(copies);
}
