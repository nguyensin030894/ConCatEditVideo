// Tạo ảnh bằng Muse (muse.ai của Meta) khi ChatGPT bị giới hạn: dùng chung cửa sổ trình duyệt riêng và hồ sơ đăng nhập với ChatGPT
// (mở trang Muse trong một tab, đăng nhập một lần). Cùng giao diện với chatgpt.js nên auto.js đổi qua lại dễ dàng.
import fs from 'node:fs';
import path from 'node:path';
import { DATA, HttpError, getSettings } from './store.js';
import * as cdp from './cdp.js';
import { openTabOn } from './chatgpt.js';
import * as proxy from './museproxy.js';

const { sleep } = cdp;
const PORT = Number(process.env.TOOL_CDP_PORT) || 9333;
const HOME = process.env.TOOL_MUSE_URL || 'https://muse.ai/';
// muse.ai/ là một cuộc trò chuyện chung cho mọi cửa sổ (ảnh của luồng này hiện cả ở luồng kia), nên mỗi lần vẽ mở một cuộc riêng.
const NEW = new URL('thread/new', HOME).href;
const MAX_WAIT = 6 * 60 * 1000;
const OWN_PORT = PORT + 2; // trình duyệt riêng của Muse khi đổi vùng (proxy hoặc extension VPN)
const OWN = path.join(DATA, 'muse-profile');
const COUNTRIES = ['US', 'CA'];
const BOX = 'textarea, [contenteditable="true"][role="textbox"], div[contenteditable="true"]';

const STATE = `(() => {
  const vis = (e) => e && e.offsetParent !== null;
  const text = (document.body && document.body.innerText || '').slice(0, 1200);
  const box = [...document.querySelectorAll(${JSON.stringify(BOX)})].find(vis);
  return {
    url: location.href,
    box: !!box,
    guest: !!document.querySelector('input[type="password"], input[placeholder*="Mobile number"]') || /Log in or create an account/i.test(text),
    challenge: /verify you are human|checking your browser|confirm it'?s you/i.test(text),
  };
})()`;

const POLL = `(() => {
  const big = (i) => i.complete && i.naturalWidth >= 400 && i.naturalHeight >= 400;
  // Chỉ nhận ảnh Muse vẽ ra (nút 'Open generated image'), không lấy nhầm ảnh mẫu mình đính kèm; xếp ảnh nét nhất ở cuối.
  const images = [...document.querySelectorAll('button[aria-label*="generated image" i] img')].filter(big).sort((x, y) => x.naturalWidth * x.naturalHeight - y.naturalWidth * y.naturalHeight).map((i) => i.currentSrc || i.src);
  const busy = !!document.querySelector('button[aria-label*="Stop" i], button[aria-label*="Dừng" i], [role="progressbar"], [aria-busy="true"]');
  return { busy, images: [...new Set(images)], text: (document.body.innerText || '').slice(-600) };
})()`;

const SEND = `(() => {
  const list = [...document.querySelectorAll('button[type="submit"], button[aria-label*="Send" i], button[aria-label*="Gửi" i]')].filter((b) => b.offsetParent !== null && !b.disabled);
  const b = list.at(-1);
  if (!b) return 'none';
  b.click();
  return 'sent';
})()`;

const bytesOf = (src) => `(async () => {
  const r = await fetch(${JSON.stringify(src)}, { credentials: 'include' });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const blob = await r.blob();
  return await new Promise((done, fail) => { const f = new FileReader(); f.onload = () => done(f.result); f.onerror = fail; f.readAsDataURL(blob); });
})()`;

const LIMIT = /reached (the |your )?(limit|daily)|too many (requests|images)|come back (later|in|tomorrow)|rate limit|try again (later|in)|đạt giới hạn|vượt giới hạn|thử lại sau/i;
const extOf = (buf) => (buf[0] === 0x89 ? 'png' : buf[0] === 0xff ? 'jpg' : buf.subarray(8, 12).toString() === 'WEBP' ? 'webp' : 'png');

