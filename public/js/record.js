// Thu âm ngay trong phần mềm (gộp từ tool Trans Voice): thu micro tại con trỏ timeline, có thể phát video để lồng tiếng
// khớp hình; xong thì dùng giọng của mình (đổi cao độ, âm lượng, lọc ồn) hoặc đọc lại chữ vừa nói bằng giọng AI của app.
import { $, state, api, busy, toast, uid, commit, select, emit, end, freeStart, snapFrame, formatTime, mediaUrl, voiceCount, voiceRowId, addVoiceRow, trackInfo } from './core.js';
import { play, pause } from './preview.js';
import { putMedia } from './panels.js';
import { voiceOptions } from './autotheme.js';
import { place } from './speech.js';
import { subStyle } from './substyle.js';
import { voiceSpeed } from './speed.js';
import { makeCaptions } from './captions.js';

const PITCH = [['Giữ nguyên', 0], ['Nam trầm', -4], ['Nam rất trầm', -7], ['Nữ', 4], ['Nữ cao', 6], ['Trẻ con', 8], ['Người khổng lồ', -10]];

const h = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids.filter((k) => k != null));
  return n;
};

const panel = $('#recPanel');
let rec = null; // { media, chunks, stream, ac, analyser, levels, elapsed, paused, raf, tick, t0, at, sr }
let take = null; // { blob, at, url }
let closeRec = null;
let staleTake = () => {};

