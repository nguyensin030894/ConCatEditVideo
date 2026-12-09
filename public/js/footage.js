// Dựng video review từ footage thô trên timeline: AI cắt cảnh, nhìn hình, viết lời khớp từng cảnh,
// tạo giọng đọc và phụ đề rồi đặt hết lên timeline để người dùng duyệt lại.
import { $, state, on, emit, api, toast, uid, defaults, snapFrame, commit, select, isSub } from './core.js';
import { subtitles } from './speech.js';
import { estimateWords, splitWords } from './text.js';
import { subStyle } from './substyle.js';
import { voiceSpeed } from './speed.js';
import { loadVoices } from './panels.js';
import { pause } from './preview.js';

let progress = null;
on('footage', (e) => progress?.(e.step));
on('narrate', (e) => { if (progress && e.total) progress(`Đang tạo giọng đọc liền mạch ${e.done}/${e.total} câu…`); });

const mainClips = (project) => project.clips.filter((c) => c.track === 'main' && ['video', 'image'].includes(c.type)).sort((a, b) => a.start - b.start);

// Timeline chỉ có video chính chưa có giọng đọc hay phụ đề: đó là footage thô chưa dựng.
export const isRawFootage = (project) => mainClips(project).length > 0
  && !project.clips.some((c) => c.track === 'voice' || isSub(c.track));

const mediaOf = (project, id) => project.media.find((m) => m.id === id);

// Cả bài review đọc MỘT lần liền mạch (ngữ điệu và chỗ nghỉ tự nhiên), không đọc rời từng cảnh.
async function speakAll(project, text, voiceId) {
  const draft = await api('/api/narrate', { method: 'POST', json: { text, voiceId, speed: voiceSpeed() } });
  const media = await api(`/api/projects/${project.id}/narrate/${draft.id}`, { method: 'POST' });
  if (!project.media.some((m) => m.id === media.id)) project.media.push(media);
  return media;
}

// Hình của một cảnh phải kín đúng khoảng lời của nó: dài hơn thì cắt bớt, ngắn hơn thì chậm nhẹ hoặc lấy thêm đoạn quanh đó.
export function fitScene(scene, source, window) {
  if (source?.type === 'image') return { in: 0, dur: window, speed: 1 };
  const have = scene.dur;
  const speed = have >= window ? 1 : Math.max(0.85, Math.round((have / window) * 100) / 100);
  const needed = window * speed;
  const total = source?.duration || scene.in + have;
  const from = needed > have ? Math.max(0, Math.min(scene.in, total - needed)) : scene.in;
  const dur = Math.min(window, Math.max(0.2, (total - from) / speed));
  return { in: from, dur: snapFrame(dur), speed };
}

export async function reviewFromFootage({ hint, kind, cta, provider, onStep, alive = () => true }) {
  pause();
  const project = state.project;
  const sources = mainClips(project);
  // Hiện thêm thời gian đã chạy để người dùng biết phần mềm vẫn đang làm việc, không bị treo.
  const started = Date.now();
  let last = ['Đang phân tích footage…', undefined];
  const clock = () => { const s = Math.round((Date.now() - started) / 1000); return ` (${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')})`; };
  const step = (message, percent) => { last = [message, percent]; onStep(message + clock(), percent); };
  const ticker = setInterval(() => onStep(last[0] + clock(), last[1]), 1000);
  progress = (message) => step(message);
  try {
    step('Đang phân tích footage…');
    const plan = await api(`/api/projects/${project.id}/footage/plan`, { method: 'POST', json: {
      hint, kind, cta, provider, clips: sources.map((c) => ({ mediaId: c.mediaId, in: c.in, dur: c.dur, speed: c.speed || 1 })),
    } });
    if (state.project !== project || !alive()) return null;

    if (!$('#voiceSelect').options.length) await loadVoices();
    const voiceId = $('#voiceSelect').value;
    const kept = plan.scenes.filter((s) => s.keep && s.text);
    if (!kept.length) throw new Error('AI chưa viết được lời cho cảnh nào, hãy thử lại');
    // Chữ của từng cảnh ghép thành một bài; số từ cộng dồn cho biết cảnh nào bắt đầu ở từ thứ mấy của giọng.
    const counts = kept.map((s) => splitWords(s.text).length);
    const full = kept.map((s) => s.text.trim()).join(' ');
    step('Đang tạo giọng đọc liền mạch…', 45);
    const media = await speakAll(project, full, voiceId);
    if (state.project !== project || !alive()) return null;

    // Có đủ giọng rồi mới thay timeline, để lỗi giữa chừng không làm mất footage đang có.
    step('Đang đặt lên timeline…', 97);
    const group = uid();
    const rawMedia = new Set(sources.map((c) => c.mediaId));
    project.clips = project.clips.filter((c) => !(c.track === 'main' || c.track === 'voice' || isSub(c.track)
      || (c.track === 'sound' && rawMedia.has(c.mediaId))));
    const voiceDur = Math.max(0.1, snapFrame(media.duration));
    const total = splitWords(full).length;
    const times = media.words?.length === total ? media.words : estimateWords(full, 0, voiceDur);
    let word = 0;
    let t = 0;
    kept.forEach((scene, i) => {
      const source = mediaOf(project, scene.mediaId);
      word += counts[i];
      const stop = i === kept.length - 1 ? snapFrame(voiceDur + 0.3) : snapFrame(times[Math.min(word, total - 1)][0]);
      const window = Math.max(0.5, snapFrame(stop - t));
      const fit = fitScene(scene, source, window);
      project.clips.push({ ...defaults(), id: uid(), track: 'main', type: source?.type || 'video', mediaId: scene.mediaId, in: fit.in,
        start: t, dur: fit.dur, speed: fit.speed, fit: 'cover', ...(source?.hasAudio ? { volume: 0.3 } : { muted: true }) });
      t = snapFrame(t + window);
    });
    project.clips.push({ ...defaults(), id: uid(), track: 'voice', type: 'audio', mediaId: media.id, start: 0, dur: voiceDur, in: 0, auto: group });
    project.clips.push(...subtitles(full, media, 0, voiceDur, subStyle(), group));
    if (!project.topic && plan.product?.name) project.topic = plan.product.name;
    select(null);
    commit();
    emit('media');
    return {
      product: plan.product?.name || '', scenes: kept.length, skipped: plan.scenes.length - kept.length,
      references: plan.references, seconds: Math.round(t),
    };
  } finally {
    clearInterval(ticker);
    progress = null;
  }
}
