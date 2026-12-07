// Danh sách sản phẩm TikTok Shop và video review, lấy qua API ChoCode rồi lưu lại trên máy để đỡ tốn lượt.
// Chỉ gửi API key ChoCode, từ khóa và mã sản phẩm; tool không đọc hay gửi cookie TikTok.
import fs from 'node:fs';
import path from 'node:path';
import { DATA, HttpError, getSettings, readJson, writeJson } from './store.js';
import { ffmpeg } from './ffmpeg.js';

const BASE = process.env.CHOCODE_URL || 'https://tiktok-app.chocode.com.vn';
const DIR = path.join(DATA, 'chocode');
const CATALOG = path.join(DIR, 'catalog.json');
// Thử thực tế: tên thương hiệu cho kết quả đúng và nhiều hơn tên loại hàng.
const START = ['colorkey', 'cocoon', 'lemonade', 'lock&lock', 'baseus'];
const MAX_FOLLOW = 8; // gói miễn phí cho 10 lượt mỗi phút

const load = () => ({ keywords: START, products: {}, updatedAt: 0, quota: null, ...readJson(CATALOG, {}) });
function change(edit) {
  const catalog = load();
  edit(catalog);
  fs.mkdirSync(DIR, { recursive: true });
  writeJson(CATALOG, catalog);
}

export function view() {
  const { products, ...rest } = load();
  // Hàng lạc đề đã lỡ lưu từ trước cũng không hiện nữa.
  const shown = Object.values(products).filter((p) => p.keywords.some((k) => relevant(p.title, p.videos, k)));
  return { ...rest, configured: !!getSettings().chocodeKey, products: shown };
}

async function request(endpoint, params) {
  const key = getSettings().chocodeKey;
  if (!key) throw new HttpError(400, 'Chưa có API key ChoCode. Vào ⚙ Cài đặt để dán key.');
  const url = new URL(`/v1/tiktok/${endpoint}`, BASE);
  url.search = new URLSearchParams(params);
  let res, body;
  try {
    res = await fetch(url, { headers: { 'X-API-Key': key }, redirect: 'error', signal: AbortSignal.timeout(60000) });
    body = await res.json().catch(() => null);
  } catch (e) {
    throw new HttpError(502, e.name === 'TimeoutError' ? 'ChoCode quá 60 giây chưa trả lời' : 'Không kết nối được ChoCode, kiểm tra mạng rồi thử lại');
  }
  const remaining = res.headers.get('x-quota-remaining');
  if (remaining !== null) change((c) => { c.quota = { remaining: Number(remaining), limit: Number(res.headers.get('x-quota-limit')) || 0 }; });
  if (res.status === 401 || res.status === 403) throw new HttpError(400, 'ChoCode không nhận API key này. Kiểm tra lại trong ⚙ Cài đặt.');
  if (res.status === 429) throw new HttpError(429, 'ChoCode giới hạn số lượt (gói miễn phí 10 lượt mỗi phút, 1.000 lượt mỗi tháng). Đợi một phút rồi thử lại.');
  if (!res.ok || !body || body.status_code) {
    const why = String(body?.status_msg || body?.detail || '').slice(0, 150);
    throw new HttpError(502, `ChoCode báo lỗi ${res.status}${why ? `: ${why}` : ''}`);
  }
  return body;
}

