// Đăng video lên kênh: sau khi xuất, mở một cửa sổ Edge / Chrome riêng (hồ sơ riêng, bạn đăng nhập một lần), đưa video lên trang đăng
// của Facebook Reels / TikTok và điền sẵn tiêu đề, mô tả, hashtag. Tool KHÔNG bấm nút Đăng: bạn xem lại rồi tự bấm.
// Tool không đọc hay lưu mật khẩu; phiên đăng nhập nằm trong hồ sơ trình duyệt đó. Giao diện các trang này hay đổi nên mỗi bước đều có
// phương án dự phòng; nếu không điền được thì để nguyên trang đó cho bạn làm tiếp và báo rõ.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { DATA, EXPORTS, HttpError } from './store.js';
import * as cdp from './cdp.js';
import { findBrowser } from './chatgpt.js';
import * as auto from './auto.js';

const { sleep } = cdp;
const PORT = Number(process.env.TOOL_SOCIAL_PORT) || 9334;
const PROFILE = path.join(DATA, 'social-profile');

export const PLATFORMS = {
  facebook: { name: 'Facebook Reels', url: 'https://www.facebook.com/reels/create' },
  tiktok: { name: 'TikTok', url: 'https://www.tiktok.com/tiktokstudio/upload?from=upload' },
};

async function launch() {
  if (await cdp.alive(PORT)) return;
  const exe = findBrowser();
  if (!exe) throw new HttpError(400, 'Không tìm thấy Microsoft Edge hay Google Chrome trên máy để mở trang đăng.');
  fs.mkdirSync(PROFILE, { recursive: true });
  spawn(exe, [`--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`, '--no-first-run', '--no-default-browser-check', '--window-size=1280,900', 'about:blank'],
    { detached: true, stdio: 'ignore' }).unref();
  for (let i = 0; i < 60; i++) {
    await sleep(500);
    if (await cdp.alive(PORT)) return;
  }
  throw new HttpError(502, 'Trình duyệt mở chậm quá hoặc không mở được.');
}

// Nội dung bài đăng: tiêu đề, mô tả, hashtag do AI viết ở bước 2 (đã sửa tay thì lấy bản sửa).
// Tách tiêu đề với phần mô tả + hashtag: TikTok chỉ dùng phần sau, Facebook Reels dùng cả hai.
export function captionParts(job) {
  const p = job.post || {};
  return { title: String(p.title || job.title || '').trim(), body: [p.description || '', (p.hashtags || []).join(' ')].map((x) => String(x).trim()).filter(Boolean).join('\n\n').slice(0, 2000) };
}

export function captionOf(job) {
  const p = job.post || {};
  const tags = (p.hashtags || []).join(' ');
  return [p.title || job.title || '', p.description || '', tags].map((x) => String(x).trim()).filter(Boolean).join('\n\n').slice(0, 2000);
}

const FILE_INPUT = 'input[type="file"]';
const EDITOR = '[contenteditable="true"][role="textbox"], .public-DraftEditor-content, div[contenteditable="true"]';

const visible = (selector) => `(() => { const e = [...document.querySelectorAll(${JSON.stringify(selector)})].find((x) => x.offsetParent !== null); return !!e; })()`;
const isLogin = `(() => /login|checkpoint|accounts/i.test(location.pathname + location.search) || !!document.querySelector('input[type="password"]'))()`;
const clickText = (words) => `(() => {
  const re = new RegExp('^(${words})$', 'i');
  const b = [...document.querySelectorAll('button, [role="button"], div[tabindex="0"]')].find((x) => x.offsetParent !== null && re.test((x.innerText || '').trim()) && !x.disabled && x.getAttribute('aria-disabled') !== 'true');
  if (b) { b.click(); return true; }
  return false;
})()`;
const focusEditor = `(() => {
  const e = [...document.querySelectorAll(${JSON.stringify(EDITOR)})].find((x) => x.offsetParent !== null);
  if (!e) return false;
  e.focus();
  document.execCommand('selectAll');
  return true;
})()`;

