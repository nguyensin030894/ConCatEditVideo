// Core of the /video skill: narration, timing, music, rendering. It draws nothing itself:
// every video brings its own design module (see references/design.md).
//   node video.mjs <project.json> draft   -> narration + one preview still per scene
//   node video.mjs <project.json> final   -> render + music mix -> mp4 next to project.json
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import { art, svg } from './art.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
// @napi-rs/canvas được tool cài riêng một lần (AGENT_RUNTIME); chạy ngoài tool thì lấy node_modules cạnh script.
const requireCanvas = createRequire(path.join(process.env.AGENT_RUNTIME || HERE, 'package.json'));
const { createCanvas, loadImage, GlobalFonts } = requireCanvas('@napi-rs/canvas');
const PROJECT = path.resolve(process.argv[2] ?? 'project.json');
const BASE = path.dirname(PROJECT), OUT = path.join(BASE, 'work') + '/';
const P = JSON.parse(fs.readFileSync(PROJECT, 'utf8'));
for (const d of ['audio', 'video', 'preview']) fs.mkdirSync(OUT + d, { recursive: true });
const FPS = 30, SR = 48000, W = 1080, H = 1920, LEAD = 0.12, TAIL = 0.2;
const SKILL = path.join(HERE, '..');
const HISTORY = process.env.AGENT_HISTORY || path.join(SKILL, 'history.json');
const KEEP_DESIGNS = process.env.AGENT_DESIGNS || path.join(SKILL, 'designs');

const scenes = P.scenes.map(s => ({ ...s, cards: s.cards ?? [] }));

// ---------- this video's design ----------
const DESIGN = path.resolve(BASE, P.design ?? 'design.mjs');
if (!fs.existsSync(DESIGN)) {
  console.error('No design module at ' + DESIGN + '. Every video gets its own design: read references/design.md and write one.');
  process.exit(1);
}
// Thiết kế có thể do AI viết: chạy trong vm không có require/process/fs, chỉ nhận đối số c khi vẽ.
function loadDesign(file) {
  const src = fs.readFileSync(file, 'utf8');
  const bare = src
    .replace(/'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`/g, "''")
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '');
  if (/\b(import|require|process|globalThis|constructor|__proto__|eval|Function|child_process|Reflect|Proxy|prototype)\b/.test(bare))
    throw new Error('Thiết kế dùng từ khóa không được phép (import, require, process, constructor, eval...). Chỉ vẽ bằng g và kit.');
  if (!/^\s*export\s+default\b/m.test(src)) throw new Error('Thiết kế phải có "export default { ... }"');
  const context = vm.createContext({ Math, JSON, Number, String, Array, Object, Date, Boolean, parseFloat, parseInt, isFinite, isNaN }, { codeGeneration: { strings: false, wasm: false } });
  new vm.Script(src.replace(/^\s*export\s+default\b/m, 'var __design ='), { filename: path.basename(file) }).runInContext(context, { timeout: 5000 });
  return context.__design;
}
const design = loadDesign(DESIGN);
const history = () => (fs.existsSync(HISTORY) ? JSON.parse(fs.readFileSync(HISTORY, 'utf8')) : []);
const MUSIC = { style: 'house', ...design.music, ...P.music };
const BPM = MUSIC.bpm ?? { house: 128, lofi: 84, chiptune: 140, pluck: 108, none: 120 }[MUSIC.style] ?? 120, BEAT = 60 / BPM;

function checkDesign() {
  const bad = [];
  if (!/^[a-z0-9-]+$/.test(design?.name ?? '')) bad.push('design.name must be a short slug (a-z, 0-9, -)');
  if (typeof design?.draw !== 'function') bad.push('design.draw(c) is missing');
  for (const k of ['layout', 'palette', 'type', 'motion', 'captions']) if (!design?.traits?.[k]) bad.push('design.traits.' + k + ' is missing');
  if (!['house', 'lofi', 'chiptune', 'pluck', 'none'].includes(MUSIC.style)) bad.push('music.style must be house, lofi, chiptune, pluck or none');
  const used = history().find(h => h.design === design?.name && h.project !== PROJECT);
  if (used && !P.reuseStyle) bad.push('design "' + design.name + '" was already used (' + used.date + ', ' + used.video + '). Invent a new one, or set "reuseStyle": true if the user asked for that style again.');
  if (bad.length) { console.error(bad.join('\n')); process.exit(1); }
}

