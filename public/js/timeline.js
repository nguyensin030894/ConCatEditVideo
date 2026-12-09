import { $, trackList, trackInfo, hasSpeaker, trackMuted, toggleTrackMute, isOverlay, addOverlay, removeOverlay, isSub, addSubRow, removeSubRow, isVoiceRow, addVoiceRow, removeVoiceRow, selectMany, selectedIds, state, on, emit, end, mediaOf, mediaUrl, duration, clipById, select, seek, commit, changed, freeStart, addMediaClip, snapFrame, clamp, touchesPrevious, transitionOf, TRANSITIONS, cutPoints, moveOverlayToMain, toast } from './core.js';

const scroll = $('#tracksScroll');
const tracks = $('#tracks');
const ruler = $('#ruler');
const lanes = $('#lanes');
const head = $('#playhead');

// Vẽ lại cột tên hàng khi số lớp phủ thay đổi.
let shape = '';
function buildRows() {
  const list = trackList();
  const next = list.map((t) => `${t.id}${trackMuted(t.id) ? ':tắt' : ''}`).join();
  if (next === shape) return;
  shape = next;
  $('#trackLabels').replaceChildren(...list.map(label));
  lanes.replaceChildren(...list.map((t) => {
    const lane = Object.assign(document.createElement('div'), { className: 'lane' });
    lane.dataset.track = t.id;
    lane.classList.toggle('silent', trackMuted(t.id));
    return lane;
  }));
}

function label(track) {
  const row = document.createElement('div');
  row.dataset.track = track.id;
  const name = Object.assign(document.createElement('span'), { textContent: track.label, title: 'Bấm để chọn tất cả clip trong hàng này (giữ Shift để chọn thêm)' });
  name.onclick = (e) => {
    const ids = state.project.clips.filter((c) => c.track === track.id).map((c) => c.id);
    if (!ids.length) return toast(`Hàng ${track.label} chưa có clip nào`);
    selectMany(e.shiftKey ? [...selectedIds(), ...ids] : ids);
    // Chọn cả hàng chữ mà khung hình chưa hiện dòng nào thì nhảy tới dòng đầu để kéo được ngay.
    const texts = ids.map(clipById).filter((c) => c.type === 'text').sort((a, b) => a.start - b.start);
    if (texts.length && !texts.some((c) => state.time >= c.start && state.time < end(c))) seek(texts[0].start + Math.min(0.5, texts[0].dur / 2));
  };
  row.append(name);
  if (hasSpeaker(track.id)) {
    const off = trackMuted(track.id);
    const speaker = Object.assign(document.createElement('button'), { className: `speaker${off ? ' off' : ''}`, textContent: off ? '🔇' : '🔊', title: `${off ? 'Bật' : 'Tắt'} tiếng hàng ${track.label}` });
    speaker.setAttribute('aria-pressed', String(off));
    speaker.onclick = () => toggleTrackMute(track.id);
    row.append(speaker);
  }
  const kind = [[isOverlay, 'lớp phủ', addOverlay, removeOverlay], [isSub, 'hàng phụ đề', addSubRow, removeSubRow], [isVoiceRow, 'hàng giọng đọc', addVoiceRow, removeVoiceRow]].find(([is]) => is(track.id));
  if (!kind) return row;
  const [is, noun, more, drop] = kind;
  const add = Object.assign(document.createElement('button'), { textContent: '+', title: `Thêm một ${noun} nữa` });
  add.onclick = () => more();
  const remove = Object.assign(document.createElement('button'), { textContent: '×', title: `Xóa ${noun} này` });
  remove.onclick = () => {
    const count = state.project.clips.filter((c) => c.track === track.id).length;
    const only = trackList().filter((t) => is(t.id)).length === 1;
    if (only && !count) return toast(`${track.label} đang trống và là ${noun} cuối cùng`);
    if (count && !confirm(`Xóa ${track.label} cùng ${count} clip trên đó? (Ctrl+Z để lấy lại)`)) return;
    drop(track.id);
  };
  row.append(add, remove);
  return row;
}

