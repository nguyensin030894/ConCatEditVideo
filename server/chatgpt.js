// Tạo ảnh bằng ChatGPT chạy nền: mở một cửa sổ Edge / Chrome riêng (hồ sơ riêng, đăng nhập một lần), gõ mô tả vào ô chat
// như người dùng rồi lấy ảnh ChatGPT vẽ ra. Tool không đọc hay lưu mật khẩu; phiên đăng nhập nằm trong hồ sơ trình duyệt đó.
// Nếu ChatGPT hiện màn hình xác minh hoặc yêu cầu đăng nhập thì cửa sổ được hiện ra để người dùng tự làm.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { DATA, HttpError } from './store.js';
import * as cdp from './cdp.js';

const { sleep } = cdp;
const PORT = Number(process.env.TOOL_CDP_PORT) || 9333;
const PROFILE = path.join(DATA, 'chatgpt-profile');
const HOME = process.env.TOOL_CHATGPT_URL || 'https://chatgpt.com/';
const FILE_INPUT = 'input[type="file"]';
const MAX_WAIT = 8 * 60 * 1000; // một ảnh tối đa 8 phút

export function findBrowser() {
  const roots = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA].filter(Boolean);
  const rel = [['Microsoft', 'Edge', 'Application', 'msedge.exe'], ['Google', 'Chrome', 'Application', 'chrome.exe']];
  for (const parts of rel) {
    for (const root of roots) {
      const file = path.join(root, ...parts);
      if (fs.existsSync(file)) return file;
    }
  }
  return null;
}

let page = null;