function remember(video) {
  const list = history().filter(h => h.project !== PROJECT);
  list.push({ date: new Date().toISOString().slice(0, 10), design: design.name, video, project: PROJECT, music: MUSIC.style, traits: design.traits });
  fs.writeFileSync(HISTORY, JSON.stringify(list, null, 1));
  fs.mkdirSync(KEEP_DESIGNS, { recursive: true });
  const kept = path.join(KEEP_DESIGNS, design.name + '.mjs');
  if (path.resolve(kept) !== DESIGN && !fs.existsSync(path.join(HERE, 'designs', design.name + '.mjs'))) fs.copyFileSync(DESIGN, kept);
}

// ---------- project checks ----------
function validate() {
  const bad = [];
  scenes.forEach((s, i) => {
    const where = 'scene ' + i + ': ';
    if (!s.title || !s.tag || !s.parts?.length) bad.push(where + 'needs tag, title, parts');
    if (s.cards.length > 5) bad.push(where + 'at most 5 cards');
    if (s.cards.length && s.parts.length !== s.cards.length + 1) bad.push(where + 'parts must be [bridge line, one line per card]');
    if (s.title.length > 42) bad.push(where + 'title longer than 42 characters');
    for (const c of s.cards) if (c.length > 40) bad.push(where + 'card longer than 40 characters: ' + c);
    if (typeof s.art === 'string' && !art[s.art]) bad.push(where + 'unknown art "' + s.art + '". Available: ' + Object.keys(art).filter(a => a !== 'shot').join(', '));
    if (typeof s.art === 'object' && !fs.existsSync(path.resolve(BASE, s.art.image ?? s.art.svg ?? '?'))) bad.push(where + 'art file not found');
    if (!s.art) bad.push(where + 'needs art');
  });
  if (bad.length) { console.error(bad.join('\n')); process.exit(1); }
}

// sentence-sized chunks: each take is checked and re-picked on its own
function chunks(scene) {
  const out = [], [intro, ...lines] = scene.parts;
  const sentences = t => t.match(/[^.?!:]+[.?!:]*(\s+|$)/g)?.map(x => x.trim()).filter(Boolean) ?? [t];
  let cur = '';
  const push = (t, max) => { const joined = cur ? cur + ' ' + t : t; if (cur && joined.split(' ').length > max) { out.push(cur); cur = t; } else cur = joined; };
  for (const t of sentences(intro)) push(t, 14);
  if (cur) out.push(cur); cur = '';
  for (const t of lines) push(t, 16);
  if (cur) out.push(cur);
  return out;
}

// ---------- narration ----------
const sitePackages = py => [path.join(path.dirname(py), 'Lib/site-packages'), path.join(path.dirname(py), '../Lib/site-packages')];
const hasModule = (py, mod) => fs.existsSync(py) && sitePackages(py).some(d => fs.existsSync(path.join(d, mod)));
const PYTHONS = [
  process.env.LOCALAPPDATA + '/Programs/iCast/runtime/python/python.exe',
  'D:/iContent/iContent/.venv/Scripts/python.exe',
];
const findPython = (env, mod) => [process.env[env], ...PYTHONS].filter(Boolean).find(p => hasModule(p, mod));
const ASR_MODEL = 'mobiuslabsgmbh/faster-whisper-large-v3-turbo';

