// Dựng bản edit tự động từ video đang có: phụ đề chạy theo lời, chữ lớn ở từ khóa, tiêu đề mở đầu, phóng hình ở ý nhấn.
// Chỉ tạo ra bản sao các clip; timeline của người dùng không bị đổi.
import { SIZES, state, api, uid, defaults, snapFrame, isSub, layerOf, mediaOf, end, trackMuted, textClip } from './core.js';
import { TEXT_LOOK, PRESETS, splitWords, estimateWords } from './text.js';
import { fitTexts } from './safezone.js';
import { CHANNELS } from './channels.js';

const PER_LINE = 5;

// Gộp các từ [bắt đầu, kết thúc, chữ, hết câu] (giờ trên timeline) thành dòng phụ đề ngắn.
function toLines(words) {
  const lines = [];
  let now = [];
  const close = () => {
    if (now.length) lines.push({ start: now[0][0], end: now.at(-1)[1], text: now.map((w) => w[2]).join(' '), times: now.map((w) => [w[0], w[1]]) });
    now = [];
  };
  for (const w of words.sort((a, b) => a[0] - b[0])) {
    if (now.length && w[0] - now.at(-1)[1] > 0.6) close();
    now.push(w);
    if (now.length >= PER_LINE + (w[3] ? 0 : 1) || (w[3] && now.length >= 2) || /[.!?…]$/.test(w[2])) close();
  }
  close();
  return lines;
}

// Nghe các đoạn có lời: ưu tiên giọng đọc, không có thì lấy tiếng của video.
async function hear(project, clips, onStep) {
  const audible = (c) => !c.muted && c.volume > 0 && !trackMuted(c.track) && mediaOf(c)?.hasAudio;
  let sources = clips.filter((c) => c.track === 'voice' && audible(c));
  if (!sources.length) sources = clips.filter((c) => (c.track === 'main' || c.track === 'sound') && audible(c));
  const words = [];
  for (const [i, c] of sources.entries()) {
    onStep(`Đang nghe lời trong video${sources.length > 1 ? ` (đoạn ${i + 1}/${sources.length})` : ''}…`);
    const speed = c.speed || 1;
    const heard = await api(`/api/projects/${project.id}/captions`, { method: 'POST', json: { mediaId: c.mediaId, start: c.in, duration: c.dur * speed } });
    for (const [a, b, text, last] of heard.words) {
      const from = c.start + Math.max(0, a - c.in) / speed;
      if (from < end(c)) words.push([from, Math.min(end(c), c.start + (b - c.in) / speed), text, last]);
    }
  }
  return words;
}

// Các dòng lời của video: phụ đề đã có, lời nghe được, hoặc kịch bản chia đều theo thời lượng.
async function linesOf(project, clips, total, onStep) {
  const subs = clips.filter((c) => isSub(c.track) && c.text.trim()).sort((a, b) => a.start - b.start);
  if (subs.length) {
    return subs.map((c) => {
      const count = splitWords(c.text).length;
      const times = c.words?.length === count ? c.words : estimateWords(c.text, 0, c.dur);
      return { start: c.start, end: end(c), text: c.text.replace(/\s+/g, ' ').trim(), times: times.map(([a, b]) => [c.start + a, c.start + b]) };
    });
  }
  const heard = toLines(await hear(project, clips, onStep));
  if (heard.length) return heard;
  const script = (project.voiceText || project.script || '').trim();
  if (!script) throw new Error('Video không có lời nói. Hãy viết kịch bản hoặc thêm giọng đọc trước rồi tạo lại.');
  const times = estimateWords(script, 0, total);
  return toLines(splitWords(script).map((w, i) => [times[i][0], times[i][1], w, /[.!?…,]$/.test(w)]));
}

// Cắt clip hình tại mốc t, trả về phần sau.
function cutAt(clips, t) {
  const c = clips.find((x) => x.track === 'main' && t > x.start + 0.2 && t < end(x) - 0.2);
  if (!c) return;
  const first = t - c.start;
  const rest = { ...c, id: uid(), start: t, dur: snapFrame(c.dur - first), in: c.type === 'video' ? c.in + first * (c.speed || 1) : c.in, fadeIn: 0 };
  delete rest.transition;
  c.dur = snapFrame(first);
  c.fadeOut = 0;
  clips.push(rest);
}

// Tìm vị trí của cụm từ khóa trong dòng để chữ lớn hiện đúng lúc đọc tới.
function keyTime(line, key) {
  const norm = (w) => w.toLocaleLowerCase('vi').replace(/[^\p{L}\p{N}]/gu, '');
  const words = splitWords(line.text).map(norm);
  const wanted = splitWords(key).map(norm);
  const at = words.findIndex((_, i) => wanted.every((w, k) => words[i + k] === w));
  return at >= 0 && line.times[at] ? line.times[at][0] : line.start;
}

