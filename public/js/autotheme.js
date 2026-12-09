// Hộp thoại cài đặt chủ đề kênh: cách viết kịch bản, giọng đọc, phong cách ảnh và nhân vật (giữ ảnh các video đồng nhất).
import { $, api, busy, toast } from './core.js';
import { loadVoices } from './panels.js';

const dialog = $('#dialog');

export const h = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.flat().filter(Boolean));
  return node;
};
const label = (text) => h('label', { textContent: text });
const hint = (text) => h('p', { className: 'muted', textContent: text });

const TRANSITIONS = [['', 'Không (cắt thẳng)'], ['random', 'Ngẫu nhiên (mỗi cảnh một kiểu)'], ['fade', 'Mờ chồng'], ['fadeblack', 'Mờ qua đen'], ['fadewhite', 'Lóe trắng'], ['slideleft', 'Trượt sang trái'], ['slideright', 'Trượt sang phải'], ['wipeleft', 'Quét sang trái'], ['wiperight', 'Quét sang phải'], ['circleopen', 'Mở vòng tròn']];
export const transitionOptions = () => TRANSITIONS.map(([v, t]) => new Option(t, v));

// Danh sách giọng giống ô chọn giọng ở tab Giọng nói (tải khi cần).
export async function voiceOptions() {
  if (!$('#voiceSelect').options.length) await loadVoices();
  return [...$('#voiceSelect').children].map((o) => o.cloneNode(true));
}

// Ô tải ảnh mẫu: hiện ảnh nhỏ kèm nút bỏ, tải lên máy chủ ngay khi chọn.
export function refPicker(themeId, list, max, base = 'themes') {
  const box = h('div', { className: 'auRefs' });
  const file = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', hidden: true, multiple: true });
  const add = h('button', { type: 'button', textContent: '＋ Ảnh mẫu', title: 'Ảnh mẫu được gửi kèm cho ChatGPT ở đầu mỗi cuộc trò chuyện để giữ đúng nét vẽ' });
  const draw = () => {
    box.replaceChildren(...list.map((f) => h('div', { className: 'ref' },
      h('img', { src: `/api/${base}/${themeId}/ref/${f}`, alt: '' }),
      h('button', { type: 'button', textContent: '✕', onclick: () => { list.splice(list.indexOf(f), 1); draw(); } }))), add, file);
    add.disabled = list.length >= max;
  };
  add.onclick = () => file.click();
  file.onchange = async () => {
    for (const f of [...file.files]) {
      if (list.length >= max) break;
      try { list.push((await api(`/api/${base}/${themeId}/ref?name=${encodeURIComponent(f.name)}`, { method: 'POST', body: f })).file); }
      catch (e) { toast(e.message, true); }
    }
    file.value = '';
    draw();
  };
  draw();
  return box;
}