async function wait(p, ms = 40000) {
  const until = Date.now() + ms;
  let s = {};
  while (Date.now() < until) {
    s = await p.eval(STATE).catch(() => ({}));
    if ((s.box && !s.guest) || s.challenge) break;
    await sleep(800);
  }
  return s;
}

const separate = () => !!proxy.current() || getSettings().museOwn === 'on';

// Mở một trang trong trình duyệt của Muse. Vẽ ảnh không bị chặn vùng nên luôn dùng cửa sổ chung với ChatGPT (mạng thật);
// chỉ khi region (việc cần IP Mỹ/Canada như tạo video) mới dùng cửa sổ riêng có proxy hoặc extension VPN.
async function openMuse(url, visible, region = false) {
  const p = proxy.current();
  if (!region || !separate()) return { port: PORT, page: await openTabOn(PORT, path.join(DATA, 'chatgpt-profile'), url, visible) };
  const args = p ? await proxy.browserArgs(p) : [];
  const marker = path.join(OWN, 'proxy.txt');
  const wanted = args[0] || 'extension';
  // Trình duyệt đang chạy với proxy cũ thì phải đóng đi mở lại mới đổi được.
  if (await cdp.alive(OWN_PORT) && (fs.existsSync(marker) ? fs.readFileSync(marker, 'utf8') : '') !== wanted) await closeOwn();
  fs.mkdirSync(OWN, { recursive: true });
  fs.writeFileSync(marker, wanted);
  return { port: OWN_PORT, page: await openTabOn(OWN_PORT, OWN, url, visible, args) };
}

async function closeOwn() {
  try {
    const [target] = await cdp.targets(OWN_PORT);
    const p = await cdp.Page.open(target);
    await p.send('Browser.close', {}, 5000).catch(() => {});
  } catch { /* đã đóng */ }
  for (let i = 0; i < 20 && await cdp.alive(OWN_PORT); i++) await sleep(500);
}

// IP và quốc gia mà trang web nhìn thấy từ trình duyệt Muse (hỏi trang kiểm tra công khai của Cloudflare).
export async function location() {
  const { port, page: p } = await openMuse('https://www.cloudflare.com/cdn-cgi/trace', false, true);
  try {
    await p.goto('https://www.cloudflare.com/cdn-cgi/trace', 25000);
    const text = await p.eval('document.body.innerText');
    const country = text.match(/^loc=(\w+)/m)?.[1];
    if (!country) throw new Error('không đọc được');
    return { country, ip: text.match(/^ip=(\S+)/m)?.[1] || '', ok: COUNTRIES.includes(country) };
  } catch {
    throw new HttpError(502, proxy.current() ? 'Không ra được mạng qua proxy này. Kiểm tra lại địa chỉ, mật khẩu hoặc hạn dùng của proxy.' : 'Trình duyệt Muse không ra được mạng.');
  } finally {
    p.close();
    await cdp.closeTarget(port, p.target.id);
  }
}

export async function status() {
  try {
    const { page: p } = await openMuse(HOME, false);
    const s = await p.eval(STATE);
    p.close();
    return { loggedIn: !!s.box && !s.guest, detail: s.guest ? 'Chưa đăng nhập Muse' : s.box ? 'Đã đăng nhập' : 'Muse chưa tải xong' };
  } catch (e) {
    return { loggedIn: false, detail: e.message };
  }
}

// Mở trang Muse cho người dùng đăng nhập.
export async function open() {
  const { page: p } = await openMuse(HOME, true);
  await p.window(true).catch(() => {}); // cửa sổ đang chạy ngầm thì kéo lại vào màn hình
  p.close();
  return status();
}

// Mở cửa sổ Muse đổi vùng để cài extension VPN và đăng nhập.
export async function openRegion() {
  if (!separate()) throw new HttpError(400, 'Hãy tick "cửa sổ riêng để cài extension VPN" hoặc nhập proxy trước');
  const { page: p } = await openMuse(HOME, true, true);
  await p.window(true).catch(() => {});
  p.close();
}