function narrate() {
  const tts = findPython('VIENEU_PYTHON', 'vieneu');
  if (!tts) throw new Error('VieNeu-TTS not found. Set VIENEU_PYTHON to a python.exe that has the vieneu package.');
  const asrCached = fs.existsSync(path.join(os.homedir(), '.cache/huggingface/hub/models--' + ASR_MODEL.replace('/', '--')));
  const asr = asrCached && findPython('ASR_PYTHON', 'faster_whisper');
  const job = {
    voice: P.voice ?? 'Hải Đăng', tempo: P.tempo ?? 1.12, takes: P.takes ?? (asr ? 4 : 1), asr_model: ASR_MODEL,
    respell: { 'Vibe Coding': 'vai cốt đing', 'Vibe Code': 'vai cốt', 'AI Agent': 'AI agent', bug: 'lỗi', ...P.respell },
    variants: { 'AI agent': ['ây-ai agent', 'AI ây-gần'], Cowork: ['co-work', 'cô-guốc'], MVP: ['em-vi-pi'], ...P.variants },
    same: { cloud: 'claude', superbase: 'supabase', verso: 'vercel', dành: 'rành', dấu: 'giấu', coworks: 'cowork', 1: 'một', 2: 'hai', 3: 'ba', 4: 'bốn', 5: 'năm', ...P.same },
    scenes: scenes.map(chunks),
  };
  const text = JSON.stringify(job, null, 1), jobFile = OUT + 'jobs.json';
  if (fs.existsSync(jobFile) && fs.readFileSync(jobFile, 'utf8') === text && fs.existsSync(OUT + 'report.txt') && scenes.every((_, n) => fs.existsSync(OUT + 'audio/s' + n + '.json'))) {
    console.log('narration unchanged, reusing it'); return;
  }
  fs.rmSync(OUT + 'report.txt', { force: true });
  fs.writeFileSync(jobFile, text);
  const env = { ...process.env, HF_HUB_OFFLINE: '1', OMP_NUM_THREADS: '2', MKL_NUM_THREADS: '2' };
  const run = (py, args) => { const r = spawnSync(py, ['-B', '-I', path.join(HERE, 'vn.py'), ...args], { stdio: 'inherit', env }); if (r.status) throw new Error('narration step failed'); };
  run(tts, ['gen', OUT + 'jobs.json']);
  if (asr) run(asr, ['pick', OUT + 'jobs.json']);
  else { console.log('WARNING: no speech recogniser; narration will not be checked'); run(tts, ['pick', OUT + 'jobs.json', '--no-asr']); }
}

const decode = file => spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-f', 's16le', '-ac', '1', '-ar', `${SR}`, '-'], { maxBuffer: 1 << 28 }).stdout;

function buildTimeline() {
  const voice = [], timeline = [];
  scenes.forEach((sc, s) => {
    const file = OUT + 'audio/s' + s, text = sc.parts.join(' ');
    let cursor = 0;
    const words = JSON.parse(fs.readFileSync(file + '.json')).map(w => {
      const at = text.indexOf(w.w, cursor), pos = at < 0 ? cursor : at;
      cursor = pos + w.w.length;
      return { ...w, pos, t: w.t + LEAD };
    });
    let off = 0;
    const starts = sc.parts.map(p => { const at = off; off += p.length + 1; return words.find(w => w.pos >= at)?.t ?? LEAD; });
    const frames = Math.ceil((words.at(-1).t + words.at(-1).d + TAIL) * FPS), buf = Buffer.alloc(frames * SR / FPS * 2);
    decode(file + '.mp3').copy(buf, Math.round(LEAD * SR) * 2);
    voice.push(buf);
    timeline.push({ frames, words, starts: starts.slice(1) });
  });
  fs.writeFileSync(OUT + 'voice.pcm', Buffer.concat(voice));
  fs.writeFileSync(OUT + 'timeline.json', JSON.stringify(timeline));
  console.log('duration', (timeline.reduce((a, x) => a + x.frames, 0) / FPS).toFixed(1), 's');
}

