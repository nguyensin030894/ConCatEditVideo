// Trang Sản phẩm: danh sách sản phẩm TikTok Shop, lọc, xem video review và đưa link sang phần viết kịch bản.
import { $, api, busy, toast } from './core.js';
import { pause } from './preview.js';
import { useReference } from './panels.js';

const STALE = 12 * 60 * 60 * 1000; // mở trang mà dữ liệu cũ hơn mốc này thì tự gọi lại danh sách
const MAX_LINKS = 5;

const page = $('#productPage');
let data = { products: [], keywords: [] };
let current = null; // mã sản phẩm đang mở
const YT = 'youtube'; // mã của mục kết quả tìm trên YouTube
let tube = null; // kết quả tìm YouTube của lần tìm gần nhất, không lưu xuống đĩa
const picked = new Map(); // link video đã tích -> true

const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter(Boolean));
  return node;
};
const short = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}Tr` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}N` : String(n));
const sum = (p, key) => p.videos.reduce((t, v) => t + v[key], 0);
const picture = (src, className) => el('div', { className }, src && el('img', { src, loading: 'lazy', referrerPolicy: 'no-referrer', alt: '', onerror() { this.remove(); } }));
const outside = (href, label) => el('a', { href, target: '_blank', rel: 'noreferrer', textContent: label });
const status = (message, isError) => { $('#prStatus').textContent = message; $('#prStatus').classList.toggle('bad', !!isError); };

function shown() {
  const words = $('#prFilter').value.toLocaleLowerCase('vi').split(/\s+/).filter(Boolean);
  const category = $('#prCategory').value;
  const minViews = Number($('#prViews').value);
  const minRate = Number($('#prRate').value) || 0;
  const exact = $('#prExact').checked;
  const sorters = {
    views: (p) => sum(p, 'views'), likes: (p) => sum(p, 'likes'), videos: (p) => p.videos.length,
    commission: (p) => p.commission ?? -1, seen: (p) => p.seenAt,
  };
  const by = sorters[$('#prSort').value];
  return data.products
    .filter((p) => words.every((w) => p.title.toLocaleLowerCase('vi').includes(w))
      && (!category || p.categories[0] === category)
      && sum(p, 'views') >= minViews
      && (!minRate || (p.commission ?? -1) >= minRate)
      && (!exact || p.matched))
    .sort((a, b) => by(b) - by(a));
}

function renderList() {
  const list = shown();
  $('#prList').replaceChildren(...list.map((p) => el('button', { className: `prCard${p.id === current ? ' on' : ''}`, onclick: () => open(p.id) },
    picture(p.cover, 'prCover'),
    el('div', { className: 'prInfo' },
      el('b', { textContent: p.title }),
      el('span', { className: 'muted', textContent: p.categories[0] || 'Chưa rõ ngành' }),
      el('span', { textContent: `👁 ${short(sum(p, 'views'))} · ❤ ${short(sum(p, 'likes'))} · 🎬 ${p.videos.length} video` }),
      el('span', { className: 'prTags' },
        p.commission !== null && el('em', { textContent: `Hoa hồng ${p.commission}%` }),
        !p.matched && el('em', { className: 'warn', textContent: 'Không khớp từ khóa' }))))));
  if (!list.length && !tube) {
    $('#prList').replaceChildren(el('p', { className: 'muted', textContent: data.products.length ? 'Không có sản phẩm nào hợp bộ lọc.' : 'Chưa có sản phẩm. Gõ tên thương hiệu hoặc sản phẩm ở trên rồi bấm Tìm.' }));
  }
  if (tube) {
    $('#prList').prepend(el('button', { className: `prCard${current === YT ? ' on' : ''}`, onclick: () => open(YT) },
      picture(tube.videos[0]?.cover, 'prCover'),
      el('div', { className: 'prInfo' },
        el('b', { textContent: `▶ Video YouTube: ${tube.keyword}` }),
        el('span', { className: 'muted', textContent: `${tube.videos.length} video tìm được` }))));
  }
  $('#prCount').textContent = `${list.length}/${data.products.length} sản phẩm`;
}

function render() {
  const categories = [...new Set(data.products.map((p) => p.categories[0]).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'vi'));
  const chosen = $('#prCategory').value;
  $('#prCategory').replaceChildren(new Option('Tất cả ngành', ''), ...categories.map((c) => new Option(c)));
  $('#prCategory').value = categories.includes(chosen) ? chosen : '';
  $('#prKeywords').replaceChildren(el('span', { className: 'muted', textContent: 'Đang theo dõi:' }), ...data.keywords.map((k) => el('button', {
    className: 'ghost', textContent: `${k} ✕`, title: 'Bỏ theo dõi từ khóa này',
    onclick: () => api('/api/products/unfollow', { method: 'POST', json: { keyword: k } }).then(apply, (e) => toast(e.message, true)),
  })));
  const q = data.quota;
  $('#prQuota').textContent = q ? `Còn ${q.remaining}/${q.limit} lượt ChoCode` : '';
  renderList();
  renderDetail();
}