// Cùng dạng với chatgpt.session: { workers, release }.
// Mỗi lần gọi mở count cửa sổ riêng và đóng khi xong. Không dùng lại tab Muse có sẵn: nhiều video chạy song song
// mà chung một tab thì video này lấy nhầm ảnh của video kia.
export async function session({ show = false, signal, count = 1 } = {}) {
  const aborted = () => { if (signal?.aborted) throw new HttpError(499, 'Đã dừng tạo ảnh'); };
  const build = async (p) => {
  const prepare = async () => {
    const s = await wait(p);
    if (s.challenge) throw new HttpError(409, 'Muse đang yêu cầu xác minh. Bấm "Mở Muse" để xác minh rồi tạo ảnh lại.');
    if (!s.box || s.guest) throw new HttpError(409, 'Chưa đăng nhập Muse. Bấm "Mở Muse" để đăng nhập một lần rồi thử lại.');
  };
  await prepare();
  return {
    async fresh() { await p.goto(NEW); await prepare(); },
    async image({ prompt, refs = [], onStep }) {
      aborted();
      const before = await p.eval(POLL);
      if (refs.length && await p.attach('input[type="file"]', refs)) await sleep(4000);
      await p.eval(`(() => { const b = [...document.querySelectorAll(${JSON.stringify(BOX)})].find((e) => e.offsetParent !== null); b.focus(); return true; })()`);
      await p.type(prompt);
      await sleep(600);
      onStep?.('Đang gửi yêu cầu cho Muse…');
      if (await p.eval(SEND) !== 'sent') { await p.key('Enter', 'Enter', 13); }
      onStep?.('Muse đang vẽ ảnh…');
      const until = Date.now() + MAX_WAIT;
      let still = 0;
      let seen = '';
      while (Date.now() < until) {
        aborted();
        await sleep(2500);
        const s = await p.eval(POLL).catch(() => null);
        if (!s) continue;
        const fresh = s.images.filter((src) => !before.images.includes(src));
        if (!fresh.length) {
          if (LIMIT.test(s.text) && !LIMIT.test(before.text)) {
            const e = new HttpError(429, `Muse báo giới hạn tạo ảnh: "${s.text.slice(-160)}"`);
            e.rate = true;
            e.waitMs = 60 * 60000;
            throw e;
          }
          continue;
        }
        // Muse có thể ra ảnh dần hoặc nhiều ảnh cho một lệnh: chỉ lấy khi không còn báo đang vẽ và danh sách ảnh đứng yên vài lượt liền.
        if (s.busy) { still = 0; continue; }
        const sig = fresh.join('|');
        still = sig === seen ? still + 1 : 0;
        seen = sig;
        if (still >= 3) {
          const key = fresh.at(-1);
          const dataUrl = await p.eval(bytesOf(key), 60000);
          const bytes = Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64');
          if (bytes.length < 5000) throw new HttpError(502, 'Ảnh tải về quá nhỏ, có thể Muse chưa vẽ xong');
          return { bytes, ext: extOf(bytes) };
        }
      }
      throw new HttpError(504, 'Muse vẽ quá 6 phút chưa xong');
    },
  };
  };
  // openMuse chỉ để chắc trình duyệt đã chạy; tab nó trả về dành cho đăng nhập, không vẽ ở đó.
  const { port, page: login } = await openMuse(HOME, show);
  login.close();
  const opened = [];
  const release = () => { for (const { target, pg } of opened.splice(0)) { pg.close(); cdp.closeTarget(port, target.id); } };
  const workers = [];
  try {
    for (let i = 0; i < count; i++) {
      const target = await cdp.newWindow(port, NEW);
      const pg = await cdp.Page.open(target);
      opened.push({ target, pg });
      await pg.send('Page.enable');
      await pg.send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {});
      await pg.window(show, i).catch(() => {});
      workers.push(await build(pg));
    }
  } catch (e) {
    release();
    throw e;
  }
  return { workers, release };
}