export async function buildEdit(project, onStep) {
  const clips = structuredClone(project.clips);
  if (!clips.some((c) => c.track === 'main')) {
    const media = project.media.find((m) => m.type === 'video' && m.duration);
    if (!media) throw new Error('Hãy tải video lên trước');
    clips.push({ ...defaults(), id: uid(), track: 'main', type: 'video', mediaId: media.id, start: 0, dur: snapFrame(media.duration), fit: 'cover' });
  }
  const total = Math.max(...clips.filter((c) => layerOf(c.track) >= 0).map(end));
  const lines = await linesOf(project, clips, total, onStep);

  onStep('AI đang chọn tiêu đề và từ khóa nhấn mạnh…');
  const plan = await api('/api/aiedit', { method: 'POST', json: {
    lines: lines.map((l) => l.text), topic: project.topic || '', seconds: Math.round(total), provider: document.querySelector('#provider').value,
  } });
  for (const { line, text } of plan.fixes) lines[line].text = text;

  onStep('Đang dựng chữ và hiệu ứng…');
  const kept = clips.filter((c) => !isSub(c.track));
  const texts = [];
  const add = (track, text, start, stop, look) => {
    const clip = Object.assign(textClip('sub', text, snapFrame(start), Math.max(0.2, snapFrame(stop - start))), TEXT_LOOK, look, { track, x: 0, scale: 1 });
    texts.push(clip);
    return clip;
  };
  lines.forEach((l, i) => {
    const stop = Math.min(total, Math.max(l.end, l.start + 0.3), lines[i + 1]?.start ?? total);
    if (stop - l.start < 0.15) return;
    const clip = add('sub', l.text, l.start, stop, { ...PRESETS.karaoke[1], accent: '#ffe45c', size: 58, py: 0.69, wrap: 0.76, strokeWidth: 0.2 });
    clip.words = l.times.map(([a, b]) => [Math.max(0, a - clip.start), Math.max(0, b - clip.start)]);
  });

  const titleEnd = plan.title ? Math.min(2.6, total) : 0;
  if (plan.title) add('sub3', plan.title, 0, titleEnd, { upper: true, size: 70, py: 0.22, wrap: 0.74, color: '#14151a', strokeOn: false, box: true, boxColor: '#ffe45c', boxOpacity: 1, anim: 'pop' });

  const looks = [
    { upper: true, color: '#ffe45c', strokeWidth: 0.2, shadow: true, anim: 'pop' },
    { upper: true, color: '#ffffff', strokeOn: false, box: true, boxColor: '#ff2d6f', boxOpacity: 1, anim: 'zoom' },
    { upper: true, color: '#22e06b', strokeWidth: 0.2, shadow: true, anim: 'slideup' },
  ];
  let freeAt = titleEnd;
  const punches = [];
  for (const { line, key } of [...plan.highlights].sort((a, b) => a.line - b.line)) {
    const l = lines[line];
    const start = Math.max(keyTime(l, key), freeAt);
    const stop = Math.min(total, Math.max(l.end, start + 1.1), start + 2.2);
    if (start >= l.end || stop - start < 0.6) continue;
    add('sub2', key, start, stop, { ...looks[punches.length % looks.length], size: 104, py: 0.34, wrap: 0.74 });
    punches.push([snapFrame(l.start), snapFrame(Math.min(total, Math.max(l.end, stop)))]);
    freeAt = stop + 0.4;
  }

  // Phóng hình vào ở đoạn đang nhấn, trả lại như cũ khi hết ý; cứ ba lần thì thêm một cái lóe sáng.
  punches.forEach(([from, to]) => { cutAt(kept, from); cutAt(kept, to); });
  punches.forEach(([from, to], i) => {
    const inside = kept.filter((c) => c.track === 'main' && c.start >= from - 0.2 && end(c) <= to + 0.2);
    for (const c of inside) c.scale = Math.round(c.scale * (i % 2 ? 1.22 : 1.14) * 100) / 100;
    if (i % 3 === 0 && inside[0]?.start > 0.2 && !inside[0].transition) inside[0].transition = { type: 'fadewhite', dur: 0.25 };
  });
  for (const c of kept) if (layerOf(c.track) === 0 && c.saturation === 1) c.saturation = 1.08;

  const ratio = project.ratio;
  const channel = CHANNELS[project.platform]?.ratio === ratio ? CHANNELS[project.platform] : ratio === '9:16' ? CHANNELS.tiktok : ratio === '16:9' ? CHANNELS.youtube : null;
  if (channel && SIZES[channel.ratio]) fitTexts(texts, channel);
  return { draft: { ...project, clips: [...kept, ...texts], subRows: 3 }, summary: { lines: lines.length, keys: punches.length, title: plan.title } };
}