// Mở hộp thoại sửa chủ đề. Trả về lời hứa: chủ đề đã lưu, null nếu đóng không lưu, 'deleted' nếu xóa.
export async function editTheme(source) {
  const t = structuredClone(source);
  const skills = await api('/api/skills').catch(() => []);
  const music = await api('/api/music').catch(() => []);
  const voices = await voiceOptions().catch(() => []);
  const styleList = await api('/api/styles').catch(() => []);
  return new Promise((resolve) => {
    const bind = (key, node, read = (n) => n.value) => { node.addEventListener('input', () => { t[key] = read(node); }); node.addEventListener('change', () => { t[key] = read(node); }); return node; };
    const text = (key, rows) => bind(key, rows ? h('textarea', { rows, value: t[key] }) : h('input', { value: t[key] }));
    const pick = (key, options, value = t[key]) => { const s = bind(key, h('select', {}, ...options)); s.value = value; return s; };

    const characters = h('div');
    const drawCharacters = () => characters.replaceChildren(...t.characters.map((c, i) => h('div', { className: 'auChar' },
      h('div', { className: 'row' },
        h('input', { value: c.name, placeholder: 'Tên nhân vật (VD: Đức Phật)', oninput() { c.name = this.value; } }),
        h('button', { type: 'button', className: 'ghost', textContent: '🗑', title: 'Xóa nhân vật này', onclick: () => { t.characters.splice(i, 1); drawCharacters(); } })),
      h('textarea', { rows: 3, value: c.look, placeholder: 'Ngoại hình cố định: tóc, mặt, quần áo, dáng người, màu da… (viết tiếng Anh cho ChatGPT hiểu rõ nhất)', oninput() { c.look = this.value; } }),
      refPicker(t.id, c.refs, 2))));
    drawCharacters();

    const speed = h('input', { type: 'range', min: 0.7, max: 2, step: 0.05, value: t.voiceSpeed });
    const speedValue = h('b', { textContent: `${t.voiceSpeed}x` });
    speed.oninput = () => { t.voiceSpeed = Number(speed.value); speedValue.textContent = `${t.voiceSpeed}x`; };

    const voice = bind('voiceId', h('select', {}, new Option('Giọng đang chọn ở tab Giọng nói', ''), ...voices));
    voice.value = t.voiceId;
    const motion = h('input', { type: 'checkbox', checked: t.motion, onchange() { t.motion = this.checked; } });
    const subs = h('input', { type: 'checkbox', checked: t.subtitles, onchange() { t.subtitles = this.checked; } });

    const done = (value) => { dialog.classList.remove('wide'); dialog.onclose = null; resolve(value); };
    const save = h('button', { className: 'primary', textContent: 'Lưu' });
    save.onclick = () => busy(save, 'Đang lưu…', async () => {
      const saved = await api('/api/themes', { method: 'POST', json: { ...t, areas: undefined } });
      dialog.close();
      done(saved);
    });
    const remove = h('button', { className: 'danger', textContent: 'Xóa chủ đề' });
    remove.onclick = () => busy(remove, '…', async () => {
      if (!confirm(`Xóa chủ đề "${source.name}"? Các video đã làm vẫn còn nhưng không dùng lại được cài đặt này.`)) return;
      await api(`/api/themes/${t.id}`, { method: 'DELETE' });
      dialog.close();
      done('deleted');
    });
    const close = h('button', { textContent: 'Đóng', onclick: () => dialog.close() });

    dialog.replaceChildren(
      h('h2', { textContent: 'Cài đặt chủ đề' }),
      label('Tên chủ đề / kênh'), text('name'),
      h('div', { className: 'row' },
        h('div', { className: 'grow' }, label('Khung hình'), pick('ratio', [new Option('Ngang 16:9 (YouTube)', '16:9'), new Option('Dọc 9:16 (TikTok, Shorts)', '9:16'), new Option('Vuông 1:1', '1:1')])),
        h('div', { className: 'grow' }, label('Độ dài video mặc định (giây)'), bind('seconds', h('input', { type: 'number', min: 10, max: 900, value: t.seconds }), (n) => Number(n.value))),
        h('div', { className: 'grow' }, label('Một ảnh hiện tối đa (giây)'), bind('perScene', h('input', { type: 'number', min: 2, max: 30, value: t.perScene }), (n) => Number(n.value)))),
      h('div', { className: 'box' },
        h('b', { textContent: 'Viết kịch bản' }),
        label('Định hướng nội dung, giọng văn, cấu trúc, điều cần tránh'), text('brief', 9),
        label('Skill dùng thêm (tùy chọn)'), pick('skillId', [new Option('Không dùng skill', ''), ...skills.map((s) => new Option(s.name, s.id))])),
      h('div', { className: 'box' },
        h('b', { textContent: 'Giọng đọc' }),
        label('Giọng'), voice,
        h('label', {}, 'Tốc độ ', speedValue), speed),
      h('div', { className: 'box' },
        h('b', { textContent: 'Phong cách ảnh (giữ nguyên cho mọi ảnh của kênh)' }),
        hint('Phong cách mặc định cho video mới của chủ đề này; mỗi video vẫn đổi được ở bước Thiết lập. Thêm hoặc sửa phong cách ngay trong trang Video AI.'),
        label('Phong cách mặc định'), pick('styleId', [new Option('Không dùng phong cách có sẵn', ''), ...styleList.map((x) => new Option(x.name, x.id))]),
        label('Ghi chú thêm về phong cách (tùy chọn, viết tiếng Anh)'), text('style', 3),
        label('Ảnh mẫu thêm (tùy chọn, tối đa 3)'), refPicker(t.id, t.styleRefs, 3),
        label('Không được xuất hiện trong ảnh'), text('avoid')),
      h('div', { className: 'box' },
        h('b', { textContent: 'Nhân vật cố định' }),
        hint('Mô tả ngoại hình thật kỹ để nhân vật giống nhau ở mọi cảnh. Có ảnh mẫu thì càng đồng nhất. Kịch bản sẽ tự chọn nhân vật nào xuất hiện ở cảnh nào.'),
        characters,
        h('button', { type: 'button', className: 'wide', textContent: '＋ Thêm nhân vật', onclick: () => { if (t.characters.length < 8) { t.characters.push({ name: '', look: '', refs: [] }); drawCharacters(); } } })),
      h('div', { className: 'box' },
        h('b', { textContent: 'Dựng video' }),
        h('div', { className: 'auOpts' },
          h('label', { className: 'check' }, motion, 'Ảnh chuyển động chậm'),
          h('label', { className: 'check' }, subs, 'Phụ đề chạy theo giọng'),
          h('label', {}, 'Chuyển cảnh ', pick('transition', transitionOptions())),
          h('label', {}, 'Nhạc nền ', pick('musicId', [new Option('Không', ''), ...music.map((m) => new Option(m.name, m.id))])))),
      h('div', { className: 'end' }, remove, h('span', { className: 'grow' }), close, save));
    dialog.classList.add('wide');
    dialog.onclose = () => done(null);
    dialog.showModal();
  });
}

