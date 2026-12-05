// Phần "Nội dung đăng bài" trong hộp thoại xuất video: tiêu đề chuẩn SEO, hashtag, mô tả và tên giỏ hàng.
import { state, api, busy, toast, changed } from './core.js';
import { CHANNELS, CART_LIMIT, countChars, clip } from './channels.js';

const cartLimit = () => Math.min(200, Math.max(10, Math.round(Number(localStorage.getItem('cartLimit'))) || CART_LIMIT));

// Nội dung video để AI dựa vào: lời đọc trước, chưa có thì lấy chữ trên timeline.
function content(project) {
  const written = (project.voiceText || '').trim() || (project.script || '').trim();
  return written || project.clips.filter((c) => c.type === 'text').sort((a, b) => a.start - b.start).map((c) => c.text).join(' ').trim();
}

async function copy(text) {
  if (!text.trim()) return toast('Chưa có gì để sao chép', true);
  try { await navigator.clipboard.writeText(text); toast('Đã sao chép'); }
  catch { toast('Không sao chép được, hãy bôi đen rồi Ctrl+C', true); }
}

const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

// Một ô chữ có đếm ký tự và nút sao chép; không gõ quá giới hạn được.
function field(value, max, save, rows) {
  const input = el(rows ? 'textarea' : 'input', rows ? { rows } : {});
  const count = el('span', { className: 'muted count' });
  const show = () => {
    const n = countChars(input.value);
    count.textContent = `${n}/${max}`;
    count.classList.toggle('over', n > max);
  };
  input.value = value;
  input.oninput = () => {
    if (countChars(input.value) > max) input.value = [...input.value.normalize('NFC')].slice(0, max).join('');
    show();
    save(input.value);
  };
  show();
  const button = el('button', { textContent: '⧉', title: 'Sao chép', onclick: () => copy(input.value) });
  return el('div', { className: 'row postRow' }, input, count, button);
}

export function mountPost(box) {
  const project = state.project;
  const channel = el('select');
  channel.replaceChildren(...Object.entries(CHANNELS).map(([id, c]) => new Option(c.label, id)));
  const fallback = project.ratio === '16:9' ? 'youtube' : 'tiktok';
  channel.value = CHANNELS[project.post?.channel] ? project.post.channel : CHANNELS[project.platform] ? project.platform : fallback;
  const limit = el('input', { type: 'number', min: 10, max: 200, value: cartLimit() });
  const limitRow = el('label', { className: 'check' }, 'Giới hạn ký tự tên giỏ hàng', limit);
  const make = el('button', { className: 'primary wide' });
  const result = el('div');

  const render = () => {
    const rules = CHANNELS[channel.value];
    limitRow.hidden = !rules.cart;
    const post = project.post?.channel === channel.value ? project.post : null;
    make.textContent = post ? '✨ Gợi ý lại' : '✨ Gợi ý tiêu đề, hashtag' + (rules.cart ? ', giỏ hàng' : '');
    result.replaceChildren();
    if (!post) return;
    const store = () => changed();
    result.append(el('label', { textContent: `Tiêu đề chuẩn SEO (tối đa ${rules.title} ký tự)` }));
    post.titles.forEach((title, i) => result.append(field(title, rules.title, (v) => { post.titles[i] = v; store(); })));
    result.append(el('label', { textContent: `Hashtag (nên dùng tối đa ${rules.tags})` }), field(post.hashtags, 300, (v) => { post.hashtags = v; store(); }));
    result.append(el('label', { textContent: 'Mô tả bài đăng' }), field(post.description, rules.caption, (v) => { post.description = v; store(); }, 4));
    if (rules.cart) {
      result.append(el('label', { textContent: `Tên sản phẩm ở giỏ hàng (tối đa ${cartLimit()} ký tự)` }));
      post.cart.forEach((name, i) => result.append(field(name, cartLimit(), (v) => { post.cart[i] = v; store(); })));
    }
    result.append(el('button', {
      className: 'wide', textContent: '⧉ Sao chép bài đăng (tiêu đề đầu + mô tả + hashtag)',
      onclick: () => copy([post.titles[0], post.description, post.hashtags].filter((s) => s?.trim()).join('\n\n')),
    }));
  };

  channel.onchange = render;
  limit.onchange = () => {
    localStorage.setItem('cartLimit', limit.value);
    limit.value = cartLimit();
    if (project.post?.cart) { project.post.cart = project.post.cart.map((n) => clip(n, cartLimit())); changed(); }
    render();
  };
  make.onclick = () => busy(make, 'AI đang viết…', async () => {
    const script = content(project);
    if (!script && !project.topic?.trim()) throw new Error('Cần có kịch bản, phụ đề hoặc chủ đề video để AI gợi ý');
    const post = await api('/api/post', { method: 'POST', json: {
      channel: channel.value, cartLimit: cartLimit(), script, topic: project.topic || '', notes: project.notes || '',
      provider: document.querySelector('#provider').value,
    } });
    if (state.project !== project) return;
    project.post = { channel: channel.value, ...post };
    changed();
    // busy trả lại chữ cũ của nút sau khi xong nên vẽ lại ở lượt kế tiếp.
    setTimeout(render);
  });

  box.replaceChildren(el('h3', { textContent: 'Nội dung đăng bài' }), el('label', { textContent: 'Đăng lên kênh' }), channel, limitRow, make, result);
  render();
}