function apply(next) {
  data = next;
  render();
}

function tickBox(url) {
  const tick = el('input', { type: 'checkbox', checked: picked.has(url) });
  tick.onchange = () => {
    if (tick.checked && picked.size >= MAX_LINKS) { tick.checked = false; return toast(`Chọn tối đa ${MAX_LINKS} video`, true); }
    if (tick.checked) picked.set(url, true); else picked.delete(url);
    renderDetail();
  };
  return tick;
}

function writeButton(topic) {
  const write = el('button', { className: 'primary wide', textContent: `✍ Viết kịch bản theo video đã chọn (${picked.size})`, disabled: !picked.size });
  write.onclick = () => busy(write, 'Đang chuyển…', async () => {
    if (!(await useReference(topic, [...picked.keys()]))) return;
    close();
    toast('Đã đưa link sang tab Kịch bản AI. Kiểm tra rồi bấm Viết kịch bản.');
  });
  return write;
}

function renderTube(box) {
  const videos = tube.videos.map((v) => {
    const long = v.seconds > tube.maxSeconds;
    const tick = tickBox(v.url);
    tick.disabled = long;
    return el('div', { className: 'prVideo' },
      el('label', { className: 'check' }, tick, picture(v.cover, 'prShot')),
      el('div', { className: 'prInfo' },
        el('b', { textContent: v.title }),
        el('span', { className: 'muted', textContent: v.creator }),
        el('span', { textContent: `👁 ${short(v.views)}${v.seconds ? ` · ${Math.floor(v.seconds / 60)}:${String(v.seconds % 60).padStart(2, '0')}` : ''}${long ? ` · dài hơn ${tube.maxSeconds / 60} phút, không đọc được` : ''}` }),
        outside(v.url, 'Xem trên YouTube ↗')));
  });
  box.replaceChildren(
    el('div', { className: 'row prMore' }, el('b', { className: 'grow', textContent: `Video YouTube: ${tube.keyword} (${videos.length})` })),
    ...(videos.length ? videos : [el('p', { className: 'muted', textContent: 'YouTube không có video nào cho từ khóa này.' })]),
    writeButton(tube.keyword));
}

function renderDetail() {
  const box = $('#prDetail');
  if (current === YT && tube) return renderTube(box);
  const p = data.products.find((x) => x.id === current);
  if (!p) return box.replaceChildren(el('p', { className: 'muted', textContent: 'Bấm một sản phẩm để xem video các kênh đang review.' }));
  const rate = el('input', { type: 'number', min: 0, max: 100, step: 0.5, value: p.commission ?? '', placeholder: '%' });
  rate.onchange = () => api(`/api/products/${p.id}`, { method: 'PUT', json: { commission: rate.value } }).then(replace, (e) => toast(e.message, true));
  const more = el('button', { textContent: p.videosAt ? '⟳ Tìm thêm video (1 lượt)' : 'Tìm video review (1 lượt)' });
  more.onclick = () => busy(more, 'Đang tìm…', () => loadVideos(p.id));
  const videos = p.videos.map((v) => {
    return el('div', { className: 'prVideo' },
      el('label', { className: 'check' }, tickBox(v.url), picture(v.cover && `/api/products/cover/${v.id}`, 'prShot')),
      el('div', { className: 'prInfo' },
        el('b', { textContent: v.creator || v.handle || 'Kênh TikTok' }),
        el('span', { className: 'muted', textContent: v.desc }),
        el('span', { textContent: `👁 ${short(v.views)} · ❤ ${short(v.likes)} · 💬 ${short(v.comments)}${v.seconds ? ` · ${v.seconds}s` : ''}` }),
        outside(v.url, 'Xem trên TikTok ↗')));
  });
  const drop = el('button', { className: 'ghost', textContent: '🗑 Bỏ khỏi danh sách' });
  drop.onclick = () => api(`/api/products/${p.id}`, { method: 'DELETE' }).then(() => {
    data.products = data.products.filter((x) => x.id !== p.id);
    current = null;
    picked.clear();
    render();
  }, (e) => toast(e.message, true));
  box.replaceChildren(
    el('div', { className: 'prHead' }, picture(p.cover, 'prCover'), el('div', { className: 'prInfo' },
      el('b', { textContent: p.title }),
      el('span', { className: 'muted', textContent: p.categories.join(' › ') }),
      outside(p.url, 'Mở trên TikTok Shop ↗'))),
    el('div', { className: 'row' }, el('span', { textContent: 'Hoa hồng (bạn tự ghi) %' }), rate, el('span', { className: 'grow' }), drop),
    el('div', { className: 'row prMore' }, el('b', { className: 'grow', textContent: `Video review (${p.videos.length})` }), more),
    ...(videos.length ? videos : [el('p', { className: 'muted', textContent: p.videosAt ? 'ChoCode không trả về video nào cho sản phẩm này.' : 'Chưa tìm video.' })]),
    writeButton(p.title));
}