async function waitFor(page, expression, ms, onWait) {
  const until = Date.now() + ms;
  let told = false;
  while (Date.now() < until) {
    if (await page.eval(expression).catch(() => false)) return true;
    if (!told && onWait && await page.eval(isLogin).catch(() => false)) { told = true; onWait(); }
    await sleep(1500);
  }
  return false;
}

async function fill(page, key, file, caption, say) {
  const { name } = PLATFORMS[key];
  await page.goto(PLATFORMS[key].url);
  const loginNote = () => say(key, 'login', `${name}: hãy đăng nhập trong cửa sổ vừa mở, tool sẽ tự làm tiếp sau khi bạn đăng nhập xong.`);
  // Đợi ô chọn file (khi chưa đăng nhập thì chờ bạn đăng nhập, tối đa 10 phút).
  if (!await waitFor(page, `!!document.querySelector('${FILE_INPUT}')`, 10 * 60 * 1000, loginNote)) return say(key, 'manual', `${name}: không thấy ô tải video lên. Bạn đưa video lên thủ công (file ở thư mục xuất).`);
  say(key, 'working', `${name}: đang đưa video lên…`);
  if (!await page.attach(FILE_INPUT, [file])) return say(key, 'manual', `${name}: không đưa được video vào trang. Bạn kéo file vào thủ công.`);
  // Facebook hỏi qua vài màn hình (Tiếp) rồi mới tới ô mô tả; TikTok hiện ô mô tả ngay khi video tải xong.
  let editor = false;
  for (let i = 0; i < 12 && !editor; i++) {
    await sleep(4000);
    editor = await page.eval(visible(EDITOR)).catch(() => false);
    if (!editor) await page.eval(clickText('Tiếp|Next|Continue|Tiếp tục')).catch(() => {});
  }
  if (!editor || !await page.eval(focusEditor).catch(() => false)) return say(key, 'manual', `${name}: video đã lên nhưng chưa điền được mô tả. Bạn dán thủ công (nội dung ở file ghi-chu.txt cạnh video).`);
  await page.type(caption);
  return say(key, 'ready', `${name}: đã điền sẵn video, tiêu đề, mô tả, hashtag. Bạn xem lại rồi bấm Đăng.`);
}

// name: tên file video đã xuất (so với thư mục xuất). platforms: ['facebook', 'tiktok'].
export async function open(projectId, name, platforms, notify) {
  const job = auto.load(projectId);
  if (!job) throw new HttpError(404, 'Không tìm thấy video AI này');
  const file = path.join(EXPORTS, name || '');
  if (!name || !path.resolve(file).startsWith(path.resolve(EXPORTS)) || !fs.existsSync(file)) throw new HttpError(400, 'Chưa có video đã xuất để đăng');
  const keys = [...new Set(platforms || [])].filter((k) => PLATFORMS[k]);
  if (!keys.length) throw new HttpError(400, 'Chưa chọn nền tảng để đăng');
  await launch();
  const caption = captionOf(job);
  const say = (platform, state, message) => notify({ type: 'publish', projectId, platform, state, message });
  // Làm lần lượt từng nền tảng, mỗi nền tảng một tab riêng; chạy nền, trả lời ngay cho giao diện.
  (async () => {
    for (const key of keys) {
      let page;
      try {
        const target = await cdp.newTab(PORT, 'about:blank');
        page = await cdp.Page.open(target);
        await page.send('Page.enable');
        await page.send('Page.bringToFront').catch(() => {});
        await fill(page, key, file, caption, say);
      } catch (e) {
        say(key, 'manual', `${PLATFORMS[key].name}: ${e.message}. Bạn đăng thủ công (video và nội dung ở thư mục xuất).`);
      } finally {
        page?.close(); // chỉ ngắt kết nối, tab vẫn mở cho bạn bấm Đăng
      }
    }
  })();
  return { started: keys.map((k) => PLATFORMS[k].name) };
}