// original synthesized music (several styles) + transition and card sounds, mixed under the voice
function mix(outFile) {
  const tl = JSON.parse(fs.readFileSync(OUT + 'timeline.json'));
  const total = tl.reduce((a, x) => a + x.frames, 0) / FPS, n = Math.round(total * SR);
  const fx = new Float32Array(n);
  let seed = 7;
  const noise = () => ((seed = (seed * 16807) % 2147483647) / 1073741823.5 - 1);
  const add = (at, len, fn) => { const s0 = Math.round(at * SR); for (let i = 0; i < len * SR && s0 + i < n; i++) if (s0 + i >= 0) fx[s0 + i] += fn(i / SR); };
  const hz = m => 440 * 2 ** ((m - 69) / 12), sin = (f, t) => Math.sin(2 * Math.PI * f * t), key = MUSIC.key ?? 0;
  const roots = [57, 53, 60, 55].map(r => r + key), chord = i => (i === 0 ? [0, 3, 7] : [0, 4, 7]);
  const kick = (at, v) => add(at, 0.16, t => v * Math.sin(2 * Math.PI * (50 * t + 5 * (1 - Math.exp(-t * 30)))) * Math.exp(-t * 18));
  const hat = (at, v) => { let prev = 0; add(at, 0.05, t => { const x = noise(), y = x - prev; prev = x; return v * y * Math.exp(-t * 90); }); };
  const snare = (at, v) => add(at, 0.12, t => v * noise() * Math.exp(-t * 35));
  for (let b = 0; MUSIC.style !== 'none' && b * BEAT < total; b++) {
    const at = b * BEAT, ci = Math.floor(b / 4) % 4, root = roots[ci], notes = chord(ci);
    if (MUSIC.style === 'house') {
      kick(at, 0.55); hat(at + BEAT / 2, 0.12); if (b % 2) snare(at, 0.16);
      for (let k = 0; k < 2; k++) add(at + k * BEAT / 2, BEAT / 2, t => 0.16 * Math.tanh(2.5 * sin(hz(root - 24 + k * 12), t)) * Math.exp(-t * 7));
      add(at + BEAT / 2, 0.2, t => 0.045 * notes.reduce((a, i) => a + sin(hz(root + i), t), 0) * Math.exp(-t * 14));
    } else if (MUSIC.style === 'lofi') {
      if (b % 2 === 0) kick(at, 0.5); else snare(at, 0.09);
      hat(at, 0.04); hat(at + BEAT * 0.62, 0.03);
      if (b % 4 === 0) add(at, BEAT * 4, t => 0.055 * [...notes, 10].reduce((a, i) => a + sin(hz(root + i), t) + 0.3 * sin(hz(root + i) * 2.003, t), 0) * Math.min(1, t * 25) * Math.exp(-t * 0.9));
      add(at, BEAT * 0.9, t => 0.2 * sin(hz(root - 24), t) * Math.exp(-t * 3));
    } else if (MUSIC.style === 'chiptune') {
      const sq = (f, t) => (sin(f, t) > 0 ? 1 : -1);
      if (b % 2 === 0) kick(at, 0.4); else snare(at, 0.1);
      for (let k = 0; k < 4; k++) add(at + k * BEAT / 4, BEAT / 4, t => 0.045 * sq(hz(root + 12 + [...notes, 12][(b * 4 + k) % 4]), t) * Math.exp(-t * 12));
      add(at, BEAT * 0.8, t => 0.07 * sq(hz(root - 12), t) * Math.exp(-t * 5));
    } else { // pluck: marimba-like pattern, light percussion
      for (let k = 0; k < 2; k++) {
        const f = hz(root + 12 + [0, notes[2], notes[1], 12][(b * 2 + k) % 4]);
        add(at + k * BEAT / 2, 0.5, t => 0.14 * (sin(f, t) + 0.25 * sin(f * 4, t) * Math.exp(-t * 25)) * Math.exp(-t * 9));
      }
      if (b % 2) hat(at, 0.08); else kick(at, 0.3);
      add(at, BEAT, t => 0.1 * sin(hz(root - 12), t) * Math.exp(-t * 4));
    }
  }
  const sfx = new Float32Array(n);
  const addS = (at, len, fn) => { const s0 = Math.round(at * SR); for (let i = 0; i < len * SR && s0 + i < n; i++) if (s0 + i >= 0) sfx[s0 + i] += fn(i / SR); };
  let t0 = 0;
  for (const sc of tl) {
    let lp = 0;
    if (t0 > 0) addS(t0 - 0.18, 0.36, t => { lp += (noise() - lp) * (0.03 + t); return 0.5 * lp * Math.sin(Math.PI * t / 0.36) ** 2; });
    for (const s of sc.starts) addS(t0 + s - 0.05, 0.08, t => 0.12 * Math.sin(2 * Math.PI * (700 * t + 4000 * t * t)) * Math.exp(-t * 45));
    t0 += sc.frames / FPS;
  }
  const out = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) {
    const fade = Math.min(1, (n - i) / SR);
    out.writeInt16LE(Math.round(32767 * Math.max(-1, Math.min(1, (fx[i] * 0.2 + sfx[i] * 0.5) * fade))), i * 2);
  }
  fs.writeFileSync(OUT + 'music.pcm', out);
  fs.writeFileSync(OUT + 'list.txt', scenes.map((_, s) => `file 'video/s${s}.mp4'`).join('\n'));
  const raw = f => ['-f', 's16le', '-ar', `${SR}`, '-ac', '1', '-i', OUT + f];
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', OUT + 'list.txt', ...raw('voice.pcm'), ...raw('music.pcm'),
    '-filter_complex', '[1:a]loudnorm=I=-15:TP=-2:LRA=9,aresample=48000[v];[v][2:a]amix=inputs=2:normalize=0,alimiter=limit=0.84:level=false[a]',
    '-map', '0:v', '-map', '[a]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', '-shortest', outFile], { stdio: 'inherit' });
  if (r.status) throw new Error('mux failed');
}

