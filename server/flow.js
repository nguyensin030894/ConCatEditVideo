// Biến ảnh thành video bằng Google Flow (flow.google.com, Veo/Omni): dùng chung cửa sổ trình duyệt riêng và hồ sơ đăng nhập Google với ChatGPT/Muse.
// Mỗi cảnh: tải ảnh lên làm khung hình đầu, gõ câu lệnh, chờ video xong rồi tải về. Chỉ thao tác như người dùng, không dùng API riêng.
import fs from 'node:fs';
import { HttpError } from './store.js';
import * as cdp from './cdp.js';
import { openTabOn } from './chatgpt.js';
import * as accounts from './flowaccounts.js';

const { sleep } = cdp;
const HOME = 'https://flow.google.com/';
const MAX_WAIT = 8 * 60 * 1000;
const NO_CREDIT_BUTTON = `!!document.querySelector('button[aria-label*="không đủ tín dụng" i], button[aria-label*="insufficient credit" i], button[aria-label*="not enough credit" i]')`;
const openTab = (acc, url, visible) => openTabOn(acc.port, acc.profile, url, visible);

// Các cửa sổ Flow đang mở (để đóng cửa sổ của lượt cũ trước khi chạy lượt mới, tránh lấy nhầm video).
export async function tabs(account = 'main') {
  const { port } = accounts.get(account);
  if (!(await cdp.alive(port))) return [];
  return (await cdp.targets(port)).filter((t) => t.type === 'page' && t.url.includes('flow.google.com')).map((t) => t.id);
}
export const closeTabs = (account, ids) => { const { port } = accounts.get(account); return Promise.all(ids.map((id) => cdp.closeTarget(port, id))); };

// Đọc số tín dụng còn lại và giờ làm mới trong khung tài khoản của Flow.
export async function credits(account = 'main') {
  const acc = accounts.get(account);
  const before = await tabs(account);
  const alive = await cdp.alive(acc.port);
  let target = null;
  let p;
  if (alive) { target = await cdp.newTab(acc.port, HOME); p = await cdp.Page.open(target); }
  else p = await openTab(acc, HOME, false);
  try {
    await p.send('Page.enable');
    await p.send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {});
    let s = {};
    for (let i = 0; i < 40; i++) { s = await p.eval(STATE).catch(() => ({})); if (s.home || s.project) break; await sleep(800); }
    if (!(s.home || s.project) || /accounts\.google/.test(s.url || '')) throw new HttpError(409, `${acc.name} chưa đăng nhập Google Flow`);
    await sleep(1500);
    let text = '';
    for (let tries = 0; tries < 3 && !/tín dụng|credits/i.test(text); tries++) {
      const r = JSON.parse(await p.eval(`JSON.stringify((() => { const b = [...document.querySelectorAll('button, a')].filter((x) => x.querySelector('img') && x.getClientRects().length && x.getBoundingClientRect().top < 90 && x.getBoundingClientRect().width < 90).sort((a, z) => z.getBoundingClientRect().x - a.getBoundingClientRect().x)[0]; if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })())`));
      if (r) for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await p.send('Input.dispatchMouseEvent', { type, x: r.x, y: r.y, button: 'left', clickCount: 1 });
      await sleep(3000);
      text = await p.eval(`[...document.querySelectorAll('.cdk-overlay-container, [role=dialog], [role=menu]')].map((e) => e.innerText).join(' ')`).catch(() => '');
    }
    const num = /([\d.,]+)\s*(?:tín dụng|(?:Google Flow |AI )?credits)/i.exec(text);
    if (!num) throw new HttpError(502, `Không đọc được số tín dụng của ${acc.name}`);
    const at = /(?:vào lúc|at)\s*(\d{1,2}):(\d{2})\s*(am|pm)?/i.exec(text);
    let refreshAt = 0;
    if (at) {
      let hour = Number(at[1]);
      if (/pm/i.test(at[3] || '') && hour < 12) hour += 12;
      const d = new Date();
      d.setHours(hour, Number(at[2]), 0, 0);
      if (d <= new Date()) d.setDate(d.getDate() + 1);
      refreshAt = d.getTime();
    }
    const info = { credits: Number(num[1].replace(/[.,]/g, '')), refreshAt, email: (/[\w.+-]+@[\w-]+\.[\w.]+/.exec(text) || [''])[0], checkedAt: Date.now() };
    accounts.setInfo(account, info);
    return info;
  } finally {
    p.close();
    // Chỉ đóng tab vừa mở để kiểm tra.
    if (target) await cdp.closeTarget(acc.port, target.id);
    else for (const id of (await tabs(account)).filter((x) => !before.includes(x))) await cdp.closeTarget(acc.port, id);
  }
}
const ERROR = /không thể tạo|không tạo được|đã xảy ra lỗi|thất bại|bị chặn|vi phạm|chính sách|something went wrong|failed|policy|couldn.t generate/i;
const NO_CREDIT = /không đủ tín dụng|hết tín dụng|out of credits|not enough credits|insufficient credits/i;