function build() {
  const status = h('p', { className: 'recStatus muted' });
  const say = (m, err) => { status.textContent = m || ''; status.classList.toggle('err', !!err); };

  const follow = h('input', { type: 'checkbox', checked: localStorage.getItem('recFollow') !== '0' });
  follow.onchange = () => localStorage.setItem('recFollow', follow.checked ? '1' : '0');
  const wave = h('canvas', { className: 'recWave' });
  const timeText = h('span', { textContent: '00:00.0' });
  const badge = h('span', { className: 'recLive', textContent: 'ĐANG THU', hidden: true });
  const timer = h('div', { className: 'recTimer' }, badge, timeText);
  const recBtn = h('button', { className: 'recBtn', textContent: '● Bắt đầu thu' });
  const orig = h('audio', { controls: true, hidden: true });

  /* ---- Sau khi thu ---- */
  const after = h('div', { hidden: true });
  const tabMine = h('button', { textContent: '🎤 Giọng của bạn', className: 'sel' });
  const tabAi = h('button', { textContent: '🤖 Đọc lại bằng giọng AI' });
  const mine = h('div');
  const aiPane = h('div', { hidden: true });
  const setTab = (ai) => {
    tabMine.classList.toggle('sel', !ai); tabAi.classList.toggle('sel', ai);
    mine.hidden = ai; aiPane.hidden = !ai;
  };
  tabMine.onclick = () => setTab(false);
  tabAi.onclick = () => setTab(true);

  // Giọng của bạn: đổi cao độ (hiệu ứng, miễn phí), âm lượng, lọc ồn.
  const pitch = h('input', { type: 'range', min: -12, max: 12, step: 1, value: 0 });
  const pv = h('b', { textContent: '0' });
  const gain = h('input', { type: 'range', min: 50, max: 200, step: 5, value: 100 });
  const gv = h('b', { textContent: '100' });
  const chips = h('div', { className: 'recChips' }, ...PITCH.map(([name, p], i) => h('span', {
    className: 'recChip' + (i ? '' : ' sel'), textContent: name,
    onclick(e) { pitch.value = p; pv.textContent = p; [...chips.children].forEach((c) => c.classList.toggle('sel', c === e.target)); },
  })));
  pitch.oninput = () => { pv.textContent = pitch.value; [...chips.children].forEach((c) => c.classList.remove('sel')); staleMine(); };
  gain.oninput = () => { gv.textContent = gain.value; staleMine(); };
  chips.addEventListener('click', () => staleMine());
  const clean = h('input', { type: 'checkbox', checked: localStorage.getItem('recClean') !== '0' });
  clean.onchange = () => { localStorage.setItem('recClean', clean.checked ? '1' : '0'); staleMine(); };
  const subsMine = h('input', { type: 'checkbox', checked: localStorage.getItem('recSubs') === '1' });
  subsMine.onchange = () => localStorage.setItem('recSubs', subsMine.checked ? '1' : '0');
  const makeMine = h('button', { textContent: '🎛 Tạo giọng' });
  const addMine = h('button', { className: 'primary', textContent: '➕ Đưa vào timeline', disabled: true });
  const outMine = h('audio', { controls: true });
  const boxMine = resultBox(outMine);
  mine.append(
    h('div', { className: 'muted' }, 'Đổi giọng (chỉ đổi cao độ, không thành người khác):'), chips,
    h('label', {}, 'Cao độ: ', pv, ' nửa cung'), pitch,
    h('label', {}, 'Âm lượng: ', gv, '%'), gain,
    h('label', { className: 'check' }, clean, ' Lọc ồn nền nhẹ'),
    h('label', { className: 'check' }, subsMine, ' Tạo phụ đề từ lời nói'),
    h('div', { className: 'recRow recActs' }, makeMine, addMine), boxMine.el);

  // Đọc lại bằng giọng AI: chữ nghe được (sửa được) + giọng của app.
  const txt = h('textarea', { rows: 5, placeholder: 'Chữ bạn nói sẽ hiện ở đây khi thu (máy cần có mạng). Nghe sai thì sửa, hoặc tự gõ.' });
  const voice = h('select');
  const subsAi = h('input', { type: 'checkbox', checked: localStorage.getItem('recSubsAi') !== '0' });
  subsAi.onchange = () => localStorage.setItem('recSubsAi', subsAi.checked ? '1' : '0');
  const makeAi = h('button', { textContent: '🔊 Tạo giọng' });
  const addAi = h('button', { className: 'primary', textContent: '➕ Đưa vào timeline', disabled: true });
  const outAi = h('audio', { controls: true });
  const boxAi = resultBox(outAi);
  txt.addEventListener('input', () => staleAi());
  aiPane.append(txt, h('label', {}, 'Giọng đọc'), voice, h('label', { className: 'check' }, subsAi, ' Kèm phụ đề chạy theo giọng'),
    h('div', { className: 'recRow recActs' }, makeAi, addAi), boxAi.el,
    h('p', { className: 'muted' }, 'Giọng AI đọc lại từ chữ nên dài ngắn có thể lệch so với lúc bạn nói.'));
  voiceOptions().then((opts) => {
    voice.replaceChildren(...opts);
    voice.value = localStorage.getItem('recVoice') || $('#voiceSelect').value;
  }).catch(() => {});
  voice.onchange = () => { localStorage.setItem('recVoice', voice.value); staleAi(); };

  /* ---- Giọng đã tạo (nghe thử trước, bấm Đưa vào timeline mới đặt) ---- */
  let mineMade = null; // { media, project }
  let aiMade = null; // { media, project, text }
  // Bản đã tạo mà chưa đưa vào timeline thì xóa khỏi thư viện để không đầy rác.
  const discard = (made) => {
    if (!made || made.used) return;
    const { project, media } = made;
    if (project.clips.some((c) => c.mediaId === media.id)) return;
    project.media = project.media.filter((m) => m.id !== media.id);
    if (state.project === project) emit('media');
    api(`/api/projects/${project.id}/media/${media.id}`, { method: 'DELETE' }).catch(() => {});
  };
  const showMade = (box, addBtn, made) => {
    addBtn.disabled = !made;
    box.show(made && mediaUrl(made.media.file));
  };
  function staleMine() { discard(mineMade); mineMade = null; showMade(boxMine, addMine, null); }
  function staleAi() { discard(aiMade); aiMade = null; showMade(boxAi, addAi, null); }
  staleTake = () => { staleMine(); staleAi(); };

  after.append(orig, h('div', { className: 'recTabs' }, tabMine, tabAi), mine, aiPane);

  /* ---- Thu: bấm Dừng là tạm dừng; Tiếp tục thu nối vào cùng bản thu, Thu lại bỏ bản cũ thu từ đầu ---- */
  const contBtn = h('button', { className: 'recBtn', textContent: '▶ Tiếp tục' });
  const redoBtn = h('button', { className: 'recRedo', textContent: '↺ Thu lại' });
  const pausedRow = h('div', { className: 'recRow', hidden: true }, contBtn, redoBtn);
  const shown = (mode) => { // 'idle' | 'live' | 'paused'
    recBtn.hidden = mode === 'paused';
    pausedRow.hidden = mode !== 'paused';
    recBtn.textContent = mode === 'live' ? '■ Dừng' : take ? '● Thu đoạn mới' : '● Bắt đầu thu';
    recBtn.classList.toggle('on', mode === 'live');
    badge.hidden = mode !== 'live';
  };
  const elapsed = () => rec.elapsed + (rec.paused ? 0 : performance.now() - rec.t0);

  async function start() {
    if (!state.project) return say('Hãy mở một dự án trước', true);
    end_();
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: false } });
    } catch (e) { return say('Không mở được micro: ' + e.message + '. Kiểm tra micro đã cắm và cho phép dùng micro.', true); }
    const chunks = [];
    const media = new MediaRecorder(stream);
    media.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    const ac = new AudioContext();
    const analyser = ac.createAnalyser();
    analyser.fftSize = 1024;
    ac.createMediaStreamSource(stream).connect(analyser);
    rec = { media, chunks, stream, ac, analyser, levels: [], elapsed: 0, at: snapFrame(state.time), project: state.project };
    txt.value = '';
    media.start();
    go();
    after.hidden = true;
    say(`Đang thu từ ${formatTime(rec.at)} trên timeline…`);
  }
  // Chạy (lần đầu hoặc tiếp tục): đồng hồ, cột âm lượng, ghi chữ, phát video đúng chỗ đang thu tới.
  function go() {
    rec.paused = false;
    rec.t0 = performance.now();
    rec.tick = setInterval(() => { timeText.textContent = clock(elapsed()); }, 100);
    drawWave();
    liveText();
    if (follow.checked) {
      state.time = Math.min(rec.at + rec.elapsed / 1000, Math.max(0, ...state.project.clips.map((c) => c.start + c.dur)));
      emit('seek');
      play();
    }
    shown('live');
  }
  async function stop() {
    if (!rec || rec.paused) return;
    const r = rec;
    r.elapsed = elapsed();
    r.paused = true;
    clearInterval(r.tick);
    r.srOn = false;
    r.sr?.stop();
    if (state.playing) pause();
    shown('paused');
    await new Promise((ok) => { r.media.addEventListener('dataavailable', ok, { once: true }); r.media.pause(); r.media.requestData(); });
    if (take?.url) URL.revokeObjectURL(take.url);
    const blob = new Blob(r.chunks, { type: r.media.mimeType });
    // Bản webm thu dở không ghi độ dài nên thanh nghe báo 0:00; giải mã ra WAV để nghe lại đúng độ dài.
    let listen = blob;
    try { listen = toWav(await r.ac.decodeAudioData(await blob.arrayBuffer())); } catch { /* nghe bản gốc */ }
    take = { blob, at: r.at, project: r.project, url: URL.createObjectURL(listen) };
    staleTake();
    orig.src = take.url;
    orig.hidden = false;
    after.hidden = false;
    say('Đã tạm dừng. Bấm Tiếp tục để thu nối tiếp, Thu lại để thu từ đầu, hoặc đưa vào timeline bên dưới.');
  }
  function resume() {
    if (!rec?.paused) return;
    rec.media.resume();
    after.hidden = true;
    go();
    say('Đang thu tiếp…');
  }
  // Kết thúc hẳn phiên thu: tắt micro. Bản thu đã tạm dừng (take) vẫn giữ để dùng.
  function end_() {
    const r = rec;
    if (!r) return;
    rec = null;
    clearInterval(r.tick);
    cancelAnimationFrame(r.raf);
    r.srOn = false;
    r.sr?.stop();
    r.media.ondataavailable = null;
    if (r.media.state !== 'inactive') r.media.stop();
    r.stream.getTracks().forEach((t) => t.stop());
    r.ac.close().catch(() => {});
    shown('idle');
  }
  recBtn.onclick = () => (rec && !rec.paused ? stop() : start());
  contBtn.onclick = resume;
  redoBtn.onclick = start;
  closeRec = async () => { if (rec && !rec.paused) await stop(); end_(); };
  requestAnimationFrame(() => paint([], false));

  // Cột âm lượng chạy từ phải sang trái: có tiếng thì cột nhảy lên, im lặng chỉ còn một đường thẳng.
  const BAR = 4, GAP = 2;
  function paint(levels, live) {
    const g = wave.getContext('2d');
    const W = (wave.width = wave.clientWidth * devicePixelRatio);
    const H = (wave.height = wave.clientHeight * devicePixelRatio);
    const mid = H / 2, bw = BAR * devicePixelRatio, step = (BAR + GAP) * devicePixelRatio;
    g.clearRect(0, 0, W, H);
    g.fillStyle = live ? '#ff4d5e55' : '#8b8f9e55';
    g.fillRect(0, mid - devicePixelRatio / 2, W, devicePixelRatio);
    g.fillStyle = live ? '#ff4d5e' : '#8b8f9e';
    const n = Math.floor(W / step);
    levels.slice(-n).forEach((v, i, a) => {
      const bh = Math.max(devicePixelRatio * 2, v * (H - 4 * devicePixelRatio));
      const x = W - (a.length - i) * step;
      g.beginPath();
      g.roundRect ? g.roundRect(x, mid - bh / 2, bw, bh, bw / 2) : g.rect(x, mid - bh / 2, bw, bh);
      g.fill();
    });
  }
  function drawWave() {
    const { analyser, levels } = rec;
    const d = new Float32Array(analyser.fftSize);
    let last = 0;
    const loop = (now) => {
      if (!rec || rec.paused) return paint(levels, false);
      if (now - last >= 50) {
        last = now;
        analyser.getFloatTimeDomainData(d);
        let sum = 0;
        for (const v of d) sum += v * v;
        const rms = Math.sqrt(sum / d.length);
        // Dưới ngưỡng ồn coi như im lặng; nói nhỏ vẫn thấy cột nhảy rõ.
        levels.push(rms < 0.008 ? 0 : Math.min(1, Math.sqrt(rms) * 2.2));
        if (levels.length > 400) levels.shift();
        paint(levels, true);
      }
      rec.raf = requestAnimationFrame(loop);
    };
    rec.raf = requestAnimationFrame(loop);
  }

  // Ghi chữ trực tiếp khi nói (nhận dạng giọng nói của trình duyệt, cần mạng).
  function liveText() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return;
    let done = txt.value.trim() ? txt.value.trim() + ' ' : ''; // thu tiếp thì nối chữ vào sau
    const sr = new SR();
    Object.assign(sr, { lang: 'vi-VN', continuous: true, interimResults: true });
    sr.onresult = (e) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const t = e.results[i][0].transcript;
        if (e.results[i].isFinal) done += t + ' '; else interim += t;
      }
      txt.value = (done + interim).trim();
    };
    const r = rec;
    r.srOn = true;
    sr.onend = () => { if (r.srOn) try { sr.start(); } catch {} };
    sr.onerror = () => {};
    try { sr.start(); r.sr = sr; } catch {}
  }

  /* ---- Đưa vào timeline ---- */
  const ready = () => {
    if (!take) throw new Error('Chưa có bản thu');
    if (state.project !== take.project) throw new Error('Đã đổi dự án sau khi thu, hãy thu lại');
    return state.project;
  };
  makeMine.onclick = () => busy(makeMine, 'Đang tạo giọng…', async () => {
    const project = ready();
    const q = new URLSearchParams({ pitch: pitch.value, gain: gain.value, clean: clean.checked ? '1' : '0', name: 'Thu âm' });
    staleMine();
    const media = await boxMine.run(1.5 + (orig.duration || 5) * 0.15, () => api(`/api/projects/${project.id}/record?${q}`, { method: 'POST', body: take.blob }));
    if (state.project !== project) return;
    putMedia(media);
    discard(mineMade);
    mineMade = { media, project };
    showMade(boxMine, addMine, mineMade);
  });
  addMine.onclick = () => busy(addMine, 'Đang đưa vào…', async () => {
    const made = mineMade;
    if (!made || state.project !== made.project) throw new Error('Hãy bấm Tạo giọng trước');
    const project = made.project;
    const dur = Math.max(0.1, snapFrame(made.media.duration));
    const track = ownRow(project, take.at, dur);
    const start = freeStart(track, take.at, dur);
    const clip = { id: uid(), track, type: 'audio', mediaId: made.media.id, start, dur, in: 0, speed: 1, volume: 1, muted: false, fadeIn: 0, fadeOut: 0 };
    project.clips.push(clip);
    made.used = true;
    mineMade = null;
    commit();
    select(clip.id);
    emit('media');
    toast(`Đã đưa bản thu vào hàng ${trackInfo(track).label}`);
    end_();
    if (subsMine.checked) await makeCaptions([clip]);
  });
  makeAi.onclick = () => busy(makeAi, 'Đang tạo giọng…', async () => {
    const project = ready();
    const text = txt.value.trim();
    if (!/[\p{L}\p{N}]/u.test(text)) throw new Error('Chưa có chữ để đọc. Gõ hoặc sửa chữ ở ô trên.');
    if (!voice.value) throw new Error('Chưa chọn giọng đọc');
    staleAi();
    // Ước lượng theo độ dài chữ (máy không báo tiến độ từng phần cho một đoạn ngắn).
    const media = await boxAi.run(4 + text.length * 0.09, () => api(`/api/projects/${project.id}/speak`, { method: 'POST', json: { text, voiceId: voice.value, speed: voiceSpeed() } }));
    if (state.project !== project) return;
    if (!project.media.some((m) => m.id === media.id)) project.media.push(media);
    emit('media');
    discard(aiMade);
    aiMade = { media, project, text };
    showMade(boxAi, addAi, aiMade);
  });
  addAi.onclick = () => busy(addAi, 'Đang đưa vào…', async () => {
    const made = aiMade;
    if (!made || state.project !== made.project) throw new Error('Hãy bấm Tạo giọng trước');
    const project = made.project;
    const track = ownRow(project, take.at, Math.max(0.1, snapFrame(made.media.duration)));
    place(project, [{ text: made.text, media: made.media }], { at: take.at, preset: subsAi.checked ? subStyle() : null, replace: false, track });
    made.used = true;
    aiMade = null;
    toast(`Đã thêm giọng AI vào hàng ${trackInfo(track).label}`);
    end_();
  });

  // Đưa vào xong thì khóa nút cho tới khi tạo giọng mới, tránh chèn trùng.
  for (const [btn, made] of [[addMine, () => mineMade], [addAi, () => aiMade]]) {
    const run = btn.onclick;
    btn.onclick = async () => { await run(); btn.disabled = !made(); };
  }

  panel.replaceChildren(
    h('div', { className: 'recHead' }, h('b', { textContent: '🎙 Thu âm' }), h('span', { className: 'grow' }),
      h('button', { className: 'ghost', textContent: '✕', title: 'Đóng', onclick: close })),
    h('label', { className: 'check' }, follow, ' Phát video khi thu (lồng tiếng khớp hình, nên đeo tai nghe)'),
    wave, timer, recBtn, pausedRow, status, after);
}