// ---------- drawing ----------
for (const [alias, file] of Object.entries({ Black: 'seguibl.ttf', Bold: 'segoeuib.ttf', ...design.fonts })) {
  const f = path.isAbsolute(file) ? file : 'C:/Windows/Fonts/' + file;
  if (!fs.existsSync(f) || !GlobalFonts.registerFromPath(f, alias)) { console.error('font not found: ' + f); process.exit(1); }
}
const cv = createCanvas(W, H), g = cv.getContext('2d');

// small helpers handed to every design
const clamp = x => Math.min(1, Math.max(0, x));
const kit = {
  clamp,
  ease: x => 1 - (1 - clamp(x)) ** 3,
  pop: x => { const t = clamp(x) - 1; return 1 + 2.7 * t ** 3 + 1.7 * t ** 2; }, // ease-out with overshoot
  rand: seed => () => (seed = (seed * 16807 + 11) % 2147483647) / 2147483647,
  box(x, y, w, h, r, fill, stroke, lineWidth = 4) {
    g.beginPath(); g.roundRect(x, y, w, h, r);
    if (fill) { g.fillStyle = fill; g.fill(); }
    if (stroke) { g.strokeStyle = stroke; g.lineWidth = lineWidth; g.stroke(); }
  },
  wrap(text, maxW) { // uses the current g.font
    const out = []; let line = '';
    for (const w of text.split(' ')) { const t = line ? line + ' ' + w : w; if (g.measureText(t).width > maxW && line) { out.push(line); line = w; } else line = t; }
    out.push(line); return out;
  },
  fit(text, maxW, size, family) { // sets g.font to the largest size <= size that fits on one line
    g.font = `${size}px ${family}`;
    while (size > 12 && g.measureText(text).width > maxW) g.font = `${--size}px ${family}`;
    return size;
  },
  around(x, y, scale, rot, fn) { g.save(); g.translate(x, y); g.rotate(rot); g.scale(scale, scale); fn(); g.restore(); },
  contain(img, x, y, w, h) { const k = Math.min(w / img.width, h / img.height); g.drawImage(img, x + (w - img.width * k) / 2, y + (h - img.height * k) / 2, img.width * k, img.height * k); },
  caption(words, t, max = 4) { // the group of words being spoken right now
    const groups = []; let cur = [];
    for (const w of words) { cur.push(w); if (cur.length >= max || /[,.:?!]$/.test(w.w)) { groups.push(cur); cur = []; } }
    if (cur.length) groups.push(cur);
    const group = groups.findLast(x => t >= x[0].t - 0.05) ?? groups[0];
    return { words: group, active: group.findLast(w => t >= w.t) ?? group[0] };
  },
  rows(words, maxW) { // lay caption words out in rows (current g.font); returns [{ width, items: [{ word, x, width }] }]
    const gap = g.measureText(' ').width, rows = [];
    for (const word of words) {
      const width = g.measureText(word.w).width;
      let row = rows.at(-1);
      if (!row || row.width + gap + width > maxW) rows.push(row = { width: -gap, items: [] });
      row.items.push({ word, x: row.width + gap, width }); row.width += gap + width;
    }
    return rows;
  },
};

// library illustrations take the design's colours: design.art = { O, D, W, G, S, T, V }
const ART_HEX = { O: '#D97757', D: '#141413', W: '#FAF9F5', G: '#CFCBBD', S: '#E6E2D6', T: '#6A9BCC', V: '#788C5D' };
const recolour = text => text.replace(/#[0-9a-f]{6}/gi, hex => {
  const key = Object.keys(ART_HEX).find(k => ART_HEX[k].toLowerCase() === hex.toLowerCase());
  return design.art?.[key] ?? hex;
});

