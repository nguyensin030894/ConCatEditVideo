// Xuất video: cắt dòng thời gian thành từng đoạn, dựng lần lượt (tốn ít RAM), rồi ghép và trộn âm thanh.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ffmpeg, videoEncoder } from './ffmpeg.js';
import { EXPORTS, HttpError, getProject, projectDir, newId } from './store.js';
import { textDir } from './assets.js';
import { cleanGrade, isGraded, changesColor, gradeLut, maskLut, cubeText, SMOOTH_SIGMA, SMOOTH_RANGE, BLEMISH_SIGMA } from '../public/js/grade.js';
import { isMotion, ZOOM, PAN_ZOOM } from '../public/js/motion.js';

const FPS = 30;
const SIZES = { '9:16': [1080, 1920], '16:9': [1920, 1080], '1:1': [1080, 1080] };
// Thứ tự lớp hình: video chính ở dưới, rồi Lớp phủ, Lớp phủ 2, 3...
const layerOf = (track) => {
  if (track === 'main') return 0;
  const m = /^overlay([2-8])?$/.exec(track);
  return m ? Number(m[1] || 1) : -1;
};
const TRANSITIONS = new Set(['fade', 'fadeblack', 'fadewhite', 'slideleft', 'slideright', 'slideup', 'slidedown', 'wipeleft', 'wiperight', 'circleopen']);

const even = (n) => Math.max(2, Math.round(n / 2) * 2);
const num = (v, fallback, min, max) => {
  const n = Number(v ?? fallback);
  return Math.min(max, Math.max(min, Number.isFinite(n) ? n : fallback));
};
const frame = (t) => Math.round(t * FPS);
const sec = (n) => n.toFixed(4);

function cleanClip(c) {
  return {
    ...c,
    start: num(c.start, 0, 0, 36000),
    dur: num(c.dur, 1, 0.03, 36000),
    in: num(c.in, 0, 0, 36000),
    speed: num(c.speed, 1, 0.25, 4),
    volume: num(c.volume, 1, 0, 2),
    fadeIn: num(c.fadeIn, 0, 0, 10),
    fadeOut: num(c.fadeOut, 0, 0, 10),
    scale: num(c.scale, 1, 0.05, 4),
    x: num(c.x, 0, -2, 2),
    y: num(c.y, 0, -2, 2),
    opacity: num(c.opacity, 1, 0, 1),
    brightness: num(c.brightness, 1, 0, 2),
    contrast: num(c.contrast, 1, 0, 2),
    saturation: num(c.saturation, 1, 0, 3),
    grade: isGraded(c.grade) ? cleanGrade(c.grade) : undefined,
  };
}

// Ghi bảng tra màu ra file một lần cho mỗi kiểu chỉnh, trả về bộ lọc lut3d dùng file đó.
function lutFilter(work, key, build) {
  const file = path.join(work, `lut-${crypto.createHash('sha1').update(key).digest('hex').slice(0, 12)}.cube`);
  if (!fs.existsSync(file)) fs.writeFileSync(file, cubeText(build()));
  // Trong chuỗi lọc, dấu hai chấm của ổ đĩa phải được thoát.
  return `lut3d=file='${file.replaceAll('\\', '/').replaceAll(':', '\\:')}':interp=trilinear`;
}

// Làm đẹp da và chỉnh màu cho nhánh hình [input], trả về nhãn đầu ra.
function gradeChain(parts, input, label, grade, w, work, { alpha, skin }) {
  let from = `${label}g0`;
  parts.push(`${input}format=${alpha ? 'gbrap' : 'gbrp'}[${from}]`);
  const masked = (name, strength, filter) => {
    const to = `${label}${name}`;
    parts.push(`[${from}]split=3[${to}o][${to}s][${to}m]`);
    parts.push(filter(`${to}s`, `${to}f`));
    parts.push(`[${to}m]${lutFilter(work, `mask${strength}`, () => maskLut(strength))}[${to}k]`);
    parts.push(`[${to}o][${to}f][${to}k]maskedmerge[${to}]`);
    from = to;
  };
  if (skin && grade.blemish) {
    // Lấy điểm sáng hơn giữa ảnh gốc và ảnh nhòe: chỉ lấp chỗ tối hơn xung quanh (mụn, thâm).
    masked('b', grade.blemish, (source, to) => `[${source}]split[${to}1][${to}2];[${to}2]gblur=sigma=${(w * BLEMISH_SIGMA).toFixed(2)}[${to}3];[${to}1][${to}3]blend=all_mode=lighten[${to}]`);
  }
  if (skin && grade.smooth) {
    masked('s', grade.smooth, (source, to) => `[${source}]bilateral=sigmaS=${(w * SMOOTH_SIGMA).toFixed(2)}:sigmaR=${SMOOTH_RANGE}:planes=7[${to}]`);
  }
  if (changesColor(grade)) {
    const to = `${label}c`;
    parts.push(`[${from}]${lutFilter(work, JSON.stringify(grade), () => gradeLut(grade))}[${to}]`);
    from = to;
  }
  return `[${from}]`;
}

