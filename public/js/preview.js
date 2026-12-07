// Khung xem trước: vẽ các lớp lên canvas và đồng bộ video/âm thanh theo con trỏ.
import { $, FPS, SIZES, state, emit, on, end, mediaOf, mediaUrl, duration, selectedClip, commit, changed, formatTime, clamp, transitionOf, select, api, layerOf, isSub, subNumber, selectedClips, selectedIds, textGroup, trackMuted } from './core.js';
import { isGraded } from './grade.js';
import { beautify } from './beauty.js';
import { isMotion, motionAt } from './motion.js';
import { drawText, layoutText, textState, ensureFont, fontOf } from './text.js';

const canvas = $('#preview');
const ctx = canvas.getContext('2d');
const players = new Map(); // clipId -> phần tử video/audio
const images = new Map();

const frameSize = () => SIZES[state.project.ratio];

// Trang khác (VD soạn kiểu phụ đề) có thể tạm vẽ thay cho timeline trên chính khung xem trước này.
let override = null;
export function setPreviewOverride(fn) {
  override = fn;
  if (fn) { pause(); gizmo.hidden = true; }
  requestDraw();
}

// Chữ nằm trên hàng "Chữ" được vẽ đè lên phụ đề; hàng phụ đề số lớn đè lên hàng số nhỏ.
const textRank = (c) => (isSub(c.track) ? subNumber(c.track) : 100);
const textsAt = (list) => list.filter((c) => c.type === 'text' && c.text.trim()).sort((a, b) => textRank(a) - textRank(b));

// Chuẩn bị ảnh chữ để xuất: chỉ vẽ khi hình chữ thay đổi, tải từng ảnh lên máy chủ.
export async function uploadTextFrames(onProgress, project = state.project) {
  const [W, H] = SIZES[project.ratio];
  const texts = textsAt(project.clips);
  if (!texts.length) return { layers: [] };
  // Font phải nạp xong mới chụp chữ, nếu không video xuất ra sẽ bị dùng font thay thế.
  await Promise.all(texts.map((c) => ensureFont(fontOf(c.font))));
  await document.fonts.ready;
  const session = Math.random().toString(36).slice(2, 10).padEnd(8, '0');
  const off = Object.assign(document.createElement('canvas'), { width: W, height: H });
  const g = off.getContext('2d');
  const send = async (n) => {
    const blob = await new Promise((done) => off.toBlob(done, 'image/png'));
    await api(`/api/textframes/${session}/${n}`, { method: 'POST', body: blob });
  };
  await send(0); // ảnh trống cho những lúc không có chữ
  const known = new Map();
  const layers = [];
  const first = Math.floor(Math.min(...texts.map((c) => c.start)) * FPS);
  const last = Math.round(Math.max(...texts.map(end)) * FPS);
  for (let f = first; f < last; f++) {
    const active = texts.filter((c) => Math.round(c.start * FPS) <= f && Math.round(end(c) * FPS) > f);
    if (!active.length) continue;
    const key = active.map((c) => `${c.id}:${Object.values(textState(c, f / FPS)).join(',')}`).join('|');
    let n = known.get(key);
    if (n === undefined) {
      n = known.size + 1;
      known.set(key, n);
      g.clearRect(0, 0, W, H);
      active.forEach((c) => drawText(g, c, W, H, f / FPS));
      await send(n);
      onProgress?.(Math.round(((f - first) / (last - first)) * 100));
    }
    const previous = layers.at(-1);
    if (previous?.frame === n && previous.to === f) previous.to = f + 1;
    else layers.push({ from: f, to: f + 1, frame: n });
  }
  return { session, layers };
}

function player(clip, media) {
  let el = players.get(clip.id);
  if (!el) {
    el = document.createElement(clip.type === 'video' ? 'video' : 'audio');
    el.preload = 'auto';
    el.playsInline = true;
    el.src = mediaUrl(media.proxy || media.file);
    el.addEventListener('seeked', requestDraw);
    el.addEventListener('loadeddata', requestDraw);
    players.set(clip.id, el);
  }
  return el;
}
function release(id) {
  const el = players.get(id);
  el.pause();
  el.removeAttribute('src');
  el.load();
  players.delete(id);
}
function image(media) {
  let el = images.get(media.id);
  if (!el) {
    el = new Image();
    el.onload = requestDraw;
    el.src = mediaUrl(media.file);
    images.set(media.id, el);
  }
  return el;
}