const cache = new Map();
async function picture(spec, a) {
  const k = JSON.stringify(spec) + ':' + (typeof spec === 'string' ? a : '');
  if (!cache.has(k)) {
    if (typeof spec === 'string') cache.set(k, await loadImage(Buffer.from(recolour(svg(spec, a)))));
    else {
      let img = await loadImage(fs.readFileSync(path.resolve(BASE, spec.image ?? spec.svg)));
      if (spec.crop) {
        const [x, y, w, h] = spec.crop, c = createCanvas(w, h);
        c.getContext('2d').drawImage(img, x, y, w, h, 0, 0, w, h);
        img = await loadImage(c.toBuffer('image/png'));
      }
      cache.set(k, img);
    }
  }
  return cache.get(k);
}

async function frame(s, tl, t, globalT) {
  const active = tl.starts.findLastIndex(x => t >= x - 0.05);
  const img = await picture(scenes[s].art, active);
  g.save();
  g.clearRect(0, 0, W, H);
  design.draw({
    g, W, H, kit, img,
    t, T: globalT, dur: tl.frames / FPS, i: s, n: scenes.length,
    scene: scenes[s], scenes,
    active, starts: tl.starts, words: tl.words,
    age: k => (k < tl.starts.length ? t - tl.starts[k] + 0.08 : -1), // seconds since card k appeared
    beat: Math.exp(-((globalT % BEAT) / BEAT) * 5),
  });
  g.restore();
}

// ---------- stills, parallel render, command line ----------
async function preview(timeline, offset) {
  const cols = 4, rows = Math.ceil(scenes.length / cols), sheet = createCanvas(cols * 460, rows * 810), sg = sheet.getContext('2d');
  sg.fillStyle = '#f0f'; sg.fillRect(0, 0, sheet.width, sheet.height);
  for (let s = 0; s < scenes.length; s++) {
    const t = timeline[s].frames / FPS - 0.35;
    await frame(s, timeline[s], t, offset(s) + t);
    sg.drawImage(cv, (s % cols) * 460 + 5, Math.floor(s / cols) * 810 + 5, 450, 800);
  }
  fs.writeFileSync(OUT + 'preview/sheet.png', sheet.toBuffer('image/png'));
  console.log('preview:', OUT + 'preview/sheet.png');
  // four moments of the busiest scene, to check the animation
  const busy = scenes.reduce((a, x, i) => (x.cards.length > scenes[a].cards.length ? i : a), 0), tl = timeline[busy];
  const strip = createCanvas(4 * 460, 810), mg = strip.getContext('2d');
  const moments = [0.1, 0.5, (tl.starts[1] ?? tl.frames / FPS / 2) + 0.1, (tl.starts.at(-1) ?? tl.frames / FPS * 0.8) + 0.12];
  for (const [i, t] of moments.entries()) { await frame(busy, tl, t, offset(busy) + t); mg.drawImage(cv, i * 460 + 5, 5, 450, 800); }
  fs.writeFileSync(OUT + 'preview/motion.png', strip.toBuffer('image/png'));
  console.log('motion:', OUT + 'preview/motion.png');
}

async function renderScene(timeline, offset, s) {
  const ff = spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', W + 'x' + H, '-r', String(FPS), '-i', '-',
    '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-threads', '2',
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', OUT + 'video/s' + s + '.mp4'], { stdio: ['pipe', 'inherit', 'inherit'] });
  const closed = once(ff, 'close');
  ff.stdin.on('error', () => {}); // ffmpeg chết giữa chừng thì báo lỗi ở bước đóng, không làm sập tiến trình
  for (let f = 0; f < timeline[s].frames && ff.exitCode === null; f++) {
    await frame(s, timeline[s], f / FPS, offset(s) + f / FPS);
    if (!ff.stdin.write(Buffer.from(g.getImageData(0, 0, W, H).data.buffer)) && ff.exitCode === null) await Promise.race([once(ff.stdin, 'drain'), closed]);
  }
  ff.stdin.end();
  const [code] = await closed;
  if (code) throw new Error('ffmpeg failed on scene ' + s);
}