// Ảnh tĩnh có chuyển động chậm thì dựng bằng zoompan từ một khung hình duy nhất, không lặp ảnh bằng -loop.
const movingImage = (clip, media) => media.type === 'image' && isMotion(clip.motion) && clip.fit !== 'blur';

// Cùng công thức với bản xem trước (motion.js): mức phóng theo tiến độ clip, khung nhìn trượt trên phần ảnh dư.
function motionChain(clip, w, h, local, length) {
  const total = Math.max(1, frame(clip.dur));
  const progress = `min(1,(on+${frame(local)})/${total})`;
  const zoom = { in: `1+${ZOOM}*${progress}`, out: `${1 + ZOOM}-${ZOOM}*${progress}`, left: PAN_ZOOM, right: PAN_ZOOM }[clip.motion];
  const at = { in: '0.5', out: '0.5', left: progress, right: `1-${progress}` }[clip.motion];
  // Phóng ảnh lớn gấp đôi trước khi cắt khung để chuyển động mượt, không bị giật theo từng điểm ảnh.
  const k = Math.min(2, Math.max(1, 4096 / Math.max(w, h)));
  const sw = even(w * k);
  const sh = even(h * k);
  return `setpts=PTS-STARTPTS,scale=${sw}:${sh}:flags=bicubic,zoompan=z='${zoom}':x='(iw-iw/zoom)*(${at})':y='(ih-ih/zoom)/2':d=${frame(length) + 15}:s=${w}x${h}:fps=${FPS}`;
}

function visualChain(clip, media, input, label, W, H, local, length, work) {
  const base = clip.fit === 'cover' ? Math.max(W / media.width, H / media.height) : Math.min(W / media.width, H / media.height);
  const stretch = clip.fit === 'stretch';
  const w = even((stretch ? W : media.width * base) * clip.scale);
  const h = even((stretch ? H : media.height * base) * clip.scale);
  const timing = movingImage(clip, media) ? motionChain(clip, w, h, local, length)
    : media.type === 'image'
      ? `setpts=PTS-STARTPTS,fps=${FPS}`
      : `setpts=(PTS-STARTPTS)/${clip.speed},fps=${FPS},tpad=stop_mode=clone:stop_duration=2`;
  const color = [];
  if (clip.brightness !== 1 || clip.contrast !== 1) {
    const expr = `clip((val*${clip.brightness}-127.5)*${clip.contrast}+127.5,0,255)`;
    color.push('format=rgb24', `lutrgb=r='${expr}':g='${expr}':b='${expr}'`);
  }
  if (clip.saturation !== 1) color.push('format=yuv444p', `eq=saturation=${clip.saturation}`);
  const alpha = ['format=rgba'];
  if (clip.opacity < 1) alpha.push(`colorchannelmixer=aa=${clip.opacity}`);
  // Đặt mốc thời gian theo vị trí trong clip để hiệu ứng mờ dần đúng chỗ.
  alpha.push(`setpts=PTS+${sec(local)}/TB`);
  if (clip.fadeIn > 0) alpha.push(`fade=t=in:st=0:d=${clip.fadeIn}:alpha=1`);
  if (clip.fadeOut > 0) alpha.push(`fade=t=out:st=${sec(Math.max(0, clip.dur - clip.fadeOut))}:d=${clip.fadeOut}:alpha=1`);
  alpha.push(`setpts=PTS-${sec(local)}/TB`);
  const x = Math.round((W - w) / 2 + clip.x * W);
  const y = Math.round((H - h) / 2 + clip.y * H);
  const parts = [];
  let src = `[${input}:v]${timing},trim=duration=${sec(length)}`;
  if (clip.fit === 'blur') {
    parts.push(`${src},split[${label}a][${label}b]`);
    let back = `[${label}a]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},gblur=sigma=${Math.round(W / 45)}`;
    if (clip.grade) {
      parts.push(`${back}[${label}bk]`);
      back = gradeChain(parts, `[${label}bk]`, `${label}bk`, clip.grade, W, work, { alpha: false, skin: false });
    } else back += ',';
    parts.push(`${back}${[...color, ...alpha].join(',')}[${label}bg]`);
    parts.push(front(`[${label}b]scale=${w}:${h}`));
    return { parts, layers: [{ label: `${label}bg`, x: 0, y: 0 }, { label, x, y }] };
  }
  // setsar=1 để khung kéo giãn không bị trình phát tự co lại.
  parts.push(front(`${src},scale=${w}:${h},setsar=1`));
  return { parts, layers: [{ label, x, y }] };

  // Phần hình chính: co giãn, làm đẹp / chỉnh màu, rồi các bộ lọc còn lại.
  function front(chain) {
    const rest = [...color, ...alpha].join(',');
    if (!clip.grade) return `${chain},${rest}[${label}]`;
    parts.push(`${chain}[${label}r]`);
    return `${gradeChain(parts, `[${label}r]`, `${label}f`, clip.grade, w, work, { alpha: media.type === 'image', skin: true })}${rest}[${label}]`;
  }
}