/* ---------- Đọc dữ liệu trả về (dữ liệu bên ngoài: chỉ giữ đúng thứ cần) ---------- */
const text = (v, max = 300) => String(v ?? '').slice(0, max);
const image = (v) => (/^https:\/\//.test(v || '') ? String(v) : '');
const count = (v) => Math.max(0, Number(v) || 0);
const many = (v) => (Array.isArray(v) ? v : v ? [v] : []);

function toVideo(v) {
  const id = text(v?.aweme_id, 30);
  const url = String(v?.video_url || '').split('?')[0];
  if (!/^\d+$/.test(id) || !/^https:\/\/www\.tiktok\.com\/@[\w.-]*\/video\/\d+$/.test(url)) return null;
  const s = v.statistics || {};
  return {
    id, url,
    desc: text(v.desc),
    creator: text(v.creator?.nickname || v.creator?.unique_id, 80),
    handle: text(v.creator?.unique_id, 60),
    cover: image(v.cover_url),
    seconds: Math.round(count(v.duration_ms) / 1000),
    created: count(v.create_time),
    views: count(s.play_count), likes: count(s.digg_count), comments: count(s.comment_count), shares: count(s.share_count),
  };
}

const mergeVideos = (old, found) => {
  const byId = new Map([...old, ...found.filter(Boolean)].map((v) => [v.id, v]));
  return [...byId.values()].sort((a, b) => b.views - a.views).slice(0, 50);
};

function matches(title, keyword) {
  const have = title.toLocaleLowerCase('vi');
  return keyword.toLocaleLowerCase('vi').split(/\s+/).every((w) => have.includes(w));
}

// Không có hàng đúng từ khóa thì ChoCode trả về sản phẩm chẳng liên quan (tìm sách ra máy cạo râu).
// Chỉ nhận khi tên sản phẩm hoặc mô tả một video chứa phần lớn các chữ của từ khóa.
const wordsOf = (s) => String(s).normalize('NFC').toLocaleLowerCase('vi').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
function resembles(content, keyword) {
  const want = [...new Set(wordsOf(keyword))];
  const have = new Set(wordsOf(content));
  const need = want.length <= 2 ? want.length : Math.ceil(want.length * 0.6);
  return want.filter((w) => have.has(w)).length >= need;
}
const relevant = (title, videos, keyword) => matches(title, keyword) || [title, ...videos.map((v) => v.desc)].some((c) => resembles(c, keyword));

function keep(catalog, raw, keyword) {
  const id = text(raw?.product_id, 30);
  if (!/^\d{8,}$/.test(id) || !raw.title) return false;
  const old = catalog.products[id] || { id, keywords: [], videos: [], commission: null, videosAt: 0, matched: false };
  const categories = many(raw.categories).sort((a, b) => a.level - b.level).map((c) => text(c.category_name, 80)).filter(Boolean);
  const title = text(raw.title);
  const found = [...many(raw.affiliate_video), ...many(raw.affiliate_videos)].map(toVideo).filter(Boolean);
  if (!relevant(title, found, keyword)) return false;
  catalog.products[id] = {
    ...old,
    title,
    sellerId: /^\d+$/.test(raw.seller_id) ? String(raw.seller_id) : old.sellerId || '',
    cover: image(raw.cover_url) || old.cover || '',
    url: /^https:\/\/shop\.tiktok\.com\//.test(raw.seo_url || '') ? raw.seo_url : `https://shop.tiktok.com/vn/pdp/${id}`,
    categories: categories.length ? categories : old.categories || [],
    keywords: [...new Set([...old.keywords, keyword])],
    matched: old.matched || matches(title, keyword),
    videos: mergeVideos(old.videos, found),
    seenAt: Date.now(),
  };
  return true;
}

async function find(keyword) {
  const body = await request('search_shop_products', { keyword, count: 30 });
  let found = 0;
  change((c) => {
    for (const raw of many(body.products)) if (keep(c, raw, keyword)) found++;
    c.updatedAt = Date.now();
  });
  return found;
}

const cleanKeyword = (k) => String(k || '').replace(/\s+/g, ' ').trim().slice(0, 60);

// Tìm một từ khóa mới; từ khóa có kết quả thì được theo dõi để lần sau tự cập nhật.
export async function search(input) {
  const keyword = cleanKeyword(input);
  if (!keyword) throw new HttpError(400, 'Nhập tên sản phẩm hoặc thương hiệu');
  const found = await find(keyword);
  if (found) change((c) => { c.keywords = [keyword, ...c.keywords.filter((k) => k !== keyword)].slice(0, MAX_FOLLOW); });
  return { found, ...view() };
}

export const unfollow = (keyword) => {
  change((c) => { c.keywords = c.keywords.filter((k) => k !== keyword); });
  return view();
};

let refreshing = null;
export function refresh() {
  refreshing ||= (async () => {
    let warning = '';
    for (const keyword of load().keywords.slice(0, MAX_FOLLOW)) {
      try { await find(keyword); }
      catch (e) { warning = e.message; break; } // lỗi key, hết lượt hay mất mạng thì dừng, khỏi tốn thêm
    }
    // Lỗi giữa chừng vẫn ghi mốc để mở trang lại không gọi dồn.
    change((c) => { c.updatedAt = Date.now(); });
    return { warning, ...view() };
  })().finally(() => { refreshing = null; });
  return refreshing;
}

function productOf(id) {
  const product = load().products[id];
  if (!product) throw new HttpError(404, 'Sản phẩm này không còn trong danh sách');
  return product;
}

export async function videos(id) {
  const product = productOf(id);
  // Phải gửi kèm mã người bán, thiếu thì ChoCode tự điền shop khác và trả về rỗng.
  const body = await request('get_product_affiliate_videos', { product_id: id, seller_id: product.sellerId, keyword: product.title.slice(0, 60), count: 20 });
  const found = many(body.affiliate_videos)
    .filter((v) => !v.attached_products?.length || v.attached_products.some((p) => String(p.product_id) === id))
    .map(toVideo);
  change((c) => {
    const p = c.products[id];
    if (!p) return;
    p.videos = mergeVideos(p.videos, found);
    p.videosAt = Date.now();
  });
  return productOf(id);
}

// Ảnh bìa video của TikTok ở dạng HEIC, trình duyệt không đọc được: tải về đổi sang JPG và giữ lại.
export async function cover(videoId) {
  const file = path.join(DIR, 'covers', `${videoId}.jpg`);
  if (!/^\d+$/.test(videoId)) throw new HttpError(404, 'Không có ảnh');
  if (fs.existsSync(file)) return file;
  const source = Object.values(load().products).flatMap((p) => p.videos).find((v) => v.id === videoId)?.cover;
  // Chỉ tải từ máy chủ ảnh của TikTok.
  if (!source || !/(^|\.)(tiktokcdn(-\w+)?|ibyteimg)\.com$/.test(new URL(source).hostname)) throw new HttpError(404, 'Không có ảnh');
  const raw = `${file}.src`;
  try {
    const res = await fetch(source, { signal: AbortSignal.timeout(20000) });
    const bytes = res.ok ? Buffer.from(await res.arrayBuffer()) : null;
    if (!bytes || bytes.length > 3e6) throw new Error('khong tai duoc');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(raw, bytes);
    await ffmpeg(['-i', raw, '-frames:v', '1', '-vf', 'scale=180:-2', file]);
    return file;
  } catch {
    throw new HttpError(404, 'Ảnh bìa đã hết hạn hoặc không tải được');
  } finally {
    fs.rmSync(raw, { force: true });
  }
}

// ChoCode không trả hoa hồng nên người dùng tự ghi để lọc.
export function note(id, commission) {
  productOf(id);
  const value = commission === '' || commission === null ? null : Number(commission);
  if (value !== null && !(value >= 0 && value <= 100)) throw new HttpError(400, 'Hoa hồng là số từ 0 đến 100');
  change((c) => { c.products[id].commission = value; });
  return productOf(id);
}

export function remove(id) {
  productOf(id);
  change((c) => { delete c.products[id]; });
}
