// Đăng video lên TikTok và Facebook Reels tự động, nhiều kênh. Mỗi kênh là một hồ sơ trình duyệt riêng (Edge / Chrome, đăng nhập TikTok một lần,
// phiên lưu trong hồ sơ đó) nên đăng được nhiều tài khoản. Tool mở trình duyệt, đưa video lên TikTok Studio, điền mô tả rồi bấm Đăng.
// Chưa đăng nhập thì báo "cần đăng nhập" và chờ bạn đăng nhập trong cửa sổ vừa mở, xong tool tự làm tiếp.
// Tool không đọc hay lưu mật khẩu. Giao diện TikTok hay đổi nên mỗi bước có phương án dự phòng; không chắc đã đăng được thì
// để nguyên cửa sổ và báo rõ để bạn kiểm tra.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { DATA, EXPORTS, HttpError, newId, readJson, writeJson } from './store.js';
import * as cdp from './cdp.js';
import { findBrowser } from './chatgpt.js';

const { sleep } = cdp;
const FILE = path.join(DATA, 'tiktok-channels.json');
const DIR = path.join(DATA, 'tiktok-profiles');
const BASE_PORT = 9401;
// Mỗi nền tảng: trang đăng, trang đăng nhập và dấu hiệu đang ở trang đăng.
export const PLATFORMS = {
  tiktok: { name: 'TikTok', upload: 'https://www.tiktok.com/tiktokstudio/upload?from=upload', login: 'https://www.tiktok.com/login', onUpload: `/tiktokstudio\\/upload/.test(location.href)` },
  facebook: { name: 'Facebook Reels', upload: 'https://www.facebook.com/reels/create', login: 'https://www.facebook.com/login', onUpload: `/facebook\\.com\\/reels\\/create/.test(location.href)` },
};
const platformOf = (c) => PLATFORMS[c.platform] || PLATFORMS.tiktok;

const read = () => { const d = readJson(FILE, {}); return { channels: d.channels || [], info: d.info || {} }; };
const write = (d) => writeJson(FILE, d);

/* ---------- Danh sách kênh ---------- */
export async function list() {
  const d = read();
  const channels = await Promise.all(d.channels.map(async (c) => ({
    id: c.id, name: c.name, platform: PLATFORMS[c.platform] ? c.platform : 'tiktok', open: await cdp.alive(c.port),
    loggedIn: d.info[c.id]?.loggedIn ?? null, checkedAt: d.info[c.id]?.checkedAt || 0, lastPost: d.info[c.id]?.lastPost || 0, draft: !!d.info[c.id]?.draft,
  })));
  return { channels, running: running(), job: job && view(job) };
}

const find = (id) => {
  const c = read().channels.find((x) => x.id === id);
  if (!c) throw new HttpError(404, 'Không tìm thấy kênh này');
  return c;
};

function setInfo(id, patch) {
  const d = read();
  if (!d.channels.some((c) => c.id === id)) return;
  d.info[id] = { ...d.info[id], ...patch };
  write(d);
}

export function add(name, platform = 'tiktok') {
  if (!PLATFORMS[platform]) throw new HttpError(400, 'Nền tảng này chưa hỗ trợ');
  const d = read();
  const clean = String(name || '').trim().slice(0, 60);
  if (!clean) throw new HttpError(400, 'Hãy đặt tên cho kênh (VD: Kênh Phật pháp)');
  if (d.channels.length >= 20) throw new HttpError(400, 'Tối đa 20 kênh');
  const port = Math.max(BASE_PORT - 1, ...d.channels.map((c) => c.port)) + 1;
  const channel = { id: newId(), name: clean, port, platform };
  d.channels.push(channel);
  write(d);
  return channel;
}

// Chỉ lưu nháp trên TikTok Studio, không đăng: bạn mở app TikTok trên điện thoại, vào Bản nháp rồi đăng ở đó.
export function setDraft(id, on) {
  find(id);
  setInfo(id, { draft: !!on });
  return { draft: !!on };
}

export function rename(id, name) {
  const d = read();
  const c = d.channels.find((x) => x.id === id);
  if (!c) throw new HttpError(404, 'Không tìm thấy kênh này');
  c.name = String(name || '').trim().slice(0, 60) || c.name;
  write(d);
  return c;
}