// Tìm các điểm nối có chuyển cảnh trên hàng video chính (cùng quy tắc với bản xem trước).
function linkTransitions(clips) {
  const main = clips.filter((c) => c.track === 'main');
  for (const clip of main) {
    const type = clip.transition?.type;
    if (!TRANSITIONS.has(type)) continue;
    const prev = main.find((x) => x !== clip && frame(x.start + x.dur) === frame(clip.start));
    if (!prev) continue;
    const frames = Math.min(frame(num(clip.transition.dur, 0.5, 0, 5)), frame(clip.dur), frame(prev.dur));
    if (frames < 2) continue;
    clip.into = { prev, type, frames };
    prev.tail = frames / FPS;
  }
}

// Xếp ảnh chữ của từng khung hình thành một chuỗi ảnh (dùng liên kết cứng, không chép dữ liệu).
function textSequence(text, from, to, dir) {
  if (!text.layers.some((l) => l.from < to && l.to > from)) return null;
  fs.mkdirSync(dir);
  for (let f = from; f < to; f++) {
    const n = text.layers.find((l) => l.from <= f && l.to > f)?.frame ?? 0;
    const source = path.join(text.dir, `${n}.png`);
    const target = path.join(dir, `${f - from}.png`);
    try { fs.linkSync(source, target); } catch { fs.copyFileSync(source, target); }
  }
  return path.join(dir, '%d.png');
}