const launch = (visible) => launchOn(PORT, PROFILE, visible, HOME);
async function launchOn(port, profile, visible, url, extra = []) {
  if (await cdp.alive(port)) return;
  const exe = findBrowser();
  if (!exe) throw new HttpError(400, 'Không tìm thấy Microsoft Edge hay Google Chrome trên máy để chạy ChatGPT nền.');
  fs.mkdirSync(profile, { recursive: true });
  const args = [
    `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check',
    // Cửa sổ chạy nền (nằm ngoài màn hình) vẫn phải hoạt động bình thường, không bị trình duyệt làm chậm.
    '--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling',
    `--window-position=${visible ? 80 : -3000},40`, '--window-size=1100,820', ...extra, url,
  ];
  spawn(exe, args, { detached: true, stdio: 'ignore', windowsHide: false }).unref();
  for (let i = 0; i < 60; i++) {
    await sleep(500);
    if (await cdp.alive(port)) return;
  }
  throw new HttpError(502, 'Trình duyệt mở chậm quá hoặc không mở được. Đóng cửa sổ ChatGPT cũ (nếu có) rồi thử lại.');
}

async function connect(visible) {
  await launch(visible);
  if (page && !page.closed) return page;
  const list = await cdp.targets(PORT);
  const target = list.find((t) => /chatgpt\.com|openai\.com/.test(t.url)) || list[0] || await cdp.newTab(PORT, HOME);
  page = await cdp.Page.open(target);
  await page.send('Page.enable');
  // Giữ trang luôn ở trạng thái đang được dùng dù cửa sổ nằm ngoài màn hình.
  await page.send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {});
  return page;
}

const STATE = `(() => {
  const q = (s) => document.querySelector(s);
  const text = (document.body && document.body.innerText || '').slice(0, 800);
  return {
    url: location.href, title: document.title,
    box: !!q('#prompt-textarea, .ProseMirror[contenteditable="true"]'),
    guest: !!q('[data-testid="login-button"], [data-testid="signup-button"]'),
    challenge: /just a moment|verify you are human|checking your browser|xác minh bạn là con người/i.test(document.title + ' ' + text),
  };
})()`;

const SITE = new URL(HOME).origin;
const onChatGpt = (url) => String(url || '').startsWith(SITE) || /^https:\/\/(chatgpt|chat\.openai)\.com\//.test(url || '');

// Đợi ô chat xuất hiện. Trả về trạng thái trang.
async function waitBox(p, timeout = 40000) {
  const until = Date.now() + timeout;
  let state = {};
  while (Date.now() < until) {
    state = await p.eval(STATE).catch(() => ({}));
    if (state.box || state.challenge) break;
    await sleep(800);
  }
  return state;
}

export async function status() {
  const blockedUntilTs = blockedUntil();
  if (!(await cdp.alive(PORT))) return { running: false, loggedIn: false, detail: 'Chưa mở cửa sổ ChatGPT', blockedUntil: blockedUntilTs };
  try {
    const p = await connect(false);
    const state = await p.eval(STATE);
    if (!onChatGpt(state.url)) return { running: true, loggedIn: false, detail: 'Cửa sổ đang ở trang khác ChatGPT' };
    if (state.challenge) return { running: true, loggedIn: false, detail: 'ChatGPT đang yêu cầu xác minh, hãy làm trong cửa sổ ChatGPT' };
    if (!state.box) return { running: true, loggedIn: false, detail: 'ChatGPT chưa tải xong' };
    if (state.guest) return { running: true, loggedIn: false, detail: 'Chưa đăng nhập ChatGPT' };
    return { running: true, loggedIn: true, detail: 'Đã đăng nhập', blockedUntil: blockedUntilTs };
  } catch (e) {
    return { running: true, loggedIn: false, detail: e.message };
  }
}

// Mở cửa sổ ChatGPT cho người dùng đăng nhập (hoặc xử lý xác minh).
export async function open() {
  const p = await connect(true);
  const state = await p.eval(STATE).catch(() => ({}));
  if (!onChatGpt(state.url)) await p.goto(HOME).catch(() => {});
  await p.window(true);
  return status();
}

// Mở một trang khác (ví dụ Muse) trong cùng cửa sổ trình duyệt riêng, để dùng chung phiên đăng nhập và hồ sơ. visible: hiện lên cho người dùng.
export const openTab = (url, visible = true) => openTabOn(PORT, PROFILE, url, visible);
export async function openTabOn(port, profile, url, visible = true, extra = []) {
  await launchOn(port, profile, visible, url, extra);
  const list = await cdp.targets(port);
  const host = new URL(url).host;
  const target = list.find((x) => x.type === 'page' && x.url.includes(host)) || await cdp.newTab(port, url);
  const p = await cdp.Page.open(target);
  await p.send('Page.enable');
  if (visible) await p.send('Page.bringToFront').catch(() => {});
  return p;
}

export async function hide() {
  if (!(await cdp.alive(PORT))) return;
  await (await connect(false)).window(false);
}

export async function close() {
  if (!(await cdp.alive(PORT))) return;
  try { await (await connect(false)).send('Browser.close', {}, 5000); } catch { /* đã đóng */ }
  page = null;
}

/* ---------- Tạo ảnh ---------- */
// Giao diện ChatGPT hiện nay không còn gắn nhãn vai trò cho từng lượt, nên nhận ảnh theo khung "generated-image" và so với ảnh có sẵn trước khi gửi.
const POLL = `(() => {
  const bodies = [...document.querySelectorAll('[data-response-body], [data-message-author-role="assistant"]')];
  const last = bodies.at(-1);
  const busy = !!document.querySelector('button[data-testid="stop-button"], button[aria-label="Stop streaming"], button[aria-label="Stop"], button[aria-label*="Dừng"]');
  const big = (i) => i.complete && i.naturalWidth >= 400 && i.naturalHeight >= 400 && !i.closest('button[aria-label="User attachment"]');
  const images = [...document.querySelectorAll('[data-testid="generated-image-gallery"] img, [data-testid="generated-image-preview"] img, [data-message-author-role="assistant"] img')]
    .filter(big).map((i) => i.currentSrc || i.src);
  return { turns: bodies.length, busy, images: [...new Set(images)], text: ((last && last.innerText) || '').trim().slice(0, 400) };
})()`;

const SEND = `(() => {
  const list = [...document.querySelectorAll('button[data-testid="send-button"], button[data-testid="composer-submit-button"], #composer-submit-button, button[aria-label="Send prompt"], button[aria-label="Send message"], button[aria-label*="Gửi"]')]
    .filter((b) => !/stop|dừng/i.test(b.getAttribute('aria-label') || '') && b.dataset.testid !== 'stop-button');
  const b = list[0];
  if (!b) return 'none';
  if (b.disabled || b.getAttribute('aria-disabled') === 'true') return 'disabled';
  b.click();
  return 'sent';
})()`;

const bytesOf = (src) => `(async () => {
  const r = await fetch(${JSON.stringify(src)}, { credentials: 'include' });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const blob = await r.blob();
  return await new Promise((done, fail) => { const f = new FileReader(); f.onload = () => done(f.result); f.onerror = fail; f.readAsDataURL(blob); });
})()`;

const LIMIT = /not enough usage|more will be available|usage (limit|cap)|hết lượt|(reached|hit) (the |your )?(limit|cap)|too many (requests|images)|come back (later|in)|image generation (limit|is unavailable)|rate limit|try again in|đạt giới hạn|vượt giới hạn|quá giới hạn|giới hạn tốc độ|chưa thể tạo ảnh|thử lại sau/i;

// Đọc thời gian chờ ChatGPT ghi trong thông báo ("thử lại sau 8 phút", "try again in 2 hours"). Không ghi thì trả 0.
export function waitOf(text) {
  const t = String(text);
  const num = (re) => { const m = re.exec(t); return m ? Number(m[1]) : 0; };
  const hours = num(/(\d+)\s*(?:giờ|hours?|hrs?)\b/i);
  const minutes = num(/(\d+)\s*(?:phút|minutes?|mins?)\b/i);
  const seconds = num(/(\d+)\s*(?:giây|seconds?|secs?)\b/i);
  return (hours * 3600 + minutes * 60 + seconds) * 1000;
}

// Thông báo hết lượt kiểu "more will be available tomorrow after 12:51 AM": đổi giờ ghi trong thông báo thành số ms còn phải chờ (0 nếu không có giờ).
export function resumeOf(text) {
  const t = String(text);
  const m = /(\d{1,2}):(\d{2})\s*(a\.?m\.?|p\.?m\.?)?/i.exec(t);
  if (!m) return 0;
  let h = Number(m[1]);
  const ap = (m[3] || '').toLowerCase();
  if (ap.startsWith('p') && h < 12) h += 12;
  if (ap.startsWith('a') && h === 12) h = 0;
  const now = new Date();
  const at = new Date(now);
  at.setHours(h, Number(m[2]), 0, 0);
  if (/tomorrow|ngày mai/i.test(t) && at <= now) at.setDate(at.getDate() + 1);
  if (at <= now) at.setDate(at.getDate() + 1);
  return at - now;
}

// Giờ ChatGPT được dùng lại, lưu ra file để lần sau (kể cả mở lại phần mềm) không tự chạy ChatGPT trước giờ đó.
const BLOCK = path.join(DATA, 'chatgpt-block.json');
export function blockedUntil() {
  try { const u = Number(JSON.parse(fs.readFileSync(BLOCK, 'utf8')).until) || 0; return u > Date.now() ? u : 0; } catch { return 0; }
}
export function setBlock(until) {
  try { fs.writeFileSync(BLOCK, JSON.stringify({ until })); } catch { /* bỏ qua */ }
}

const extOf = (buf) => (buf[0] === 0x89 ? 'png' : buf[0] === 0xff ? 'jpg' : buf.subarray(8, 12).toString() === 'WEBP' ? 'webp' : 'png');

// Mỗi luồng là một cửa sổ ChatGPT riêng, giữ nguyên một cuộc trò chuyện để ChatGPT nhớ phong cách và nhân vật của các ảnh trước.
// count luồng thì mở count cửa sổ để vẽ cùng lúc. Trả về { workers, release }: gọi release() khi xong để đóng các cửa sổ mở thêm.
// Nhiều video chạy song song thì mỗi video mượn các cửa sổ còn rảnh trong "kho" cửa sổ, thiếu thì mở thêm. Cửa sổ nào đang có video dùng thì không ai mượn.
const pool = []; // { page, id (null là cửa sổ chính), busy }
let sessions = 0;
export async function session({ show = false, signal, count = 1 } = {}) {
  const primary = await connect(show);
  const main = pool.find((e) => !e.id);
  if (main) main.page = primary; else pool.push({ page: primary, id: null, busy: false });
  const mine = [];
  sessions++;
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    for (const e of mine) e.busy = false;
    // Hết video nào dùng thì đóng các cửa sổ mở thêm, chỉ giữ cửa sổ chính.
    if (--sessions === 0) for (const e of pool.splice(0)) { if (e.id) { e.page.close(); cdp.closeTarget(PORT, e.id); } else pool.push(e); }
  };
  try {
    for (const e of pool) if (!e.busy && mine.length < count) { e.busy = true; mine.push(e); }
    while (mine.length < count) {
      const target = await cdp.newWindow(PORT, HOME);
      const pg = await cdp.Page.open(target);
      const e = { page: pg, id: target.id, busy: true };
      pool.push(e);
      mine.push(e);
      await pg.send('Page.enable');
      await pg.send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {});
    }
    const workers = await Promise.all(mine.map((e, i) => worker(e.page, { show, signal, slot: pool.indexOf(e) })));
    // Cửa sổ mượn lại còn giữ cuộc trò chuyện của video trước: mở cuộc mới để không lẫn ảnh và bối cảnh.
    await Promise.all(workers.map((w) => w.fresh()));
    return { workers, release };
  } catch (e) {
    release();
    throw e;
  }
}

async function worker(p, { show, signal, slot }) {
  const alert = async (message) => { await p.window(true, slot).catch(() => {}); throw new HttpError(409, message); };
  const aborted = () => { if (signal?.aborted) throw new HttpError(499, 'Đã dừng tạo ảnh'); };

  const prepare = async () => {
    const now = await p.eval(STATE).catch(() => ({}));
    if (!onChatGpt(now.url)) await p.goto(HOME);
    const state = await waitBox(p);
    if (state.challenge) await alert('ChatGPT đang yêu cầu xác minh. Làm xong trong cửa sổ vừa hiện ra, rồi bấm tạo ảnh lại.');
    if (!state.box) await alert('Chưa vào được ChatGPT. Kiểm tra mạng và đăng nhập trong cửa sổ vừa hiện ra, rồi bấm tạo ảnh lại.');
    if (state.guest) await alert('Chưa đăng nhập ChatGPT. Đăng nhập trong cửa sổ vừa hiện ra, rồi bấm tạo ảnh lại.');
    await p.window(show, slot);
  };
  await prepare();

  return {
    // Mở cuộc trò chuyện mới (ảnh tham chiếu phải gửi lại ở đầu mỗi cuộc).
    async fresh() { await p.goto(HOME); await prepare(); },

    async image({ prompt, refs = [], onStep }) {
      aborted();
      const before = await p.eval(POLL);
      if (refs.length) {
        onStep?.('Đang đính kèm ảnh mẫu…');
        if (await p.attach(FILE_INPUT, refs)) await sleep(4000);
        else onStep?.('Không tìm thấy nút đính kèm ảnh, chỉ dùng mô tả bằng chữ');
      }
      await p.eval(`(() => { const b = document.querySelector('#prompt-textarea, .ProseMirror[contenteditable="true"]'); b.focus(); return true; })()`);
      await p.type(prompt);
      await sleep(600);
      onStep?.('Đang gửi yêu cầu cho ChatGPT…');
      // Nút gửi bị khóa khi ảnh đính kèm còn đang tải lên thì đợi; không thấy nút nào thì nhấn Enter.
      let sent = false;
      let missing = 0;
      for (let i = 0; i < 90 && !sent; i++) {
        aborted();
        const r = await p.eval(SEND);
        if (r === 'sent') sent = true;
        else {
          missing = r === 'none' ? missing + 1 : 0;
          if (missing >= 3) break;
          await sleep(1000);
        }
      }
      if (!sent) { await p.key('Enter', 'Enter', 13); await sleep(1500); }

      onStep?.('ChatGPT đang vẽ ảnh…');
      const until = Date.now() + MAX_WAIT;
      let still = 0;
      let seen = '';
      let silent = 0;
      while (Date.now() < until) {
        aborted();
        await sleep(2000);
        const s = await p.eval(POLL).catch(() => null);
        if (!s) continue;
        const fresh = s.images.filter((src) => !before.images.includes(src));
        if (!fresh.length && s.turns === before.turns && s.text === before.text) continue;
        if (LIMIT.test(s.text) && !fresh.length) {
          // Báo giới hạn tốc độ: nơi gọi tự đợi đúng thời gian ChatGPT ghi rồi vẽ tiếp, không bỏ cuộc.
          const e = new HttpError(429, `ChatGPT báo giới hạn tạo ảnh: "${s.text.slice(0, 160)}"`);
          e.rate = true;
          e.waitMs = waitOf(s.text) || resumeOf(s.text);
          throw e;
        }
        if (s.busy) { still = 0; silent = 0; continue; }
        if (fresh.length) {
          const key = fresh.at(-1);
          still = key === seen ? still + 1 : 0;
          seen = key;
          if (still >= 1) {
            const dataUrl = await p.eval(bytesOf(key), 60000);
            const bytes = Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64');
            if (bytes.length < 5000) throw new HttpError(502, 'Ảnh tải về quá nhỏ, có thể ChatGPT chưa vẽ xong');
            return { bytes, ext: extOf(bytes) };
          }
        } else if (s.text) {
          silent = s.text === seen ? silent + 1 : 0;
          seen = s.text;
          if (silent >= 4) throw new HttpError(502, `ChatGPT không vẽ ảnh mà trả lời: "${s.text.slice(0, 200)}"`);
        }
      }
      throw new HttpError(504, 'ChatGPT vẽ quá 8 phút chưa xong');
    },
  };
}