// Với mỗi clip: chuyển cảnh lúc vào (into) và lúc nối sang clip sau (out).
function junctions() {
  const into = new Map();
  const out = new Map();
  for (const c of state.project.clips) {
    const tr = transitionOf(c);
    if (!tr) continue;
    into.set(c.id, tr);
    out.set(tr.prev.id, { ...tr, next: c });
  }
  return { into, out };
}
const stopOf = (c, j) => end(c) + (j.out.get(c.id)?.dur || 0);

// Độ hiện theo hiệu ứng mờ dần; chỗ có chuyển cảnh thì chuyển cảnh thay thế.
const fade = (c, t, j) => {
  const local = t - c.start;
  let a = 1;
  if (c.fadeIn > 0 && !j.into.has(c.id)) a = Math.min(a, local / c.fadeIn);
  if (c.fadeOut > 0 && !j.out.has(c.id)) a = Math.min(a, (c.dur - local) / c.fadeOut);
  return clamp(a, 0, 1);
};
const loudness = (c, t, j) => {
  let a = fade(c, t, j);
  const into = j.into.get(c.id);
  const out = j.out.get(c.id);
  if (into) a *= clamp((t - c.start) / into.dur, 0, 1);
  if (out) a *= clamp(1 - (t - end(c)) / out.dur, 0, 1);
  return a;
};

// Chỉ giữ trình phát cho các clip đang hoặc sắp phát, nhờ vậy tốn ít RAM.
function sync() {
  const t = state.time;
  const keep = new Set();
  const j = junctions();
  for (const c of state.project.clips) {
    if (c.type !== 'video' && c.type !== 'audio') continue;
    const media = mediaOf(c);
    if (!media || media.status === 'processing') continue;
    const active = t >= c.start && t < stopOf(c, j);
    const soon = c.start > t && c.start - t < 1.5;
    if (!active && !soon) continue;
    keep.add(c.id);
    const el = player(c, media);
    const target = c.in + Math.max(0, t - c.start) * c.speed;
    if (el.playbackRate !== c.speed) el.playbackRate = c.speed;
    el.volume = c.muted || trackMuted(c.track) ? 0 : clamp(c.volume * loudness(c, t, j), 0, 1);
    if (active && state.playing) {
      if (Math.abs(el.currentTime - target) > 0.25 && !el.seeking) el.currentTime = target;
      if (el.paused && !el.ended) el.play().catch(() => {});
    } else {
      if (!el.paused) el.pause();
      if (Math.abs(el.currentTime - target) > 0.02 && !el.seeking) el.currentTime = target;
    }
  }
  for (const id of players.keys()) if (!keep.has(id)) release(id);
}

function rectOf(c, media, W, H, t) {
  const base = c.fit === 'cover' ? Math.max(W / media.width, H / media.height) : Math.min(W / media.width, H / media.height);
  const stretch = c.fit === 'stretch';
  const w = (stretch ? W : media.width * base) * c.scale;
  const h = (stretch ? H : media.height * base) * c.scale;
  const left = (W - w) / 2 + c.x * W;
  const top = (H - h) / 2 + c.y * H;
  // Ảnh tĩnh có chuyển động chậm: phóng ảnh lên rồi dời khung nhìn, cùng công thức với lúc xuất.
  if (t !== undefined && c.type === 'image' && isMotion(c.motion) && c.fit !== 'blur') {
    const { zoom, at } = motionAt(c.motion, (t - c.start) / c.dur);
    return [left - (zoom - 1) * w * at, top - (zoom - 1) * h * 0.5, w * zoom, h * zoom];
  }
  return [left, top, w, h];
}

function drawClip(g, c, t, k, W, H, j) {
  const media = mediaOf(c);
  if (!media?.width) return;
  const source = c.type === 'image' ? image(media) : players.get(c.id);
  if (!source || (c.type === 'video' ? source.readyState < 2 : !source.complete)) return;
  const color = `brightness(${c.brightness}) contrast(${c.contrast}) saturate(${c.saturation})`;
  const picture = isGraded(c.grade) ? beautify(source, c.grade, media.width, media.height) : source;
  g.save();
  g.globalAlpha = c.opacity * fade(c, t, j);
  if (c.fit === 'blur') {
    const [x, y, w, h] = rectOf({ ...c, fit: 'cover', scale: 1.08, x: 0, y: 0 }, media, W, H);
    g.filter = `blur(${Math.round((W * k) / 45)}px) ${color}`;
    g.drawImage(picture, x, y, w, h);
  }
  g.filter = color;
  g.drawImage(picture, ...rectOf(c, media, W, H, t));
  g.restore();
}