async function renderSegment({ clips, mediaMap, mediaDir, from, to, text, W, H, outW, outH, encoder, out, work, signal }) {
  const length = (to - from) / FPS;
  const t0 = from / FPS;
  const active = clips
    .filter((c) => frame(c.start) <= from && frame(c.start + c.dur) >= to)
    .sort((a, b) => layerOf(a.track) - layerOf(b.track));
  const inputs = [];
  const graph = [];
  let count = 0;
  let step = 0;
  const canvas = (d) => {
    const label = `v${++step}`;
    graph.push(`color=c=black:s=${W}x${H}:r=${FPS}:d=${sec(d)},format=rgba[${label}]`);
    return label;
  };
  const overlay = (base, label, options) => {
    const next = `v${++step}`;
    graph.push(`[${base}][${label}]overlay=${options}:format=auto[${next}]`);
    return next;
  };
  // Vẽ một clip (bắt đầu từ vị trí local trong clip) chồng lên nền base.
  const addClip = (base, clip, local, d) => {
    const media = mediaMap.get(clip.mediaId);
    const index = count++;
    const file = path.join(mediaDir, media.file);
    if (movingImage(clip, media)) inputs.push('-i', file);
    else if (media.type === 'image') inputs.push('-loop', '1', '-framerate', String(FPS), '-t', sec(d + 0.2), '-i', file);
    else {
      // Hết đoạn dư sau điểm cắt thì giữ khung hình cuối.
      const at = Math.min(clip.in + local * clip.speed, Math.max(0, media.duration - 0.1));
      inputs.push('-ss', sec(at), '-t', sec(d * clip.speed + 0.5), '-i', file);
    }
    const { parts, layers } = visualChain(clip, media, index, `c${index}`, W, H, local, d, work);
    graph.push(...parts);
    return layers.reduce((b, l) => overlay(b, l.label, `x=${l.x}:y=${l.y}:eof_action=pass`), base);
  };

  let last = canvas(length);
  for (const clip of active) {
    const start = frame(clip.start);
    if (!clip.into || from >= start + clip.into.frames) {
      last = addClip(last, clip, Math.max(0, t0 - clip.start), length);
      continue;
    }
    // Dựng cả cửa sổ chuyển cảnh rồi cắt lấy đúng phần thuộc đoạn này.
    const { prev, type, frames } = clip.into;
    const window = frames / FPS;
    const sides = [addClip(canvas(window + 0.2), prev, prev.dur, window + 0.2), addClip(canvas(window + 0.2), clip, 0, window + 0.2)]
      .map((label) => {
        graph.push(`[${label}]format=gbrp,fps=${FPS},settb=AVTB[${label}x]`);
        return `[${label}x]`;
      });
    const mixed = `t${++step}`;
    graph.push(`${sides.join('')}xfade=transition=${type}:duration=${sec(window)}:offset=0,trim=start=${sec((from - start) / FPS)},setpts=PTS-STARTPTS,format=rgba[${mixed}]`);
    last = overlay(last, mixed, 'eof_action=repeat');
  }
  const frames = path.join(work, `text${from}`);
  const sequence = textSequence(text, from, to, frames);
  if (sequence) {
    inputs.push('-framerate', String(FPS), '-start_number', '0', '-i', sequence);
    graph.push(`[${count}:v]setpts=PTS-STARTPTS,scale=${W}:${H},format=rgba[txt]`);
    last = overlay(last, 'txt', 'eof_action=repeat');
  }
  graph.push(`[${last}]scale=${outW}:${outH},format=yuv420p[out]`);
  const script = path.join(work, 'graph.txt');
  fs.writeFileSync(script, graph.join(';\n'));
  await ffmpeg([...inputs, '-/filter_complex', script, '-map', '[out]', '-frames:v', String(to - from),
    ...encoder.args, '-bf', '0', '-video_track_timescale', '30000', '-an', out], { signal });
  fs.rmSync(frames, { recursive: true, force: true });
}

async function renderAudio({ clips, mutedTracks = [], mediaMap, mediaDir, total, out, work, signal }) {
  const audible = clips.filter((c) => !mutedTracks.includes(c.track) && mediaMap.get(c.mediaId)?.hasAudio && c.volume > 0 && !c.muted);
  const inputs = ['-f', 'lavfi', '-t', sec(total), '-i', 'anullsrc=r=48000:cl=stereo'];
  const graph = [];
  audible.forEach((c, i) => {
    // Ở chỗ chuyển cảnh, tiếng clip trước nối thêm và nhỏ dần, tiếng clip sau to dần.
    const tail = c.tail || 0;
    const dur = c.dur + tail;
    const fadeIn = c.into ? c.into.frames / FPS : c.fadeIn;
    const fadeOut = tail || c.fadeOut;
    inputs.push('-ss', sec(c.in), '-t', sec(dur * c.speed), '-vn', '-i', path.join(mediaDir, mediaMap.get(c.mediaId).file));
    const f = ['asetpts=PTS-STARTPTS', 'aresample=48000', 'aformat=channel_layouts=stereo'];
    if (c.speed < 0.5) f.push('atempo=0.5', `atempo=${c.speed / 0.5}`);
    else if (c.speed !== 1) f.push(`atempo=${c.speed}`);
    f.push(`atrim=duration=${sec(dur)}`, `volume=${c.volume}`);
    if (fadeIn > 0) f.push(`afade=t=in:st=0:d=${fadeIn}`);
    if (fadeOut > 0) f.push(`afade=t=out:st=${sec(Math.max(0, dur - fadeOut))}:d=${fadeOut}`);
    const ms = Math.round(c.start * 1000);
    if (ms > 0) f.push(`adelay=${ms}:all=1`);
    graph.push(`[${i + 1}:a]${f.join(',')}[a${i}]`);
  });
  const mix = `[0:a]${audible.map((_, i) => `[a${i}]`).join('')}`;
  graph.push(`${mix}amix=inputs=${audible.length + 1}:duration=first:normalize=0,alimiter=limit=0.97:level=disabled[out]`);
  const script = path.join(work, 'audio.txt');
  fs.writeFileSync(script, graph.join(';\n'));
  await ffmpeg([...inputs, '-/filter_complex', script, '-map', '[out]', '-c:a', 'aac', '-b:a', '192k', out], { signal });
}