// Hộp thoại sửa phong cách video (nét vẽ, ánh sáng, màu sắc... và ảnh mẫu). Trả về phong cách đã lưu, null nếu đóng, 'deleted' nếu xóa.
const STYLE_FIELDS = [
  ['art', 'Phong cách / chất ảnh (Art style)', 3],
  ['lighting', 'Ánh sáng (Lighting)', 2],
  ['palette', 'Bảng màu (Color palette)', 2],
  ['environment', 'Bối cảnh thường gặp (Environment)', 2],
  ['mood', 'Không khí (Mood)', 2],
  ['camera', 'Máy quay, bố cục (Camera)', 2],
  ['avoid', 'Không được xuất hiện (Avoid)', 2],
  ['pace', 'Nhịp dựng (học từ video mẫu)', 2],
  ['captions', 'Kiểu chữ và phụ đề (học từ video mẫu)', 2],
];
export function editStyle(source) {
  const t = structuredClone(source);
  return new Promise((resolve) => {
    const done = (value) => { dialog.classList.remove('wide'); dialog.onclose = null; resolve(value); };
    const field = ([key, title, rows]) => [label(title), h('textarea', { rows, value: t[key] || '', oninput() { t[key] = this.value; } })];
    const save = h('button', { className: 'primary', textContent: 'Lưu' });
    save.onclick = () => busy(save, 'Đang lưu…', async () => {
      const saved = await api('/api/styles', { method: 'POST', json: t });
      dialog.close();
      done(saved);
    });
    const remove = h('button', { className: 'danger', textContent: 'Xóa phong cách', hidden: !t.id });
    remove.onclick = () => busy(remove, '…', async () => {
      if (!confirm(`Xóa phong cách "${source.name}"? Video đã có ảnh vẫn giữ nguyên.`)) return;
      await api(`/api/styles/${t.id}`, { method: 'DELETE' });
      dialog.close();
      done('deleted');
    });
    dialog.replaceChildren(
      h('h2', { textContent: 'Phong cách video' }),
      hint('Mô tả phong cách một lần. Mọi ảnh của video chọn phong cách này sẽ được ChatGPT vẽ theo đúng các mục dưới đây, kèm ảnh mẫu. Viết tiếng Anh thì ChatGPT hiểu rõ nhất.'),
      label('Tên phong cách'), h('input', { value: t.name, oninput() { t.name = this.value; } }),
      ...STYLE_FIELDS.flatMap(field),
      label('Ảnh mẫu phong cách (tối đa 3): ChatGPT được xem ảnh này để vẽ giống'), refPicker(t.id, t.refs, 3, 'styles'),
      h('div', { className: 'end' }, remove, h('span', { className: 'grow' }), h('button', { textContent: 'Đóng', onclick: () => dialog.close() }), save));
    dialog.classList.add('wide');
    dialog.onclose = () => done(null);
    dialog.showModal();
  });
}