// Hai khung hình đầy đủ (clip trước, clip sau) rồi trộn theo kiểu chuyển cảnh.
const scenes = [document.createElement('canvas'), document.createElement('canvas')];
function scene(index, c, t, k, W, H, j) {
  const target = scenes[index];
  if (target.width !== canvas.width || target.height !== canvas.height) Object.assign(target, { width: canvas.width, height: canvas.height });
  const g = target.getContext('2d');
  g.setTransform(k, 0, 0, k, 0, 0);
  g.fillStyle = '#000';
  g.fillRect(0, 0, W, H);
  drawClip(g, c, t, k, W, H, j);
  return target;
}

function drawTransition(clip, tr, t, k, W, H, j) {
  const a = scene(0, tr.prev, t, k, W, H, j);
  const b = scene(1, clip, t, k, W, H, j);
  const p = clamp((t - clip.start) / tr.dur, 0, 1);
  const put = (img, x = 0, y = 0, alpha = 1) => {
    ctx.globalAlpha = alpha;
    ctx.drawImage(img, x, y, W, H);
  };
  const clipped = (path) => {
    put(a);
    ctx.save();
    ctx.beginPath();
    path();
    ctx.clip();
    put(b);
    ctx.restore();
  };
  ctx.save();
  switch (tr.type) {
    case 'fadeblack':
    case 'fadewhite': {
      // Cùng công thức trộn với xfade của FFmpeg.
      const smooth = (from, x) => { const s = clamp((x - from) / (1 - from), 0, 1); return s * s * (3 - 2 * s); };
      const wa = (1 - p) * smooth(0.8, 1 - p);
      const wb = p * (1 - smooth(0.2, 1 - p));
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, W, H);
      ctx.globalCompositeOperation = 'lighter';
      put(a, 0, 0, wa);
      put(b, 0, 0, wb);
      if (tr.type === 'fadewhite') {
        ctx.globalAlpha = clamp(1 - wa - wb, 0, 1);
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, W, H);
      }
      break;
    }
    case 'slideleft': put(a, -p * W); put(b, (1 - p) * W); break;
    case 'slideright': put(a, p * W); put(b, (p - 1) * W); break;
    case 'slideup': put(a, 0, -p * H); put(b, 0, (1 - p) * H); break;
    case 'slidedown': put(a, 0, p * H); put(b, 0, (p - 1) * H); break;
    case 'wipeleft': clipped(() => ctx.rect((1 - p) * W, 0, p * W, H)); break;
    case 'wiperight': clipped(() => ctx.rect(0, 0, p * W, H)); break;
    case 'circleopen': clipped(() => ctx.arc(W / 2, H / 2, (p * Math.hypot(W, H)) / 2, 0, Math.PI * 2)); break;
    default: put(a); put(b, 0, 0, p);
  }
  ctx.restore();
}

function draw() {
  if (!state.project) return;
  const [W, H] = frameSize();
  const k = canvas.width / W;
  ctx.setTransform(k, 0, 0, k, 0, 0);
  ctx.filter = 'none';
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, H);
  if (override) { override(ctx, W, H); gizmo.hidden = true; return; }
  const t = state.time;
  const active = state.project.clips.filter((c) => t >= c.start && t < end(c));
  const j = junctions();
  for (const c of active.filter((x) => layerOf(x.track) >= 0).sort((a, b) => layerOf(a.track) - layerOf(b.track))) {
    const tr = j.into.get(c.id);
    if (tr && t < c.start + tr.dur) drawTransition(c, tr, t, k, W, H, j);
    else drawClip(ctx, c, t, k, W, H, j);
  }
  // Khi đang dừng và chữ được chọn vừa mới bắt đầu, vẽ trạng thái hoàn chỉnh để dễ chỉnh.
  const chosen = new Set(selectedIds());
  textsAt(active).forEach((c) => drawText(ctx, c, W, H, !state.playing && chosen.has(c.id) && t - c.start < 0.36 ? undefined : Math.floor(t * FPS + 1e-6) / FPS));
  updateGizmo();
}

/* ---------- Khung chọn với 4 góc kéo ---------- */
const gizmo = Object.assign(document.createElement('div'), { id: 'gizmo', hidden: true });
gizmo.append(...['nw', 'ne', 'sw', 'se'].map((corner) => Object.assign(document.createElement('i'), { className: corner, title: 'Kéo để phóng to / thu nhỏ' })));
$('#stage').append(gizmo);