function readText({ session, layers = [] } = {}) {
  if (!layers.length) return { dir: null, layers: [] };
  const dir = textDir(session);
  const list = layers.map((l) => ({ from: Math.round(num(l.from, 0, 0, 2e6)), to: Math.round(num(l.to, 0, 0, 2e6)), frame: Math.round(num(l.frame, 0, 0, 999999)) }))
    .filter((l) => l.to > l.from);
  if ([0, ...list.map((l) => l.frame)].some((n) => !fs.existsSync(path.join(dir, `${n}.png`)))) throw new HttpError(400, 'Thiếu ảnh chữ, hãy xuất lại');
  return { dir, layers: list };
}

export async function exportVideo(projectId, { height, text: textInput, clips: draft, tag, folder }, onProgress, signal) {
  const project = getProject(projectId);
  // Bản dựng thử (video AI) gửi kèm clip riêng, không đụng tới timeline đã lưu.
  if (Array.isArray(draft)) project.clips = draft;
  const mediaMap = new Map(project.media.map((m) => [m.id, m]));
  const mediaDir = path.join(projectDir(projectId), 'media');
  const clips = project.clips.filter((c) => c.type !== 'text' && mediaMap.has(c.mediaId)).map(cleanClip);
  linkTransitions(clips);
  const visual = clips.filter((c) => layerOf(c.track) >= 0);
  const text = readText(textInput);
  const totalFrames = Math.max(0, ...clips.map((c) => frame(c.start + c.dur)), ...text.layers.map((l) => l.to));
  if (!totalFrames) throw new HttpError(400, 'Dòng thời gian đang trống');

  const [W, H] = SIZES[project.ratio] || SIZES['9:16'];
  const factor = Number(height) === 720 ? 2 / 3 : 1;
  const encoder = await videoEncoder();
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'export-'));
  try {
    const cuts = new Set([0, totalFrames]);
    for (const c of visual) {
      cuts.add(frame(c.start));
      cuts.add(frame(c.start + c.dur));
      if (c.into) cuts.add(frame(c.start) + c.into.frames);
    }
    // Chuyển cảnh thay cho hiệu ứng mờ dần tại điểm nối (chỉ phần hình).
    const picture = new Map(visual.map((c) => [c, { ...c, fadeIn: c.into ? 0 : c.fadeIn, fadeOut: c.tail ? 0 : c.fadeOut }]));
    for (const p of picture.values()) if (p.into) p.into = { ...p.into, prev: picture.get(p.into.prev) };
    // Chia đoạn dài để chuỗi ảnh chữ mỗi lần không quá lớn và tiến độ cập nhật đều.
    for (let f = 600; f < totalFrames; f += 600) cuts.add(f);
    const points = [...cuts].filter((p) => p <= totalFrames).sort((a, b) => a - b);
    const segments = [];
    for (let i = 0; i + 1 < points.length; i++) {
      const [from, to] = [points[i], points[i + 1]];
      const out = path.join(work, `seg${i}.mp4`);
      await renderSegment({ clips: [...picture.values()], mediaMap, mediaDir, from, to, text, W, H,
        outW: even(W * factor), outH: even(H * factor), encoder, out, work, signal });
      segments.push(`file 'seg${i}.mp4'`);
      onProgress(Math.round((to / totalFrames) * 90), 'Đang dựng hình');
    }
    const list = path.join(work, 'list.txt');
    fs.writeFileSync(list, segments.join('\n'));
    onProgress(91, 'Đang trộn âm thanh');
    const audio = path.join(work, 'audio.m4a');
    await renderAudio({ clips, mutedTracks: project.mutedTracks, mediaMap, mediaDir, total: totalFrames / FPS, out: audio, work, signal });
    const safe = project.name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '').trim().slice(0, 60) || 'video';
    const file = `${safe}${tag === 'ai' ? '-AI' : ''}-${newId().slice(0, 4)}.mp4`;
    const name = folder ? `${folder}/${file}` : file;
    if (folder) fs.mkdirSync(path.join(EXPORTS, folder), { recursive: true });
    onProgress(96, 'Đang ghép file');
    await ffmpeg(['-f', 'concat', '-safe', '0', '-i', list, '-i', audio, '-map', '0:v', '-map', '1:a',
      '-c', 'copy', '-movflags', '+faststart', path.join(EXPORTS, name)], { signal });
    return { name, encoder: encoder.name };
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
    if (text.dir) fs.rmSync(text.dir, { recursive: true, force: true });
  }
}