// Máy thiếu RAM tạm thời thì ffmpeg có thể chết ("Cannot allocate memory"): thử lại cảnh đó vài lần.
async function renderScenes(timeline, offset, i, n) {
  for (let s = i; s < scenes.length; s += n) {
    for (let attempt = 1; ; attempt++) {
      try { await renderScene(timeline, offset, s); break; }
      catch (e) {
        if (attempt >= 3) throw e;
        console.log('scene ' + s + ' failed (' + e.message + '), retrying');
        await new Promise(r => setTimeout(r, 3000 * attempt));
      }
    }
    console.log('rendered scene ' + s);
  }
}

validate();
checkDesign();
// Kiểm tra thiết kế mà chưa cần giọng: dựng thời gian giả từ lời đọc rồi vẽ thử các khung.
function fakeTimeline() {
  return scenes.map(sc => {
    const per = 0.36, words = [], starts = [];
    sc.parts.forEach((part, k) => {
      if (k) starts.push(0.12 + words.length * per);
      for (const w of part.split(' ')) words.push({ w, t: 0.12 + words.length * per, d: per });
    });
    return { frames: Math.ceil((0.12 + words.length * per + 0.4) * FPS), words, starts };
  });
}
async function checkOnly() {
  const timeline = fakeTimeline(), offset = s => timeline.slice(0, s).reduce((a, x) => a + x.frames, 0) / FPS;
  for (let s = 0; s < scenes.length; s++) {
    const tl = timeline[s], dur = tl.frames / FPS;
    for (const t of [0.05, 0.5, dur * 0.5, dur - 0.3]) {
      await frame(s, tl, Math.max(0, t), offset(s) + t);
      const px = g.getImageData(0, 0, W, H).data;
      let first = px.slice(0, 4).join(), same = true;
      for (let i = 0; i < px.length; i += 4 * 997) if (px.slice(i, i + 4).join() !== first) { same = false; break; }
      if (same) throw new Error('Cảnh ' + s + ' lúc ' + t.toFixed(2) + 's chỉ có một màu: thiết kế chưa vẽ gì (nhớ tô nền).');
    }
  }
  await preview(timeline, offset);
  console.log('design OK');
}
const mode = process.argv[3] ?? 'draft';
const load = () => {
  const timeline = JSON.parse(fs.readFileSync(OUT + 'timeline.json'));
  return [timeline, s => timeline.slice(0, s).reduce((a, x) => a + x.frames, 0) / FPS];
};
if (mode === 'check') await checkOnly();
else if (mode === 'draft') { narrate(); buildTimeline(); await preview(...load()); console.log('narration report:', OUT + 'report.txt'); }
else if (mode === 'worker') await renderScenes(...load(), Number(process.argv[4]), Number(process.argv[5]));
else if (mode === 'final') {
  const n = Math.max(1, Math.min(3, Math.floor(os.freemem() / 1.2e9), scenes.length));
  // Canvas rò bộ nhớ theo từng khung hình nên mỗi cảnh chạy trong một tiến trình riêng (xong là trả hết RAM).
  const runScene = (s) => new Promise(ok => spawn(process.execPath, [fileURLToPath(import.meta.url), PROJECT, 'worker', String(s), String(scenes.length)], { stdio: 'inherit' }).on('close', c => ok(c)));
  const pool = async (limit) => {
    const todo = scenes.map((_, i) => i).filter(i => !done.has(i)); let bad = 0;
    await Promise.all(Array.from({ length: limit }, async () => {
      for (let i; (i = todo.shift()) !== undefined;) { if (await runScene(i)) bad++; else done.add(i); }
    }));
    return bad;
  };
  const done = new Set();
  if (await pool(n) && n > 1) { console.log('render failed with ' + n + ' workers, redoing with 1 worker'); await pool(1); }
  if (done.size < scenes.length) throw new Error('render worker failed');
  const file = path.join(BASE, (P.output ?? 'video-9x16') + '.mp4');
  mix(file);
  remember(path.basename(file));
  const probe = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration,size:stream=width,height', '-of', 'compact', file]).stdout.toString();
  console.log('video:', file); console.log(probe);
} else { console.error('usage: node video.mjs project.json draft|final'); process.exit(1); }
