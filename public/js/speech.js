// Tạo giọng đọc từ chữ (kịch bản, ô nhập, hoặc clip chữ) và chữ chạy theo giọng.
import { $, state, on, emit, api, busy, speakJob, speakShow, toast, uid, end, commit, select, selectMany, seek, freeStart, snapFrame, subId, subNumber, isSub, trackEnd, MAX_SUBS, trackInfo, videoLength, formatTime } from './core.js';
import { PRESETS, estimateWords, splitWords } from './text.js';
import { subStyle, presetStyle, captionClip, setPreviewSource } from './substyle.js';
import { voiceSpeed } from './speed.js';
import { pause } from './preview.js';
import { fitScene } from './footage.js';

const toLines = (text) => String(text).split('\n').map((l) => l.trim()).filter((l) => /[\p{L}\p{N}]/u.test(l));

for (const [id, key, initial] of [['#ttsPreset', 'ttsPreset', 'karaoke']]) {
  const select = $(id);
  select.replaceChildren(...Object.entries(PRESETS).map(([k, [label]]) => new Option(label, k)));
  select.value = PRESETS[localStorage.getItem(key)] ? localStorage.getItem(key) : initial;
  select.onchange = () => localStorage.setItem(key, select.value);
}

// Chia câu dài thành các cụm ngắn, trả về số từ của từng cụm.
function chunkSizes(count, perLine) {
  const parts = Math.ceil(count / perLine);
  const per = Math.ceil(count / parts);
  return Array.from({ length: parts }, (_, i) => Math.min(per, count - i * per)).filter((n) => n > 0);
}

export function subtitles(text, media, start, dur, { look, perLine }, group) {
  const words = splitWords(text);
  const times = media.words?.length === words.length ? media.words : estimateWords(text, 0, dur);
  const clips = [];
  let from = 0;
  let begin = 0;
  // Biết giọng nghỉ ở đâu thì ngắt dòng phụ đề đúng ở đó.
  const phrases = media.breaks?.reduce((a, b) => a + b, 0) === words.length ? media.breaks : [words.length];
  for (const n of phrases.flatMap((count) => chunkSizes(count, perLine))) {
    const next = from + n;
    const stop = next >= words.length ? dur : snapFrame(times[next][0]);
    if (stop - begin >= 0.05) {
      const clip = captionClip(words.slice(from, next).join(' '), start + begin, stop - begin, look);
      Object.assign(clip, { auto: group, words: times.slice(from, next).map(([a, b]) => [a - begin, b - begin]) });
      clips.push(clip);
      begin = stop;
    }
    from = next;
  }
  return clips;
}

const rowClips = (id) => state.project.clips.filter((c) => c.track === id);
// Hàng phụ đề đầu tiên thỏa điều kiện; hàng mới được ghi vào dự án cùng lần lưu của người gọi.
function subRow(usable) {
  const id = Array.from({ length: MAX_SUBS }, (_, i) => subId(i + 1)).find((row) => usable(rowClips(row)));
  if (id) state.project.subRows = Math.max(state.project.subRows || 1, subNumber(id));
  return id;
}

// Giọng đã nằm trên timeline mà đọc đúng nội dung này thì phụ đề khớp theo nó.
function spokenBy(text) {
  const words = splitWords(text.normalize('NFC'));
  const name = `Giọng: ${words.join(' ').slice(0, 40)}`;
  for (const clip of state.project.clips) {
    const media = state.project.media.find((m) => m.id === clip.mediaId);
    if (clip.type === 'audio' && media?.voice && media.name === name && media.words?.length === words.length) return { clip, media };
  }
  return null;
}