const timeAt = (clientX) => Math.max(0, (clientX - tracks.getBoundingClientRect().left) / state.zoom);

function render() {
  if (!state.project) return;
  buildRows();
  const z = state.zoom;
  const chosen = new Set(selectedIds());
  const width = Math.max(scroll.clientWidth, (duration() + 10) * z);
  tracks.style.width = `${width}px`;
  const step = [0.5, 1, 2, 5, 10, 30, 60, 120, 300].find((s) => s * z >= 60) || 600;
  const marks = [];
  for (let t = 0; t * z < width; t += step) {
    const s = document.createElement('span');
    s.style.left = `${t * z}px`;
    s.textContent = step < 1 ? `${t.toFixed(1)}s` : `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
    marks.push(s);
  }
  ruler.replaceChildren(...marks);
  for (const lane of lanes.children) {
    lane.replaceChildren(...state.project.clips.filter((c) => c.track === lane.dataset.track).map((c) => {
      const el = document.createElement('div');
      el.className = `clip t-${c.type}${chosen.has(c.id) ? ' selected' : ''}`;
      el.dataset.id = c.id;
      el.style.left = `${c.start * z}px`;
      el.style.width = `${Math.max(4, c.dur * z)}px`;
      const media = c.mediaId && mediaOf(c);
      const picture = c.type === 'audio' && media?.type === 'video' ? media.wave : media?.thumb;
      if (picture) el.style.backgroundImage = `url("${mediaUrl(picture)}")`;
      else if (media?.type === 'image') el.style.backgroundImage = `url("${mediaUrl(media.file)}")`;
      const label = document.createElement('span');
      label.textContent = c.type === 'text' ? c.text : media?.name || 'Thiếu file';
      el.append(label, Object.assign(document.createElement('i'), { className: 'l' }), Object.assign(document.createElement('i'), { className: 'r' }));
      return el;
    }));
    if (lane.dataset.track === 'main' || isOverlay(lane.dataset.track)) lane.append(...joints(lane.dataset.track, z));
  }
  movePlayhead();
}

// Nút ở mỗi điểm nối giữa hai clip sát nhau để chọn chuyển cảnh.
function joints(track, z) {
  return state.project.clips.filter((c) => c.track === track && touchesPrevious(c)).map((c) => {
    const tr = transitionOf(c);
    const button = document.createElement('b');
    button.className = `joint${tr ? ' on' : ''}`;
    button.dataset.id = c.id;
    button.style.left = `${c.start * z}px`;
    button.textContent = tr ? '⋈' : '+';
    button.title = tr ? `Chuyển cảnh: ${TRANSITIONS[tr.type]}` : 'Thêm chuyển cảnh';
    return button;
  });
}

// Thanh đỏ hút vào điểm cắt khi kéo tới gần (giữ Alt để kéo tự do).
function snapTime(e) {
  const t = timeAt(e.clientX);
  if (e.altKey) return t;
  let best = t;
  let distance = 12;
  for (const p of cutPoints()) {
    const d = Math.abs(p - t) * state.zoom;
    if (d < distance) { best = p; distance = d; }
  }
  return best;
}
function scrub(e) {
  seek(snapTime(e));
  drag(e, (m) => seek(snapTime(m)), () => head.classList.remove('dragging'));
  head.classList.add('dragging');
}

function movePlayhead() {
  const x = state.time * state.zoom;
  head.style.left = `${x}px`;
  head.classList.toggle('on-cut', !!state.project && state.time > 0 && cutPoints().some((p) => Math.abs(p - state.time) < 1e-3));
  if (state.playing && (x > scroll.scrollLeft + scroll.clientWidth - 40 || x < scroll.scrollLeft)) scroll.scrollLeft = x - 60;
}

// Hút vào đầu/cuối clip khác, con trỏ và mốc 0.
function snap(values, ignoreId) {
  const targets = [0, state.time, ...state.project.clips.filter((c) => c.id !== ignoreId).flatMap((c) => [c.start, end(c)])];
  let best = null;
  for (const v of values) {
    for (const t of targets) {
      const d = t - v;
      if (Math.abs(d) * state.zoom < 8 && (best === null || Math.abs(d) < Math.abs(best))) best = d;
    }
  }
  return best || 0;
}

function drag(e, move, done) {
  tracks.setPointerCapture(e.pointerId);
  const up = () => {
    tracks.removeEventListener('pointermove', move);
    tracks.removeEventListener('pointerup', up);
    tracks.removeEventListener('pointercancel', up);
    done?.();
  };
  tracks.addEventListener('pointermove', move);
  tracks.addEventListener('pointerup', up);
  tracks.addEventListener('pointercancel', up);
}

// Kéo trên chỗ trống: quét một khung để chọn nhiều clip. Chỉ bấm thì bỏ chọn và đưa con trỏ tới đó.
function marquee(e) {
  const keep = e.shiftKey || e.ctrlKey || e.metaKey ? selectedIds() : [];
  const origin = tracks.getBoundingClientRect();
  const start = { x: e.clientX - origin.left, y: e.clientY - origin.top };
  let box = null;
  let found = [];
  drag(e, (m) => {
    if (!box && Math.hypot(m.clientX - e.clientX, m.clientY - e.clientY) < 5) return;
    box ||= tracks.appendChild(Object.assign(document.createElement('div'), { id: 'marquee' }));
    const now = tracks.getBoundingClientRect();
    const x = m.clientX - now.left;
    const y = m.clientY - now.top;
    const area = { left: Math.min(x, start.x), top: Math.min(y, start.y), right: Math.max(x, start.x), bottom: Math.max(y, start.y) };
    Object.assign(box.style, { left: `${area.left}px`, top: `${area.top}px`, width: `${area.right - area.left}px`, height: `${area.bottom - area.top}px` });
    found = [...lanes.querySelectorAll('.clip')].filter((clip) => {
      const r = clip.getBoundingClientRect();
      const hit = r.left - now.left < area.right && r.right - now.left > area.left && r.top - now.top < area.bottom && r.bottom - now.top > area.top;
      clip.classList.toggle('selected', hit || keep.includes(clip.dataset.id));
      return hit;
    }).map((clip) => clip.dataset.id);
  }, () => {
    if (box) {
      box.remove();
      return selectMany([...keep, ...found]);
    }
    select(null);
    seek(snapTime(e));
  });
}

// Kéo một clip trong nhóm thì cả nhóm đi ngang cùng nhau; chỉ bấm thì chọn riêng clip đó.
function dragGroup(e, clicked) {
  const group = state.project.clips.filter((c) => state.multi.includes(c.id));
  const from = group.map((c) => c.start);
  const earliest = Math.min(...from);
  const grab = timeAt(e.clientX);
  let moved = false;
  drag(e, (m) => {
    if (!moved && Math.abs(m.clientX - e.clientX) < 4) return;
    moved = true;
    const delta = snapFrame(Math.max(-earliest, timeAt(m.clientX) - grab));
    group.forEach((c, i) => { c.start = Math.max(0, from[i] + delta); });
    changed();
  }, () => {
    if (!moved) return select(clicked.id);
    const clash = group.some((a) => state.project.clips.some((b) => !group.includes(b) && b.track === a.track && a.start < end(b) - 1e-3 && end(a) > b.start + 1e-3));
    if (clash) {
      group.forEach((c, i) => { c.start = from[i]; });
      toast('Chỗ đó đã có clip khác nên cả nhóm trở về vị trí cũ', true);
    }
    commit();
    emit('select');
  });
}

tracks.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  const joint = e.target.closest('.joint');
  if (joint) {
    const clip = clipById(joint.dataset.id);
    if (isOverlay(clip.track)) {
      if (!moveOverlayToMain(clip.track)) return toast('Chuyển cảnh chỉ dùng ở hàng Video chính. Hãy kéo các clip này xuống đó.', true);
      toast('Đã chuyển video xuống hàng Video chính để dùng chuyển cảnh (Ctrl+Z để hoàn tác)');
    }
    select(clip.id);
    seek(clip.start);
    return emit('transition');
  }
  if (e.target.closest('#playhead')) return scrub(e);
  const el = e.target.closest('.clip');
  if (!el) return e.target.closest('#ruler') ? scrub(e) : marquee(e);
  const clip = clipById(el.dataset.id);
  // Shift hoặc Ctrl + bấm: thêm hoặc bỏ clip khỏi nhóm đang chọn.
  if (e.shiftKey || e.ctrlKey || e.metaKey) {
    const ids = selectedIds();
    return selectMany(ids.includes(clip.id) ? ids.filter((id) => id !== clip.id) : [...ids, clip.id]);
  }
  if (state.multi.includes(clip.id)) return dragGroup(e, clip);
  const handle = e.target.tagName === 'I' ? e.target.className : null;
  const from = { ...clip };
  const media = clip.mediaId && mediaOf(clip);
  const limited = media && media.type !== 'image';
  const grab = timeAt(e.clientX);
  const others = () => state.project.clips.filter((c) => c.track === clip.track && c.id !== clip.id);
  let moved = false;
  let track = clip.track;
  select(clip.id);
  drag(e, (m) => {
    const delta = timeAt(m.clientX) - grab;
    if (!moved && Math.abs(delta) * state.zoom < 3 && Math.abs(m.clientY - e.clientY) < 8) return;
    moved = true;
    if (handle === 'l') {
      const prev = Math.max(0, ...others().filter((c) => end(c) <= from.start + 1e-3).map(end));
      const min = Math.max(prev, limited ? from.start - from.in / from.speed : 0);
      let start = from.start + delta;
      start = snapFrame(clamp(start + snap([start], clip.id), min, end(from) - 0.1));
      clip.start = start;
      clip.dur = end(from) - start;
      if (clip.type === 'text') {
        // Giữ chữ khớp với giọng khi cắt bớt phần đầu.
        const cut = start - from.start;
        clip.wordOffset = (from.wordOffset || 0) + cut;
        if (from.words) clip.words = from.words.map(([a, b]) => [a - cut, b - cut]);
      }
      if (limited) clip.in = Math.max(0, from.in + (start - from.start) * from.speed);
    } else if (handle === 'r') {
      const next = Math.min(Infinity, ...others().filter((c) => c.start >= end(from) - 1e-3).map((c) => c.start));
      const max = Math.min(next, limited ? from.start + (media.duration - from.in) / from.speed : Infinity);
      let stop = end(from) + delta;
      stop = clamp(stop + snap([stop], clip.id), from.start + 0.1, max);
      clip.dur = snapFrame(stop - from.start) || 0.1;
    } else {
      const lane = document.elementsFromPoint(m.clientX, m.clientY).find((x) => x.classList?.contains('lane'));
      if (lane && trackInfo(lane.dataset.track).accepts.includes(clip.type)) track = lane.dataset.track;
      const start = from.start + delta;
      clip.track = track;
      clip.start = Math.max(0, snapFrame(start + snap([start, start + clip.dur], clip.id)));
    }
    changed();
  }, () => {
    if (!moved) return;
    if (!handle) clip.start = freeStart(clip.track, clip.start, clip.dur, clip.id);
    commit();
    emit('select');
  });
});

lanes.addEventListener('dragover', (e) => e.preventDefault());
lanes.addEventListener('drop', (e) => {
  e.preventDefault();
  const media = state.project.media.find((m) => m.id === e.dataTransfer.getData('media'));
  const lane = e.target.closest('.lane');
  if (media && lane) addMediaClip(media, lane.dataset.track, timeAt(e.clientX));
});

$('#zoom').addEventListener('input', (e) => { state.zoom = Number(e.target.value); render(); });
scroll.addEventListener('wheel', (e) => {
  if (!e.ctrlKey) return;
  e.preventDefault();
  state.zoom = clamp(state.zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15), 4, 200);
  $('#zoom').value = state.zoom;
  render();
}, { passive: false });

on('change', render);
on('project', () => { shape = ''; });
on('select', render);
on('seek', movePlayhead);
on('time', movePlayhead);
addEventListener('resize', render);