function replace(product) {
  data.products = data.products.map((p) => (p.id === product.id ? product : p));
  render();
}

async function loadVideos(id) {
  const product = await api(`/api/products/${id}/videos`, { method: 'POST' });
  const { quota } = await api('/api/products');
  data.quota = quota;
  replace(product);
}

function open(id) {
  if (current !== id) picked.clear();
  current = id;
  renderList();
  renderDetail();
  $('#prDetail').scrollTop = 0;
  const p = data.products.find((x) => x.id === id);
  // Lần đầu mở sản phẩm thì tìm video luôn; kết quả được lưu nên mở lại không tốn lượt.
  if (p && !p.videosAt) loadVideos(id).catch((e) => toast(e.message, true));
}

async function reload() {
  await busy($('#prRefresh'), 'Đang lấy danh sách…', async () => {
    status('Đang gọi ChoCode lấy danh sách sản phẩm…');
    const next = await api('/api/products/refresh', { method: 'POST' });
    apply(next);
    status(next.warning || `Cập nhật lúc ${new Date(next.updatedAt).toLocaleTimeString('vi-VN')}`, !!next.warning);
  });
}

async function show() {
  pause();
  page.hidden = false;
  try {
    apply(await api('/api/products'));
    if (!data.configured) return status('Chưa có API key ChoCode. Vào ⚙ Cài đặt để dán key rồi mở lại trang này.', true);
    if (data.keywords.length && Date.now() - data.updatedAt > STALE) await reload();
    else status(data.updatedAt ? `Dữ liệu lúc ${new Date(data.updatedAt).toLocaleString('vi-VN')}` : '');
  } catch (e) { status(e.message, true); }
}

function close() {
  page.hidden = true;
  $('#openProducts').classList.remove('primary');
}

$('#openProducts').onclick = () => {
  if (!page.hidden) return close();
  $('#openProducts').classList.add('primary');
  show();
};
$('#prClose').onclick = close;
$('#prRefresh').onclick = reload;
$('#prSearch').onclick = () => busy($('#prSearch'), 'Đang tìm…', async () => {
  const keyword = $('#prWord').value.trim();
  if (!keyword) throw new Error('Nhập tên sản phẩm hoặc thương hiệu');
  status('Đang tìm trên ChoCode và YouTube…');
  tube = null;
  if (current === YT) { current = null; picked.clear(); }
  renderList();
  renderDetail();
  const [shop, youtube] = await Promise.allSettled([
    api('/api/products/search', { method: 'POST', json: { keyword } }),
    api('/api/products/youtube', { method: 'POST', json: { keyword } }),
  ]);
  $('#prFilter').value = '';
  $('#prSort').value = 'seen';
  if (youtube.status === 'fulfilled') tube = youtube.value;
  if (shop.status === 'fulfilled') apply(shop.value); else render();
  const found = shop.value?.found || 0;
  if (!found && tube?.videos.length) open(YT);
  const shopText = shop.status === 'rejected' ? shop.reason.message : found ? `${found} sản phẩm` : 'ChoCode không có sản phẩm khớp';
  const tubeText = tube ? `${tube.videos.length} video YouTube` : youtube.reason.message;
  status(`“${keyword}”: ${shopText} · ${tubeText}. `, !found && !tube?.videos.length);
  $('#prStatus').append(outside(`https://www.tiktok.com/search/video?q=${encodeURIComponent(`review ${keyword}`)}`, 'Tìm thêm trên TikTok ↗'));
});
$('#prWord').onkeydown = (e) => { if (e.key === 'Enter') $('#prSearch').click(); };
for (const id of ['prFilter', 'prCategory', 'prViews', 'prRate', 'prExact', 'prSort']) $(`#${id}`).addEventListener('input', renderList);
addEventListener('keydown', (e) => { if (e.key === 'Escape' && !page.hidden && !$('#dialog').open) close(); });