function addSubtitle({ text, at }) {
  pause();
  const project = state.project;
  const content = /[\p{L}\p{N}]/u.test(text) ? text.normalize('NFC') : 'Phụ đề mới';
  const spoken = spokenBy(content);
  // Chưa có giọng thì ước lượng thời gian đọc theo số chữ, ngắt dòng ở dấu câu.
  const media = spoken?.media || { breaks: content.split(/(?<=[.!?…,;:])\s+|\n+/).map((p) => splitWords(p).length).filter(Boolean) };
  const dur = spoken ? spoken.clip.dur : snapFrame(Math.max(2, splitWords(content).length * 0.32));
  const start = spoken ? spoken.clip.start : at === 'playhead' ? snapFrame(state.time) : 0;
  const lines = subtitles(content, media, start, dur, subStyle(), 'extra');
  if (!lines.length) return toast('Không tạo được phụ đề từ nội dung này', true);
  const others = project.clips.filter((c) => c.type === 'text' && c.start < start + dur && end(c) > start);
  const row = subRow((taken) => !taken.length);
  if (!row) return toast(`Đã đủ ${MAX_SUBS} hàng phụ đề, hãy xóa bớt một hàng`, true);
  // Trùng chỗ với chữ đang hiện cùng lúc thì đẩy lên trên để không đè nhau.
  let py = lines[0].py;
  while (py > 0.16 && others.some((c) => Math.abs(c.py - py) < 0.09)) py = Math.round((py - 0.1) * 100) / 100;
  const group = uid();
  const added = lines.map(({ auto, ...c }) => ({ ...c, track: row, py, captionGroup: group }));
  project.clips.push(...added);
  commit();
  seek(start + Math.min(0.5, added[0].dur / 2));
  selectMany(added.map((c) => c.id));
  const moved = py === lines[0].py ? '' : ', đặt cao hơn để không đè chữ cũ';
  toast(`Đã thêm ${added.length} dòng vào hàng ${trackInfo(row).label}${moved}`);
}
on('addSubtitle', addSubtitle);

async function synthesize(project, text, voiceId) {
  const media = await api(`/api/projects/${project.id}/speak`, { method: 'POST', json: { text, voiceId, speed: voiceSpeed() } });
  if (!project.media.some((m) => m.id === media.id)) project.media.push(media);
  return media;
}

const voiceClip = (media, start, dur, auto) => ({ id: uid(), track: 'voice', type: 'audio', mediaId: media.id, start, dur, in: 0, speed: 1, volume: 1, muted: false, fadeIn: 0, fadeOut: 0, auto });

// Đặt các đoạn giọng đã có vào hàng Giọng đọc, kèm phụ đề nếu chọn.
export function place(project, made, { at, preset, replace, track = 'voice' }) {
  // Chỉ thay giọng và phụ đề tự động cũ; hình, nhạc và các clip khác giữ nguyên dù có đánh dấu tự động.
  if (replace) project.clips = project.clips.filter((c) => !(c.auto && (c.track === 'voice' || isSub(c.track))));
  const group = uid();
  let t = at;
  for (const { text, media } of made) {
    const dur = Math.max(0.1, snapFrame(media.duration));
    const start = freeStart(track, t, dur);
    project.clips.push({ ...voiceClip(media, start, dur, group), track });
    if (preset) {
      const lines = subtitles(text, media, start, dur, preset, group);
      // Chỗ đó đã có phụ đề khác thì phụ đề của giọng sang hàng còn trống.
      const row = subRow((taken) => !lines.some((a) => taken.some((b) => a.start < end(b) - 1e-3 && end(a) > b.start + 1e-3))) || 'sub';
      project.clips.push(...lines.map((c) => ({ ...c, track: row })));
    }
    t = start + dur + 0.15;
  }
  commit();
  select(null);
  emit('media');
}

async function makeVoice({ sentences, voiceId, ...options }) {
  pause();
  const project = state.project;
  // Tạo xong toàn bộ rồi mới thay, để lỗi giữa chừng không làm mất giọng cũ.
  const made = [];
  for (const text of sentences) made.push({ text, media: await synthesize(project, text, voiceId) });
  if (state.project !== project) return;
  place(project, made, options);
  toast(`Đã thêm ${made.length} đoạn giọng đọc vào video`);
}

/* ---------- Dán nội dung, tạo giọng, nghe thử rồi mới thêm ---------- */
const player = $('#draftAudio');