const visible = (c) => c && c.type !== 'audio' && state.time >= c.start && state.time < end(c);

// Vùng clip chiếm trên khung hình, theo tọa độ của video xuất ra: [x, y, rộng, cao].
function boundsOf(c) {
  const [W, H] = frameSize();
  if (c.type === 'text') {
    ctx.save();
    const t = layoutText(ctx, c, W, H);
    ctx.restore();
    return [t.cx - t.width / 2, t.cy - t.height / 2, t.width, t.height];
  }
  const media = mediaOf(c);
  return media?.width ? rectOf(c, media, W, H) : null;
}

// Đang chọn nhiều clip thì các dòng chữ trong nhóm được kéo và phóng cùng nhau.
const groupTexts = () => (state.multi.length ? selectedClips().filter((c) => c.type === 'text') : []);
// Clip mang khung chọn: clip đang chỉnh, hoặc dòng chữ trên cùng của nhóm đang hiện.
const anchor = () => selectedClip() || textsAt(groupTexts().filter(visible)).at(-1);
// Những clip cùng thay đổi khi kéo clip này.
const movedWith = (c) => (groupTexts().includes(c) ? groupTexts() : [c]);

function updateGizmo() {
  const c = anchor();
  const rect = !state.playing && visible(c) && boundsOf(c);
  gizmo.hidden = !rect;
  if (!rect) return;
  const [W] = frameSize();
  const k = canvas.clientWidth / W;
  // Clip lớn hơn khung thì giữ các góc ở mép khung để vẫn kéo được.
  const left = clamp(rect[0] * k, 0, canvas.clientWidth);
  const top = clamp(rect[1] * k, 0, canvas.clientHeight);
  const right = clamp((rect[0] + rect[2]) * k, 0, canvas.clientWidth);
  const bottom = clamp((rect[1] + rect[3]) * k, 0, canvas.clientHeight);
  Object.assign(gizmo.style, {
    left: `${canvas.offsetLeft + left}px`, top: `${canvas.offsetTop + top}px`,
    width: `${right - left}px`, height: `${bottom - top}px`,
  });
}

function dragOn(element, e, move, still) {
  let moved = false;
  element.setPointerCapture(e.pointerId);
  const onMove = (m) => {
    if (!moved && Math.hypot(m.clientX - e.clientX, m.clientY - e.clientY) < 3) return;
    moved = true;
    move(m);
    changed();
  };
  const up = () => {
    element.removeEventListener('pointermove', onMove);
    element.removeEventListener('pointerup', up);
    element.removeEventListener('pointercancel', up);
    if (moved) { commit(); emit('select'); } else still?.();
  };
  element.addEventListener('pointermove', onMove);
  element.addEventListener('pointerup', up);
  element.addEventListener('pointercancel', up);
}

gizmo.addEventListener('pointerdown', (e) => {
  const c = anchor();
  if (e.button !== 0 || e.target.tagName !== 'I' || !c) return;
  e.preventDefault();
  pause();
  const [W, H] = frameSize();
  const box = canvas.getBoundingClientRect();
  const cx = box.left + (0.5 + c.x) * box.width;
  const cy = box.top + (c.type === 'text' ? c.py : 0.5 + c.y) * box.height;
  const reach = (p) => Math.max(8, Math.hypot(p.clientX - cx, p.clientY - cy));
  const from = { scale: c.scale, reach: reach(e) };
  const group = textGroup(movedWith(c));
  dragOn(e.target, e, (m) => {
    let scale = clamp((from.scale * reach(m)) / from.reach, 0.1, 4);
    if (Math.abs(scale - 1) < 0.03) scale = 1;
    group.zoom(scale / from.scale);
  });
});

// Lăn chuột trên khung hình để phóng to, thu nhỏ chữ đang chọn.
let wheelTimer = null;
canvas.addEventListener('wheel', (e) => {
  if (override) return;
  const c = !state.playing && anchor();
  if (!c || c.type !== 'text' || !visible(c)) return;
  e.preventDefault();
  textGroup(movedWith(c)).zoom(e.deltaY < 0 ? 1.05 : 1 / 1.05);
  changed();
  clearTimeout(wheelTimer);
  wheelTimer = setTimeout(() => { commit(); emit('select'); }, 300);
}, { passive: false });