// Khung dưới nút Tạo giọng: thanh tiến trình lúc đang tạo, xong thì hiện trình nghe thử giọng vừa tạo.
function resultBox(audio) {
  const fill = h('i');
  const text = h('span', { className: 'muted' });
  const prog = h('div', { className: 'recProg', hidden: true }, h('div', { className: 'recBar' }, fill), text);
  const listen = h('div', { className: 'recListen', hidden: true }, h('div', { className: 'recListenHead', textContent: '🎧 Nghe thử giọng vừa tạo' }), audio);
  const el = h('div', {}, prog, listen);
  return {
    el,
    show(url) {
      listen.hidden = !url;
      if (url) audio.src = url; else { audio.pause(); audio.removeAttribute('src'); }
    },
    // Chạy task, thanh chạy dần theo thời gian ước lượng (tới 95% thì chờ), xong nhảy 100%.
    async run(estimate, task) {
      const t0 = performance.now();
      const step = () => {
        const sec = (performance.now() - t0) / 1000;
        const pct = Math.min(95, Math.round(95 * (1 - Math.exp(-sec / Math.max(1, estimate) * 1.6))));
        fill.style.width = `${pct}%`;
        text.textContent = `Đang tạo giọng… ${pct}% · ${Math.floor(sec)} giây${sec > estimate * 1.5 ? ' (lần đầu dùng giọng này có thể lâu hơn)' : ''}`;
      };
      prog.hidden = false;
      prog.classList.remove('done');
      step();
      const timer = setInterval(step, 200);
      try {
        const out = await task();
        clearInterval(timer);
        fill.style.width = '100%';
        prog.classList.add('done');
        text.textContent = `Xong sau ${((performance.now() - t0) / 1000).toFixed(1)} giây. Nghe thử bên dưới rồi bấm Đưa vào timeline.`;
        return out;
      } catch (e) {
        prog.hidden = true;
        throw e;
      } finally { clearInterval(timer); }
    },
  };
}