export async function remove(id) {
  if (running()) throw new HttpError(409, 'Đang đăng bài, đợi xong rồi xóa kênh');
  const c = find(id);
  await closeBrowser(c);
  const d = read();
  d.channels = d.channels.filter((x) => x.id !== id);
  delete d.info[id];
  write(d);
  try { fs.rmSync(path.join(DIR, id), { recursive: true, force: true }); } catch { /* trình duyệt còn giữ file: để lại */ }
}

/* ---------- Trình duyệt ---------- */
async function launch(c) {
  if (await cdp.alive(c.port)) return;
  const exe = findBrowser();
  if (!exe) throw new HttpError(400, 'Không tìm thấy Microsoft Edge hay Google Chrome trên máy để mở trang đăng.');
  const profile = path.join(DIR, c.id);
  fs.mkdirSync(profile, { recursive: true });
  spawn(exe, [`--remote-debugging-port=${c.port}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check',
    '--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling',
    '--window-size=1280,900', 'about:blank'], { detached: true, stdio: 'ignore' }).unref();
  for (let i = 0; i < 60; i++) {
    await sleep(500);
    if (await cdp.alive(c.port)) return;
  }
  throw new HttpError(502, 'Trình duyệt mở chậm quá hoặc không mở được.');
}

async function closeBrowser(c) {
  if (!await cdp.alive(c.port)) return;
  try {
    const info = await (await fetch(cdp.endpoint(c.port, '/json/version'), { signal: AbortSignal.timeout(3000) })).json();
    const ws = new WebSocket(info.webSocketDebuggerUrl);
    await new Promise((ok) => {
      ws.addEventListener('open', () => { ws.send(JSON.stringify({ id: 1, method: 'Browser.close' })); setTimeout(ok, 500); });
      ws.addEventListener('error', ok);
      setTimeout(ok, 4000);
    });
  } catch { /* đã đóng */ }
}

async function openPage(c, url) {
  await launch(c);
  const tabs = await cdp.targets(c.port);
  const target = tabs.find((t) => t.url === 'about:blank' || /tiktok\.com/.test(t.url)) || await cdp.newTab(c.port, 'about:blank');
  const page = await cdp.Page.open(target);
  await page.send('Page.enable');
  await page.send('Page.bringToFront').catch(() => {});
  if (url) await page.goto(url).catch(() => {});
  return page;
}

const FILE_INPUT = 'input[type="file"]';
const EDITOR = '.public-DraftEditor-content, [contenteditable="true"][role="textbox"], div[contenteditable="true"]';
const hasFile = `!!document.querySelector('${FILE_INPUT}')`;
const isLogin = `(() => /\\/(login|signup|checkpoint|recover)/i.test(location.pathname + location.search) || !!document.querySelector('input[type="password"], [data-e2e="login-modal"], iframe[src*="login"]'))()`;
const visible = (selector) => `(() => !![...document.querySelectorAll(${JSON.stringify(selector)})].find((x) => x.offsetParent !== null))()`;
const clickText = (words) => `(() => {
  const re = new RegExp('^(${words})$', 'i');
  const b = [...document.querySelectorAll('button, [role="button"]')].find((x) => x.offsetParent !== null && re.test((x.innerText || '').trim()) && !x.disabled && x.getAttribute('aria-disabled') !== 'true');
  if (b) { b.click(); return true; }
  return false;
})()`;
// Bấm phần tử bất kỳ (kể cả div) có chữ khớp: nút "Sửa ảnh bìa" của TikTok không phải là <button>.
const clickAny = (words) => `(() => {
  const re = new RegExp('^(${words})$', 'i');
  const els = [...document.querySelectorAll('button, [role="button"], [role="tab"], div, span, a')].filter((x) => x.offsetParent !== null && re.test((x.innerText || '').trim()));
  const e = els.sort((a, b) => a.querySelectorAll('*').length - b.querySelectorAll('*').length)[0];
  if (e) { e.click(); return true; }
  return false;
})()`;
const focusEditor = `(() => {
  const e = [...document.querySelectorAll(${JSON.stringify(EDITOR)})].find((x) => x.offsetParent !== null);
  if (!e) return false;
  e.focus();
  document.execCommand('selectAll');
  return true;
})()`;
// Nút Đăng của TikTok Studio: ưu tiên thuộc tính ổn định, dự phòng theo chữ.
const postReady = `(() => {
  const b = document.querySelector('button[data-e2e="post_video_button"]') || [...document.querySelectorAll('button')].find((x) => x.offsetParent !== null && /^(Post|Đăng)$/i.test((x.innerText || '').trim()));
  return !!b && b.offsetParent !== null && !b.disabled && b.getAttribute('aria-disabled') !== 'true' && b.getAttribute('data-disabled') !== 'true';
})()`;
const clickPost = `(() => {
  const b = document.querySelector('button[data-e2e="post_video_button"]') || [...document.querySelectorAll('button')].find((x) => x.offsetParent !== null && /^(Post|Đăng)$/i.test((x.innerText || '').trim()));
  if (!b) return false; b.scrollIntoView({ block: 'center' }); b.click(); return true;
})()`;
const SAVE_DRAFT = 'Save draft|Save as draft|Lưu bản nháp|Lưu nháp|Lưu thành bản nháp';
const drafted = `(() => /draft (is )?saved|saved (to|as) drafts?|Đã lưu (vào )?bản nháp|Bản nháp đã được lưu/i.test(document.body.innerText) || /tiktokstudio\\/content/.test(location.href))()`;
const posted = `(() => /tiktokstudio\\/content/.test(location.href) || /Your video (is being|has been) (uploaded|posted)|Video của bạn (đang|đã)|Manage your posts|Quản lý bài đăng/i.test(document.body.innerText))()`;

/* ---------- Đăng nhập ---------- */
// Mở cửa sổ TikTok của kênh để người dùng đăng nhập, rồi kiểm tra đã đăng nhập chưa.
export async function openLogin(id) {
  const c = find(id);
  const page = await openPage(c, platformOf(c).upload);
  try {
    let logged = false;
    for (let i = 0; i < 8 && !logged; i++) { await sleep(1000); logged = !(await page.eval(isLogin).catch(() => true)) && await page.eval(hasFile).catch(() => false); }
    setInfo(id, { loggedIn: logged, checkedAt: Date.now() });
    if (!logged) await page.goto(platformOf(c).login).catch(() => {});
    return { loggedIn: logged };
  } finally { page.close(); }
}

// Kiểm tra lại sau khi người dùng đăng nhập xong (cửa sổ phải còn mở).
export async function check(id) {
  const c = find(id);
  if (!await cdp.alive(c.port)) return { loggedIn: false, open: false };
  const page = await openPage(c);
  try {
    await page.goto(platformOf(c).upload);
    const until = Date.now() + 12000;
    let logged = false;
    while (Date.now() < until && !logged) { await sleep(1000); logged = await page.eval(hasFile).catch(() => false); }
    setInfo(id, { loggedIn: logged, checkedAt: Date.now() });
    return { loggedIn: logged, open: true };
  } finally { page.close(); }
}

/* ---------- Đăng bài ---------- */
let job = null;
export const running = () => !!job && !job.finished;
const view = (j) => ({ id: j.id, name: j.name, caption: j.caption, finished: j.finished, items: j.items.map((i) => ({ channelId: i.channelId, channel: i.channel, state: i.state, message: i.message })) });

export function cancel() {
  if (job) job.cancelled = true;
}

async function waitUntil(page, expression, ms, step) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (job?.cancelled) throw new Error('Đã hủy');
    if (await page.eval(expression).catch(() => false)) return true;
    await step?.();
    await sleep(1500);
  }
  return false;
}

// Bước 1 chung: mở trang đăng, chưa đăng nhập thì báo và chờ bạn đăng nhập (tối đa 10 phút), rồi đợi ô chọn file.
async function reachUpload(page, c, file, say) {
  const P = platformOf(c);
  let told = false, lastNav = 0;
  const ready = await waitUntil(page, `(${hasFile}) && !(${isLogin})`, 10 * 60 * 1000, async () => {
    if (await page.eval(isLogin).catch(() => false)) {
      if (!told) { told = true; setInfo(c.id, { loggedIn: false, checkedAt: Date.now() }); say('login', `Kênh "${c.name}" chưa đăng nhập ${P.name}. Hãy đăng nhập trong cửa sổ trình duyệt vừa mở, tool tự đăng tiếp ngay sau khi bạn đăng nhập xong.`); await page.send('Page.bringToFront').catch(() => {}); }
    } else if (!await page.eval(P.onUpload).catch(() => true) && Date.now() - lastNav > 8000) {
      lastNav = Date.now(); // đăng nhập xong thì trang chuyển về trang chủ: quay lại trang đăng
      await page.goto(P.upload).catch(() => {});
    }
  });
  if (!ready) throw new Error(told ? 'Hết 10 phút mà chưa đăng nhập' : `Không thấy ô tải video lên của ${P.name}`);
  setInfo(c.id, { loggedIn: true, checkedAt: Date.now() });
  say('working', `Đang đưa video lên ${P.name}…`);
  if (!await page.attach(FILE_INPUT, [file])) throw new Error('Không đưa được video vào trang đăng');
}

const editorText = `(() => { const e = [...document.querySelectorAll(${JSON.stringify(EDITOR)})].find((x) => x.offsetParent !== null); return e ? (e.innerText || '').replace(/\\s+/g, ' ').trim() : null; })()`;
// Xóa sạch ô mô tả rồi gõ nội dung. TikTok tự điền sẵn tên file video vào ô này, nếu không xóa thì bài đăng bị lặp tiêu đề.
async function writeCaption(page, caption) {
  const head = caption.replace(/\s+/g, ' ').trim().slice(0, 25);
  for (let attempt = 0; attempt < 4; attempt++) {
    if (!await page.eval(focusEditor)) throw new Error('Không điền được mô tả');
    for (let i = 0; i < 3 && await page.eval(editorText).catch(() => ''); i++) {
      // Ctrl+A rồi Xóa bằng bàn phím thật (execCommand đôi khi không chọn hết trong ô soạn thảo của TikTok).
      await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'a', code: 'KeyA', modifiers: 2, windowsVirtualKeyCode: 65, nativeVirtualKeyCode: 65, commands: ['selectAll'] });
      await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'a', code: 'KeyA', modifiers: 2, windowsVirtualKeyCode: 65, nativeVirtualKeyCode: 65 });
      await page.key('Backspace', 'Backspace', 8);
      await sleep(300);
    }
    await page.type(caption);
    await sleep(900);
    const now = await page.eval(editorText).catch(() => '');
    // Đúng khi nội dung bắt đầu bằng câu đầu của bài đăng (không còn tên file phía trước).
    if (now && now.replace(/\s+/g, ' ').startsWith(head)) return;
    await sleep(1000); // TikTok có thể điền tên file trễ: xóa và gõ lại
  }
  throw new Error('ô mô tả vẫn còn chữ thừa, hãy kiểm tra trong cửa sổ trình duyệt');
}

// Đặt ảnh bìa cho video TikTok: Sửa ảnh bìa → Tải ảnh bìa lên → chọn file → Xác nhận. Giao diện hay đổi nên lỗi thì chỉ báo, vẫn đăng.
async function setTikTokCover(page, cover) {
  if (!await waitUntil(page, clickAny('Edit cover|Chỉnh sửa ảnh bìa|Sửa ảnh bìa|Chỉnh ảnh bìa'), 90000)) throw new Error('không thấy nút sửa ảnh bìa');
  await sleep(1500);
  await waitUntil(page, clickAny('Upload cover|Tải ảnh bìa lên|Tải lên ảnh bìa|Tải ảnh lên'), 15000);
  await sleep(1000);
  if (!await waitUntil(page, `!!document.querySelector('input[type="file"][accept*="image"]')`, 15000)) throw new Error('không thấy ô tải ảnh bìa');
  if (!await page.attach('input[type="file"][accept*="image"]', [cover])) throw new Error('không đưa được ảnh bìa vào trang');
  await sleep(2500);
  if (!await waitUntil(page, clickText('Confirm|Xác nhận|Done|Hoàn tất|Save|Lưu'), 20000)) throw new Error('không bấm được Xác nhận ảnh bìa');
  await sleep(1500);
}

async function fillTikTok(page, caption, item, say) {
  if (!await waitUntil(page, visible(EDITOR), 120000)) throw new Error('Không thấy ô mô tả sau khi tải video lên');
  await sleep(1500);
  if (caption.trim()) {
    await writeCaption(page, caption);
  }
  if (item.cover) {
    say('working', 'Đang đặt ảnh bìa…');
    try { await setTikTokCover(page, item.cover); item.coverNote = ''; }
    catch (e) { item.coverNote = ` (chưa đặt được ảnh bìa: ${e.message})`; }
  }
  if (item.draft) {
    say('working', 'Đang chờ TikTok xử lý video để lưu nháp…');
    // Chờ nút Đăng sáng (video xử lý xong) rồi tìm nút Lưu bản nháp; nhiều tài khoản TikTok web chỉ có Đăng và Bỏ đi, không có nháp.
    if (!await waitUntil(page, postReady, 15 * 60 * 1000)) throw new Error('TikTok xử lý video quá lâu');
    if (!await waitUntil(page, clickText(SAVE_DRAFT), 20000)) { item.keepOpen = true; throw new Error('Trang đăng TikTok của tài khoản này không có nút Lưu bản nháp (chỉ có Đăng và Bỏ đi), nên video CHƯA được đăng và cũng chưa lưu nháp. Cửa sổ trình duyệt vẫn mở'); }
    const saved = await waitUntil(page, drafted, 60000, async () => { await page.eval(clickText('Save|Lưu|Confirm|Xác nhận|Save anyway')).catch(() => {}); });
    if (!saved) { item.keepOpen = true; throw new Error('Đã bấm Lưu bản nháp nhưng chưa thấy TikTok xác nhận. Hãy xem cửa sổ trình duyệt để kiểm tra'); }
    item.drafted = true;
    return;
  }
  // Chờ TikTok xử lý video xong (nút Đăng sáng lên) rồi bấm Đăng.
  say('working', 'Đang chờ TikTok xử lý video…');
  if (!await waitUntil(page, postReady, 15 * 60 * 1000)) throw new Error('TikTok xử lý video quá lâu, nút Đăng chưa sáng');
  say('working', 'Đang bấm Đăng…');
  if (!await page.eval(clickPost)) throw new Error('Không tìm thấy nút Đăng');
  // TikTok có thể hỏi "Đăng ngay?" khi đang kiểm tra bản quyền nhạc/nội dung.
  const ok = await waitUntil(page, posted, 90000, async () => { await page.eval(clickText('Post now|Đăng ngay|Post anyway|Vẫn đăng')).catch(() => {}); });
  if (!ok) { item.keepOpen = true; throw new Error('Đã bấm Đăng nhưng chưa thấy TikTok xác nhận. Hãy xem cửa sổ trình duyệt để kiểm tra'); }
}

// Facebook Reels hỏi qua vài màn hình: tải lên → Tiếp → Tiếp → (ô mô tả) → Chia sẻ.
const FB_SHARE = 'Share|Publish|Post|Chia sẻ|Đăng|Xuất bản';
const fbDone = `(() => !/facebook\\.com\\/reels\\/create/.test(location.href) || /Your reel (is|has been)|Reel của bạn|Đang xử lý reel|Reel đã được/i.test(document.body.innerText))()`;
async function fillFacebook(page, caption, item, say) {
  let filled = false, clicked = false;
  for (let i = 0; i < 100 && !clicked; i++) {
    if (job?.cancelled) throw new Error('Đã hủy');
    await sleep(3000);
    if (!filled && await page.eval(visible(EDITOR)).catch(() => false)) {
      if (caption.trim()) {
        await writeCaption(page, caption);
      }
      filled = true;
      say('working', 'Đã điền mô tả, đang chờ nút Chia sẻ…');
    }
    if (filled) clicked = await page.eval(clickText(FB_SHARE)).catch(() => false);
    else await page.eval(clickText('Next|Tiếp|Tiếp tục|Continue')).catch(() => {});
  }
  if (!clicked) throw new Error(filled ? 'Không thấy nút Chia sẻ của Facebook' : 'Không thấy ô mô tả của Facebook Reels');
  say('working', 'Đã bấm Chia sẻ, đang chờ Facebook xác nhận…');
  const ok = await waitUntil(page, fbDone, 120000, async () => { await page.eval(clickText('Share now|Chia sẻ ngay|Post anyway|Vẫn đăng')).catch(() => {}); });
  if (!ok) { item.keepOpen = true; throw new Error('Đã bấm Chia sẻ nhưng chưa thấy Facebook xác nhận. Hãy xem cửa sổ trình duyệt để kiểm tra'); }
}

async function postOne(item, file, body, title, say) {
  const c = find(item.channelId);
  // TikTok không đăng tiêu đề: chỉ mô tả + hashtag. Facebook Reels thì tiêu đề đứng đầu bài.
  const caption = c.platform === 'facebook' && title ? `${title}\n\n${body}` : body;
  say('working', 'Đang mở trình duyệt…');
  const page = await openPage(c, platformOf(c).upload);
  let finished = false;
  try {
    await reachUpload(page, c, file, say);
    await (c.platform === 'facebook' ? fillFacebook : fillTikTok)(page, caption, item, say);
    finished = true;
    setInfo(c.id, { lastPost: Date.now() });
    say('done', item.drafted ? `Đã lưu bản nháp${item.coverNote || ''}: mở TikTok trên điện thoại, vào Hồ sơ → Bản nháp để đăng` : `Đã đăng xong${item.coverNote || ''}`);
  } finally {
    page.close();
    if (finished) await closeBrowser(c); // đăng xong thì tắt trình duyệt cho nhẹ máy; phiên đăng nhập vẫn lưu trong hồ sơ
  }
}

// name: file mp4 trong thư mục xuất. channelIds: các kênh cần đăng (một hoặc nhiều).
export function post(name, caption, channelIds, notify, title = '') {
  if (running()) throw new HttpError(409, 'Đang đăng bài, đợi xong rồi đăng tiếp');
  const file = path.join(EXPORTS, String(name || ''));
  if (!name || !path.resolve(file).startsWith(path.resolve(EXPORTS)) || !/\.mp4$/i.test(file) || !fs.existsSync(file)) throw new HttpError(400, 'Chưa chọn video đã xuất để đăng');
  const d = read();
  const ids = [...new Set(channelIds || [])].filter((id) => d.channels.some((c) => c.id === id));
  if (!ids.length) throw new HttpError(400, 'Hãy chọn ít nhất một kênh để đăng');
  const text = String(caption || '').trim().slice(0, 2200);
  const head = String(title || '').trim().slice(0, 200);
  // Ảnh bìa: file thumbnail.* nằm cạnh video đã xuất (video AI tự có).
  const dir = path.dirname(file);
  const cover = fs.readdirSync(dir).filter((f) => /^thumbnail\.(png|jpe?g|webp)$/i.test(f)).map((f) => path.join(dir, f))[0] || '';
  job = {
    id: newId(), name, caption: text, finished: false, cancelled: false,
    items: ids.map((id) => ({ channelId: id, channel: d.channels.find((c) => c.id === id).name, state: 'queued', message: 'Đang chờ tới lượt', cover, draft: !!d.info[id]?.draft && d.channels.find((c) => c.id === id).platform !== 'facebook' })),
  };
  const mine = job;
  const send = () => notify({ type: 'tiktok', job: view(mine) });
  send();
  (async () => {
    for (const item of mine.items) {
      if (mine.cancelled) { item.state = 'error'; item.message = 'Đã hủy'; continue; }
      const say = (state, message) => { item.state = state; item.message = message; send(); };
      try { await postOne(item, file, text, head, say); }
      catch (e) { say('error', e.message); }
    }
    mine.finished = true;
    send();
  })();
  return view(job);
}

export function videos() {
  try {
    return fs.readdirSync(EXPORTS).filter((f) => /\.mp4$/i.test(f)).map((f) => {
      const s = fs.statSync(path.join(EXPORTS, f));
      return { name: f, size: s.size, time: s.mtimeMs };
    }).sort((a, b) => b.time - a.time).slice(0, 40);
  } catch { return []; }
}