let queued = false;
export function requestDraw() {
  if (queued || state.playing) return;
  queued = true;
  requestAnimationFrame(() => { queued = false; draw(); });
}

export function refresh() {
  if (!state.project) return;
  sync();
  requestDraw();
  $('#time').textContent = `${formatTime(state.time)} / ${formatTime(duration())}`;
}

export function fit() {
  if (!state.project) return;
  const [W, H] = frameSize();
  const box = $('#stage');
  const s = Math.min((box.clientWidth - 24) / W, (box.clientHeight - 24) / H);
  if (s <= 0) return;
  canvas.style.width = `${W * s}px`;
  canvas.style.height = `${H * s}px`;
  canvas.width = Math.round(W * s * Math.min(devicePixelRatio, 1.5));
  canvas.height = Math.round(H * s * Math.min(devicePixelRatio, 1.5));
  requestDraw();
}

let previous = 0;
function tick(now) {
  if (!state.playing) return;
  const total = duration();
  state.time = Math.min(total, state.time + Math.min(0.1, (now - previous) / 1000));
  previous = now;
  sync();
  draw();
  $('#time').textContent = `${formatTime(state.time)} / ${formatTime(total)}`;
  emit('time');
  if (state.time >= total || state.time >= stopAt) return pause();
  requestAnimationFrame(tick);
}
let stopAt = Infinity;
export function previewRange(from, to) {
  pause();
  state.time = clamp(from, 0, duration());
  emit('seek');
  play();
  stopAt = to;
}
export function play() {
  if (!duration() || state.playing) return;
  stopAt = Infinity;
  if (state.time >= duration() - 0.05) state.time = 0;
  state.playing = true;
  gizmo.hidden = true;
  $('#play').textContent = '⏸';
  previous = performance.now();
  requestAnimationFrame(tick);
}
export function pause() {
  state.playing = false;
  $('#play').textContent = '▶';
  refresh();
}
export const toggle = () => (state.playing ? pause() : play());
export function clearPlayers() {
  for (const id of [...players.keys()]) release(id);
  images.clear();
}

// Bấm vào hình để chọn clip, giữ và kéo để di chuyển.
canvas.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || override) return;
  pause();
  const box = canvas.getBoundingClientRect();
  const [W, H] = frameSize();
  const px = ((e.clientX - box.left) / box.width) * W;
  const py = ((e.clientY - box.top) / box.height) * H;
  const hit = (c) => {
    const r = visible(c) && boundsOf(c);
    return r && px >= r[0] && px <= r[0] + r[2] && py >= r[1] && py <= r[1] + r[3];
  };
  // Lớp nằm trên cùng được ưu tiên: chữ, phụ đề, lớp phủ, rồi video chính.
  const height = (c) => (c.type === 'text' ? 100 + textRank(c) : layerOf(c.track));
  const top = state.project.clips.filter(hit).sort((a, b) => height(b) - height(a))[0];
  // Bấm trúng một dòng chữ trong nhóm đang chọn thì giữ nguyên nhóm để kéo.
  const grouped = textsAt(groupTexts().filter(hit)).at(-1);
  const c = grouped || (hit(selectedClip()) && (!top || height(selectedClip()) >= height(top)) ? selectedClip() : top);
  if (!grouped && (c?.id !== state.selected || state.multi.length)) select(c?.id ?? null);
  if (!c) return;
  const key = c.type === 'text' ? 'py' : 'y';
  const origin = { x: c.x, y: c[key] };
  // Hút vào giữa khung khi kéo gần tâm.
  const magnet = (v, center) => (Math.abs(v - center) < 0.015 ? center : v);
  const group = grouped && textGroup(groupTexts());
  dragOn(canvas, e, (m) => {
    const x = magnet(origin.x + (m.clientX - e.clientX) / box.width, 0);
    const y = origin.y + (m.clientY - e.clientY) / box.height;
    const to = c.type === 'text' ? clamp(magnet(y, 0.5), 0, 1) : magnet(y, 0);
    if (group) group.move(x, to);
    else Object.assign(c, { x, [key]: to });
  }, grouped && (() => select(c.id))); // chỉ bấm mà không kéo thì chọn riêng dòng đó
});

on('change', refresh);
document.fonts.addEventListener('loadingdone', () => { if (state.project) requestDraw(); });
on('seek', refresh);
on('select', requestDraw);
new ResizeObserver(fit).observe($('#stage'));