const lines = (e) => `${e}.innerText.split(String.fromCharCode(10)).join(' ')`;

const STATE = `(() => {
  const text = (document.body && document.body.innerText || '').slice(0, 1500);
  return {
    url: location.href,
    guest: /accounts\\.google\\.com/.test(location.href) || /Sign in|Đăng nhập/.test(text.slice(0, 400)) && !document.querySelector('[aria-label*="Tài khoản" i], img[src*="googleusercontent"]'),
    home: !!([...document.querySelectorAll('button')].find((b) => /Dự án mới|New project/i.test(b.innerText))),
    project: /\\/project\\//.test(location.href),
    composer: !!document.querySelector('button[aria-label="Bắt đầu tạo"]'),
  };
})()`;

export async function status(account = 'main') {
  try {
    const p = await openTab(accounts.get(account), HOME, false);
    await sleep(2500);
    const s = await p.eval(STATE);
    p.close();
    const ok = (s.home || s.project) && !/accounts\.google/.test(s.url);
    return { loggedIn: ok, detail: ok ? 'Đã đăng nhập Google Flow' : 'Chưa đăng nhập Google. Bấm "Mở Flow" để đăng nhập một lần.' };
  } catch (e) {
    return { loggedIn: false, detail: e.message };
  }
}

export async function open(account = 'main') {
  const p = await openTab(accounts.get(account), HOME, true);
  p.close();
  return status(account);
}

// Câu lệnh Flow cho một cảnh: nói rõ chuyển động máy quay, hành động của nhân vật; lời thoại (nếu có) đặt trong ngoặc kép để Flow nói.
export function promptOf({ motion, speech, character }) {
  return [
    motion || 'Slow cinematic camera movement, subtle natural motion, gentle atmosphere (drifting incense smoke, soft light).',
    speech
      ? `${character || 'The person'} looks into the camera and speaks in Vietnamese with a natural, warm voice, lips moving in sync, saying exactly: "${speech}". Starts speaking immediately from the very first frame, at a brisk, continuous pace with no long pauses. Subtle head movement and hand gestures while talking.`
      : 'No speech, no dialogue, no on-screen text. Only soft ambient sound.',
    'Keep the exact same person, clothing, face and setting as the first frame.',
  ].join(' ');
}