// Hàng giọng đọc riêng cho bản thu, nằm dưới giọng đọc đang có: hàng Giọng đọc chính còn trống thì dùng luôn,
// không thì lấy hàng Giọng đọc 2, 3… còn trống ở đoạn đó, hết chỗ thì thêm hàng mới.
function ownRow(project, start, dur) {
  const has = (track, all) => project.clips.some((c) => c.track === track && (all || (c.start < start + dur - 1e-3 && end(c) > start + 1e-3)));
  for (let n = 1; n <= voiceCount(); n++) {
    const id = voiceRowId(n);
    if (!has(id, n === 1)) return id;
  }
  return addVoiceRow() || voiceRowId(voiceCount());
}

// Âm thanh đã giải mã → file WAV mono 16-bit (chỉ để nghe lại trong bảng thu).
function toWav(buf) {
  const ch = buf.numberOfChannels, len = buf.length, rate = buf.sampleRate;
  const data = new Float32Array(len);
  for (let c = 0; c < ch; c++) { const x = buf.getChannelData(c); for (let i = 0; i < len; i++) data[i] += x[i] / ch; }
  const v = new DataView(new ArrayBuffer(44 + len * 2));
  const w = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); v.setUint32(4, 36 + len * 2, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, len * 2, true);
  for (let i = 0; i < len; i++) { const s = Math.max(-1, Math.min(1, data[i])); v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true); }
  return new Blob([v.buffer], { type: 'audio/wav' });
}

const clock = (ms) => { const s = ms / 1000; return `${String(Math.floor(s / 60)).padStart(2, '0')}:${(s % 60).toFixed(1).padStart(4, '0')}`; };

// Đóng khi đang thu thì dừng, tắt micro và giữ bản thu, mở lại vẫn còn.
async function close() {
  panel.close();
  await closeRec?.();
}

// Đặt bảng thu sát bên trái khung Chi tiết (cột phải), không đè lên khung đó.
function dock() {
  const box = $('#inspector').getBoundingClientRect();
  if (!box.width) return;
  panel.style.right = `${Math.round(window.innerWidth - box.left + 8)}px`;
  panel.style.top = `${Math.round(box.top + 8)}px`;
  panel.style.maxHeight = `${Math.round(window.innerHeight - box.top - 16)}px`;
}
addEventListener('resize', () => panel.open && dock());
new ResizeObserver(() => panel.open && dock()).observe($('#inspector'));

$('#openRecord').onclick = () => {
  if (panel.open) return close();
  if (!panel.childElementCount) build();
  dock();
  panel.show();
};