/* Thanh nghe bản giọng: phát / tạm dừng, tua và thời gian */
const clock = (t) => `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const length = () => (Number.isFinite(player.duration) ? player.duration : draft?.duration || 0);
function showPlayer() {
  $('#draftPlay').textContent = player.paused ? '▶' : '⏸';
  $('#draftSeek').value = length() ? Math.round((player.currentTime / length()) * 1000) : 0;
  $('#draftTime').textContent = `${clock(player.currentTime)} / ${clock(Math.round(length()))}`;
}
for (const name of ['play', 'pause', 'ended', 'timeupdate', 'loadedmetadata', 'emptied', 'seeked']) player.addEventListener(name, showPlayer);
$('#draftPlay').onclick = () => (player.paused ? player.play().catch((e) => toast(e.message, true)) : player.pause());
$('#draftSeek').oninput = () => { player.currentTime = ($('#draftSeek').value / 1000) * length(); };
on('samplePlay', () => player.pause());
let draft = null;

const fitLimit = () => ($('#fitVideo').checked ? Math.round(videoLength() * 100) / 100 : 0);
const settingsKey = () => JSON.stringify([$('#voiceText').value.trim(), $('#voiceSelect').value, voiceSpeed(), fitLimit()]);
function showDraftState() {
  if (!draft) return;
  $('#draftState').textContent = draft.key === settingsKey()
    ? `${lengthNote()}Nghe thử, ưng thì bấm ${$('#draftAdd').textContent.slice(2)}.`
    : 'Nội dung, giọng, tốc độ hoặc độ dài video đã đổi. Bấm Tạo giọng lại để cập nhật.';
}
// So độ dài giọng vừa tạo với video.
function lengthNote() {
  const length = videoLength();
  if (!length) return '';
  const both = `Giọng ${formatTime(draft.duration)}, video ${formatTime(length)}. `;
  if (draft.duration > length + 0.1) return `${both}Giọng vẫn dài hơn video${$('#fitVideo').checked ? ' dù đã đọc 2x: hãy rút ngắn nội dung' : ''}. `;
  if (draft.fitted) return `${both}Đã tăng tốc lên ${draft.rate}x cho vừa video. `;
  if (draft.duration < length * 0.85) return `${both}Giọng ngắn hơn video, có thể thêm nội dung hoặc giảm tốc độ. `;
  return both;
}
$('#fitVideo').addEventListener('change', showDraftState);
on('change', showDraftState);
function clearDraft() {
  draft = null;
  player.pause();
  player.removeAttribute('src');
  $('#draft').hidden = true;
  $('#draftApply').hidden = true;
}
on('project', clearDraft);
// Nút ghi rõ sẽ đưa những gì vào timeline.
function nameAddButton() {
  $('#draftAdd').textContent = $('#addSubs').checked ? '＋ Thêm giọng & phụ đề vào timeline' : '＋ Thêm giọng vào timeline (không phụ đề)';
  showDraftState();
}
$('#addSubs').addEventListener('change', nameAddButton);
for (const el of [$('#voiceText'), $('#voiceSelect'), ...document.querySelectorAll('.voiceSpeed')]) {
  el.addEventListener('input', showDraftState);
}

on('narrate', ({ done, total }) => {
  $('#voiceProgress').value = total ? (done / total) * 100 : 0;
});

$('#voiceMake').onclick = () => busy($('#voiceMake'), 'Đang tạo giọng…', async () => {
  const text = $('#voiceText').value.trim();
  if (!/[\p{L}\p{N}]/u.test(text)) throw new Error('Hãy dán nội dung cần đọc, hoặc bấm "Chuyển sang giọng nói" ở tab Kịch bản AI');
  pause();
  player.pause();
  const project = state.project;
  const key = settingsKey();
  const bar = $('#voiceProgress');
  bar.hidden = false;
  bar.value = 0;
  try {
    const made = await api('/api/narrate', { method: 'POST', json: { text, voiceId: $('#voiceSelect').value, speed: voiceSpeed(), fit: fitLimit() } });
    if (state.project !== project) return;
    draft = { ...made, key };
    player.src = `/api/narrate/${made.id}/audio`;
    $('#draft').hidden = false;
    $('#draftApply').hidden = false;
    showDraftState();
    player.play().catch(() => {});
    $('#draft').scrollIntoView({ block: 'nearest' });
  } finally {
    bar.hidden = true;
  }
});

$('#draftAdd').onclick = () => busy($('#draftAdd'), 'Đang thêm…', async () => {
  if (!draft) return;
  pause();
  player.pause();
  const project = state.project;
  const { id, text } = draft;
  const media = await api(`/api/projects/${project.id}/narrate/${id}`, { method: 'POST' });
  if (state.project !== project) return;
  if (!project.media.some((m) => m.id === media.id)) project.media.push(media);
  place(project, [{ text, media }], {
    at: { playhead: state.time, end: trackEnd('voice') }[$('#voiceStart').value] ?? 0,
    preset: $('#addSubs').checked ? subStyle() : null,
    replace: $('#replaceVoice').checked,
  });
  toast($('#addSubs').checked ? 'Đã thêm giọng đọc và phụ đề vào timeline' : 'Đã thêm giọng đọc vào timeline');
});

player.addEventListener('play', () => { pause(); emit('draftPlay'); });
// Đang nghe bản nháp thì khung xem trước chạy đúng phụ đề theo giọng đó.
setPreviewSource(() => (draft && (!player.paused || player.currentTime > 0) && !player.ended
  ? { clips: subtitles(draft.text, draft, 0, draft.duration, subStyle(), 'draft'), time: player.currentTime }
  : null));
$('#ttsMake').onclick = () => busy($('#ttsMake'), 'Đang tạo giọng…', async () => {
  const sentences = toLines($('#ttsText').value);
  if (!sentences.length) throw new Error('Hãy nhập nội dung cần đọc');
  await makeVoice({
    sentences,
    voiceId: $('#ttsVoice').value,
    at: $('#ttsStart').value === 'playhead' ? state.time : 0,
    preset: $('#ttsShow').checked ? presetStyle($('#ttsPreset').value) : null,
    replace: false,
  });
});

// Đọc một clip chữ đã có: giữ nguyên kiểu, khớp độ dài và mốc từng từ theo giọng.
on('speakText', ({ clip, button }) => busy(button, 'Đang tạo giọng…', async () => {
  const text = splitWords(clip.text).join(' ');
  if (!/[\p{L}\p{N}]/u.test(text)) throw new Error('Clip chữ đang trống');
  pause();
  const project = state.project;
  const media = await synthesize(project, text, $('#voiceSelect').value);
  if (state.project !== project || !project.clips.includes(clip)) return;
  // Giọng cũ của chính clip này được thay bằng giọng mới.
  project.clips = project.clips.filter((c) => c.speaks !== clip.id);
  const dur = Math.max(0.1, snapFrame(media.duration));
  // Giữ chữ đứng yên: đặt giọng vào hàng âm thanh còn trống đúng tại đó.
  const free = (track) => !project.clips.some((c) => c.track === track && c.start < clip.start + dur - 1e-3 && end(c) > clip.start + 1e-3);
  const track = ['voice', 'sound', 'music'].find(free);
  const start = track ? clip.start : freeStart('voice', clip.start, dur);
  project.clips.push({ ...voiceClip(media, start, dur), track: track || 'voice', speaks: clip.id });
  const next = Math.min(Infinity, ...project.clips.filter((c) => c.track === clip.track && c !== clip && c.start > start).map((c) => c.start));
  Object.assign(clip, { start, dur: Math.min(dur, next - start), words: media.words || undefined, wordOffset: 0 });
  if (!track) clip.start = freeStart(clip.track, start, clip.dur, clip.id);
  commit();
  select(clip.id);
  emit('media');
  toast(track ? 'Đã tạo giọng đọc cho chữ này' : 'Các hàng âm thanh đã kín nên giọng được xếp sang chỗ trống gần nhất');
}));

// Đọc cả loạt phụ đề đang chọn: gom thành câu cho giọng tự nhiên, tạo giọng vừa khung thời gian của câu rồi
// chỉnh lại mốc từng dòng phụ đề theo giọng. Chữ, kiểu chữ và thứ tự giữ nguyên; hình không bị dời.
on('speakSubs', async ({ clips }) => {
  if (speakJob.label) return toast('Đang tạo giọng, vui lòng đợi…');
  const setLabel = (t) => { speakJob.label = t; speakShow(); };
  setLabel('Đang tạo giọng…');
  try {
  const project = state.project;
  const chosen = clips.filter((c) => c.type === 'text' && /[\p{L}\p{N}]/u.test(c.text));
  if (!chosen.length) throw new Error('Chưa chọn phụ đề nào có chữ');
  // Chữ nhấn từ khóa và tiêu đề nằm ở hàng khác, chỉ đọc hàng phụ đề chính (hàng có nhiều dòng nhất).
  const count = {};
  for (const c of chosen) count[c.track] = (count[c.track] || 0) + 1;
  const row = Object.keys(count).sort((a, b) => count[b] - count[a])[0];
  const subs = chosen.filter((c) => c.track === row).sort((a, b) => a.start - b.start);
  pause();
  if (!$('#voiceSelect').options.length) await (await import('./panels.js')).loadVoices();
  const voiceId = $('#voiceSelect').value;
  if (!voiceId) throw new Error('Hãy chọn giọng ở tab Giọng nói trước');

  // Cả loạt phụ đề đọc MỘT lần liền mạch; phụ đề và hình chạy theo giọng đó.
  const full = subs.map((c) => splitWords(c.text).join(' ')).join(' ');
  const T0 = subs[0].start;
  const oldStarts = subs.map((c) => c.start);
  const oldEnd = end(subs.at(-1));
  setLabel('Đang tạo giọng liền mạch…');
  const draft = await api('/api/narrate', { method: 'POST', json: { text: full, voiceId, speed: voiceSpeed() } });
  if (state.project !== project) return;
  const media = await api(`/api/projects/${project.id}/narrate/${draft.id}`, { method: 'POST' });
  if (!project.media.some((m) => m.id === media.id)) project.media.push(media);
  if (state.project !== project) return;

  const dur = Math.max(0.1, snapFrame(media.duration));
  // Giọng đọc cũ nằm trong đoạn này (lần tạo trước) bị thay bằng giọng mới, tránh hai giọng chồng nhau.
  const isVoice = (c) => c.type === 'audio' && project.media.find((m) => m.id === c.mediaId)?.voice;
  project.clips = project.clips.filter((c) => !(isVoice(c) && c.start < oldEnd - 1e-3 && end(c) > T0 + 1e-3));
  const free = (track) => !project.clips.some((c) => c.track === track && c.start < T0 + dur - 1e-3 && end(c) > T0 + 1e-3);
  const track = ['voice', 'sound', 'music'].find(free) || 'voice';
  project.clips.push({ ...voiceClip(media, track === 'voice' ? freeStart('voice', T0, dur) : T0, dur), track });

  // Mỗi dòng phụ đề bắt đầu đúng lúc giọng đọc tới chữ đầu của nó và kéo liền tới dòng sau.
  const total = splitWords(full).length;
  const times = media.words?.length === total ? media.words : estimateWords(full, 0, dur);
  const newStarts = [];
  let at = 0;
  subs.forEach((c, k) => {
    const n = splitWords(c.text).length;
    const from = k ? times[at][0] : 0;
    const next = k + 1 < subs.length ? times[at + n][0] : dur;
    c.start = snapFrame(T0 + from);
    c.dur = Math.max(0.1, snapFrame(T0 + next - c.start));
    c.words = times.slice(at, at + n).map(([a, b]) => [a - from, b - from]);
    c.wordOffset = 0;
    newStarts.push(c.start);
    at += n;
  });

  // Hình chính chạy theo giọng mới: mỗi cảnh kín đúng khoảng lời của nó, không hở, không giật.
  const mains = project.clips.filter((c) => c.track === 'main' && ['video', 'image'].includes(c.type)).sort((a, b) => a.start - b.start);
  if (mains.length) {
    const edges = mains.map((m, i) => {
      if (i === 0) return 0;
      const k = oldStarts.findIndex((t) => t >= m.start - 1e-3);
      return k < 0 ? null : newStarts[k];
    });
    let t = 0;
    mains.forEach((m, i) => {
      const nextEdge = i + 1 < mains.length ? edges[i + 1] : snapFrame(T0 + dur + 0.3);
      if (nextEdge == null) return;
      const window = Math.max(0.5, snapFrame(nextEdge - t));
      const source = project.media.find((x) => x.id === m.mediaId);
      Object.assign(m, fitScene({ in: m.in || 0, dur: m.dur * (m.speed || 1) }, source, window), { start: t });
      t = snapFrame(t + window);
    });
  }
  commit();
  emit('media');
  toast(`Đã tạo giọng liền mạch cho ${subs.length} dòng phụ đề; phụ đề và hình đã chạy theo giọng`);
  } catch (e) { toast(e.message, true); }
  finally { setLabel(''); }
});