// own: mở cửa sổ Flow mới của riêng lượt này (slot: vị trí cửa sổ khi chạy nhiều luồng).
export async function session({ show = false, signal, project = '', own = false, slot = 0, account = 'main' } = {}) {
  const acc = accounts.get(account);
  let target = null;
  let p;
  if (own && await cdp.alive(acc.port)) {
    target = await cdp.newWindow(acc.port, HOME);
    p = await cdp.Page.open(target);
    await p.send('Page.enable');
    await p.send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {});
    await p.window(show, slot).catch(() => {});
  } else p = await openTab(acc, HOME, show);
  const aborted = () => { if (signal?.aborted) throw new HttpError(499, 'Đã dừng tạo video'); };
  const w = sleep;
  // Nhấp chuột thật (một số nút như tải file chỉ chạy khi có thao tác thật của người dùng).
  const clickAt = async (x, y) => { for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await p.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 }); };
  const rectOf = async (finder) => {
    const r = await p.eval(`JSON.stringify((() => { const b = (${finder})(); if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, disabled: !!b.disabled }; })())`);
    return JSON.parse(r);
  };
  const click = async (finder, tries = 20) => {
    for (let i = 0; i < tries; i++) {
      const r = await rectOf(finder);
      if (r && !r.disabled) { await clickAt(r.x, r.y); return true; }
      await w(500);
    }
    return false;
  };
  const byText = (text, sel = 'button') => `() => [...document.querySelectorAll(${JSON.stringify(sel)})].find((b) => b.getClientRects().length && b.innerText.includes(${JSON.stringify(text)}))`;
  const byAria = (label) => `() => [...document.querySelectorAll('button')].find((b) => b.getClientRects().length && b.getAttribute('aria-label') === ${JSON.stringify(label)})`;

  // Flow có thể mở sẵn chế độ "Tác nhân Flow" (ở giữa hoặc thành bảng bên phải), khi đó không có nút cài đặt video: đóng bảng, tắt tác nhân.
  const SETTINGS = byAria('Điều kiện kích hoạt cài đặt');
  const AGENT_BLOCKERS = [
    byAria('Đã hiểu, đóng thông báo giới thiệu'),
    `() => [...document.querySelectorAll('button')].find((b) => b.getClientRects().length && b.innerText.includes('right_panel_close'))`,
    `() => [...document.querySelectorAll('button[aria-label="Tác nhân Flow"]')].find((b) => b.getClientRects().length && !b.innerText.includes('spark_off'))`,
  ];
  const plainComposer = async () => {
    for (let i = 0; i < 12; i++) {
      if (await rectOf(SETTINGS)) return true;
      for (const blocker of AGENT_BLOCKERS) if (await click(blocker, 1)) break;
      await w(1000);
    }
    return false;
  };

  const enter = async () => {
    const until = Date.now() + 40000;
    let s = {};
    while (Date.now() < until) {
      s = await p.eval(STATE).catch(() => ({}));
      if (s.home || s.project) break;
      await w(1000);
    }
    if (!(s.home || s.project) || /accounts\.google/.test(s.url || '')) throw new HttpError(409, 'Chưa đăng nhập Google Flow. Bấm "Mở Flow" để đăng nhập một lần rồi thử lại.');
    if (project) { await p.goto(project); await w(2500); }
    if (!/\/project\//.test(await p.eval('location.href'))) {
      await p.goto(HOME);
      await w(2500);
      if (!await click(byText('Dự án mới'), 20)) throw new HttpError(502, 'Không thấy nút Dự án mới của Flow (giao diện có thể đã đổi)');
      for (let i = 0; i < 20 && !/\/project\//.test(await p.eval('location.href')); i++) await w(700);
    }
    // Hộp giới thiệu tính năng mới (chỉ hiện lần đầu): đóng lại.
    await w(1500);
    for (let i = 0; i < 4; i++) {
      const found = await p.eval(`!![...document.querySelectorAll('[role=dialog] button, mat-dialog-container button')].find((b) => /^Bắt đầu$/.test(b.innerText.trim()))`);
      if (!found) break;
      await click(`() => [...document.querySelectorAll('[role=dialog] button, mat-dialog-container button')].find((b) => /^Bắt đầu$/.test(b.innerText.trim()))`, 2);
      await w(800);
    }
    const url = await p.eval('location.href');
    await plainComposer();
    return url;
  };

  const radio = (text) => `() => [...document.querySelectorAll('button[role=radio]')].find((b) => b.getClientRects().length && b.innerText.includes(${JSON.stringify(text)}))`;
  async function configure({ ratio, quality, seconds }) {
    if (!await plainComposer() || !await click(SETTINGS, 6)) throw new HttpError(502, 'Không mở được cài đặt tạo video của Flow');
    await w(800);
    await click(radio('Video'), 4); await w(500);
    await click(radio('Khung hình'), 4); await w(300);
    await click(radio(ratio === '9:16' ? '9:16' : '16:9'), 4); await w(300);
    const model = await p.eval(`(document.querySelector('button[aria-label="Chọn nhóm mô hình"]') || {}).innerText || ''`);
    if (!/Omni 1\.2/.test(model)) {
      await click(byAria('Chọn nhóm mô hình'), 3); await w(700);
      await click(`() => [...document.querySelectorAll('[role=menuitem]')].find((b) => /Omni 1\\.2/.test(b.innerText))`, 3); await w(800);
    }
    await click(`() => [...document.querySelectorAll('button')].find((b) => b.getClientRects().length && b.innerText.trim().startsWith(${JSON.stringify(quality === '720p' ? '720p' : '360p')}))`, 3); await w(400);
    await click(radio('x1'), 3);
    // Độ dài: thanh trượt 0..7 tương ứng 3..10 giây.
    const want = Math.max(3, Math.min(10, Math.round(seconds)));
    await p.eval(`(() => { const s = document.querySelector('input[type=range]'); if (!s) return false; const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(s, ${want - 3}); s.dispatchEvent(new Event('input', { bubbles: true })); s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
    await w(500);
    const shown = await p.eval(`(document.body.innerText.match(/Độ dài\\s*(\\d+)\\s*giây/) || [])[1] || ''`);
    await p.key('Escape', 'Escape', 27); await w(300);
    await clickAt(900, 300); await w(500);
    return Number(shown) || want;
  }

  // Video mới luôn nằm ô đầu tiên của lưới (trên cùng, bên trái): lấy video có vị trí nhỏ nhất, không dựa vào việc video cũ đã nạp hay chưa.
  const firstVideo = () => p.eval(`(() => {
    const list = [...document.querySelectorAll('video')].filter((v) => v.src).map((v) => { const r = v.getBoundingClientRect(); return { src: v.src, top: Math.round(r.top / 20), left: r.left, duration: v.duration || 0 }; });
    list.sort((a, b) => a.top - b.top || a.left - b.left);
    return list[0] || null;
  })()`);
  const hoverFirst = async () => {
    const r = await p.eval(`(() => { const i = [...document.querySelectorAll('img')].filter((x) => x.getBoundingClientRect().width > 100).map((x) => x.getBoundingClientRect()).sort((a, b) => a.top - b.top || a.left - b.left)[0]; return i ? { x: i.x + i.width / 2, y: i.y + i.height / 2 } : null; })()`);
    if (r) await p.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: r.x, y: r.y });
  };
  const busyNow = () => p.eval(`/\d+%/.test(document.body.innerText)`);
  const pageText = () => p.eval(`(document.body.innerText || '').slice(0, 4000)`);
  const download = async (src) => {
    const { cookies } = await p.send('Network.getCookies', { urls: [src] });
    const r = await fetch(src, { headers: { cookie: cookies.map((c) => `${c.name}=${c.value}`).join('; ') }, redirect: 'follow' });
    if (!r.ok) throw new HttpError(502, `Tải video từ Flow lỗi (HTTP ${r.status})`);
    return Buffer.from(await r.arrayBuffer());
  };

  const url = await enter();
  let set = '';
  const worker = {
    url,
    // Một cảnh: ảnh -> video. Trả về { bytes, seconds }.
    async video({ image, prompt, seconds = 8, ratio = '9:16', quality = '360p', onStep }) {
      aborted();
      const key = `${ratio}|${quality}|${Math.round(seconds)}`;
      if (set !== key) { await configure({ ratio, quality, seconds }); set = key; }
      const checkCredit = async () => {
        if (await p.eval(NO_CREDIT_BUTTON)) { const e = new HttpError(429, 'Tài khoản Flow không đủ tín dụng'); e.rate = true; throw e; }
      };
      await checkCredit();
      const known = this.known || (this.known = new Set());
      const textBefore = await pageText();
      onStep?.('Đang đưa ảnh khung đầu lên Flow…');
      await p.send('Page.enable');
      await p.send('Page.setInterceptFileChooserDialog', { enabled: true });
      let chooser = null;
      const onMsg = (e) => { try { const m = JSON.parse(e.data); if (m.method === 'Page.fileChooserOpened') chooser = m.params; } catch { /* bỏ qua */ } };
      p.socket.addEventListener('message', onMsg);
      try {
        if (!await click(`() => { const bs = [...document.querySelectorAll('button')].filter((b) => b.getClientRects().length && b.innerText.trim() === 'Bắt đầu'); return bs.at(-1); }`, 10)) throw new HttpError(502, 'Không thấy ô khung hình đầu của Flow');
        await w(1200);
        if (!await click(byText('Tải nội dung nghe nhìn lên'), 10)) throw new HttpError(502, 'Không thấy nút tải ảnh lên của Flow');
        for (let i = 0; i < 20 && !chooser; i++) await w(250);
        if (!chooser) throw new HttpError(502, 'Flow không mở hộp chọn tệp');
        await p.send('DOM.setFileInputFiles', { files: [image], backendNodeId: chooser.backendNodeId });
      } finally {
        p.socket.removeEventListener('message', onMsg);
        await p.send('Page.setInterceptFileChooserDialog', { enabled: false }).catch(() => {});
      }
      // Đợi ảnh tải xong rồi thêm vào câu lệnh.
      let added = false;
      for (let i = 0; i < 60 && !added; i++) {
        await w(1000);
        aborted();
        added = await click(byText('Thêm vào câu lệnh'), 1);
      }
      if (!added) throw new HttpError(504, 'Ảnh tải lên Flow quá lâu');
      await w(1500);
      await p.eval(`(() => { const e = document.querySelector('[contenteditable=true], textarea'); e.focus(); return true; })()`);
      await p.type(prompt);
      await w(500);
      await checkCredit();
      onStep?.('Flow đang tạo video…');
      if (!await click(byAria('Bắt đầu tạo'), 6)) throw new HttpError(502, 'Không bấm được nút tạo video của Flow');
      const until = Date.now() + MAX_WAIT;
      let seen = false;
      let idle = 0;
      let mismatch = 0;
      while (Date.now() < until) {
        aborted();
        await w(4000);
        const working = await busyNow().catch(() => false);
        if (working) { seen = true; idle = 0; } else idle++;
        const text = await pageText().catch(() => '');
        const fresh = text.replace(textBefore, '');
        if (NO_CREDIT.test(fresh)) { const e = new HttpError(429, 'Tài khoản Flow hết tín dụng'); e.rate = true; throw e; }
        // Xong khi tiến độ % đã hiện rồi biến mất (hoặc quá lâu không thấy tiến độ).
        if (working || !(seen ? idle >= 1 : idle >= 8)) continue;
        await hoverFirst().catch(() => {});
        await w(2000);
        const v = await firstVideo().catch(() => null);
        if (v && !known.has(v.src) && (Math.abs((v.duration || seconds) - seconds) <= 1.5 || ++mismatch > 3)) {
          known.add(v.src);
          const bytes = await download(v.src);
          if (bytes.length < 20000) throw new HttpError(502, 'Video tải về từ Flow quá nhỏ');
          return { bytes, seconds: v.duration };
        }
        if (ERROR.test(fresh) && !/%/.test(fresh)) throw new HttpError(502, `Flow không tạo được video cảnh này: "${fresh.slice(0, 160).trim()}"`);
      }
      throw new HttpError(504, 'Flow tạo video quá 8 phút chưa xong');
    },
  };
  // keep: giữ cửa sổ lại để người dùng xem khi có lỗi (lượt sau sẽ đóng).
  return { worker, release: (keep) => { p.close(); if (target && !keep) cdp.closeTarget(acc.port, target.id); } };
}

export const readImage = (file) => fs.readFileSync(file);
