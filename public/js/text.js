// Vẽ chữ: font, viền, nền, bóng, hiệu ứng xuất hiện và hiệu ứng chạy theo giọng đọc.
// Bản xem trước và video xuất ra dùng chung các hàm này.

// Font Windows có đủ dấu tiếng Việt. Font Việt hóa cài thêm trên máy được nạp ở loadFonts().
export const FONTS = ['Segoe UI', 'Segoe UI Black', 'Arial', 'Calibri', 'Cambria', 'Candara', 'Consolas', 'Constantia', 'Corbel', 'Courier New', 'Palatino Linotype', 'Tahoma', 'Times New Roman', 'Verdana'];
// Dự án cũ lỡ chọn font thiếu dấu thì được vẽ bằng font Việt hóa gần giống nhất.
const REPLACED = { 'Arial Black': 'Segoe UI Black', Bahnschrift: 'Segoe UI', Impact: 'UTM Impact', Georgia: 'SVN-Georgia', 'Comic Sans MS': 'SVN-Comic Sans MS' };
export const fontOf = (name) => {
  const next = REPLACED[name];
  if (!next) return name;
  return FONTS.includes(next) || systemNames.has(next) ? next : 'Segoe UI';
};

export const ENTRANCES = { none: 'Không', fade: 'Hiện dần', pop: 'Nảy bật', zoom: 'Thu vào', slideup: 'Trượt lên', slideleft: 'Bay từ phải', typewriter: 'Đánh máy' };
export const VOICE_FX = { none: 'Không', karaoke: 'Karaoke (tô dần)', color: 'Đổi màu từ đang đọc', highlight: 'Nền ở từ đang đọc', pop: 'Phóng to từ đang đọc', reveal: 'Hiện từng từ', single: 'Mỗi lần một từ' };

export const TEXT_LOOK = {
  font: 'Segoe UI', bold: true, italic: false, upper: false, spacing: 0, lineHeight: 1.28, wrap: 0.9,
  color: '#ffffff', strokeOn: true, stroke: '#000000', strokeWidth: 0.16,
  box: false, boxColor: '#000000', boxOpacity: 0.65, boxRadius: 0.2,
  shadow: false, shadowColor: '#000000', shadowBlur: 10, shadowDist: 6,
  anim: 'none', voiceFx: 'none', accent: '#ffe45c',
};

export const PRESETS = {
  yellow: ['Vàng viền đen', { color: '#ffe45c', accent: '#ffffff' }],
  karaoke: ['Karaoke xanh', { accent: '#22e06b', voiceFx: 'karaoke', shadow: true }],
  highlight: ['Nền hồng chạy theo giọng', { accent: '#ff2d6f', voiceFx: 'highlight' }],
  popword: ['Chữ in, từ nảy to', { upper: true, accent: '#ffe45c', voiceFx: 'pop', strokeWidth: 0.2, shadow: true }],
  single: ['Từng từ một', { upper: true, voiceFx: 'single', color: '#ffffff', strokeWidth: 0.2 }],
  boxed: ['Trắng nền đen', { strokeOn: false, box: true }],
  label: ['Đen nền vàng', { color: '#14151a', strokeOn: false, box: true, boxColor: '#ffe45c', boxOpacity: 1, accent: '#e0245e' }],
  neon: ['Neon phát sáng', { strokeOn: false, shadow: true, shadowColor: '#22d3ff', shadowBlur: 30, shadowDist: 0, accent: '#ff7ad9' }],
  clean: ['Tối giản có bóng', { bold: false, strokeOn: false, shadow: true }],
};
export const applyPreset = (clip, key) => Object.assign(clip, TEXT_LOOK, PRESETS[key]?.[1]);

export const splitWords = (text) => String(text).split(/\s+/).filter(Boolean);

// Ước lượng mốc từng từ: chia theo độ dài, dấu câu được nghỉ thêm.
export function estimateWords(text, from, to) {
  const words = splitWords(text);
  const weights = words.map((w) => w.length + 1 + (/[.,;:!?…]$/.test(w) ? 3 : 0));
  const total = weights.reduce((a, b) => a + b, 0) || 1;
  let t = from;
  return weights.map((w) => {
    const start = t;
    t += ((to - from) * w) / total;
    return [start, t];
  });
}

const wordTimes = (c) => (c.words?.length === splitWords(c.text).length ? c.words : estimateWords(c.text, -(c.wordOffset || 0), c.dur));

const ENTER = 0.35;
// Trạng thái của chữ tại thời điểm t; hai khung hình cùng trạng thái thì vẽ giống hệt nhau.
export function textState(c, t) {
  const local = Math.max(0, t - c.start);
  const q = c.anim === 'none' || c.anim === 'typewriter' ? 1 : Math.min(1, local / ENTER);
  const total = c.anim === 'typewriter' ? [...splitWords(c.text).join('')].length : 0;
  const chars = total ? Math.min(total, 1 + Math.floor(local * Math.max(20, total / Math.max(0.2, c.dur * 0.7)))) : null;
  let active = -1;
  if (c.voiceFx !== 'none') {
    const at = local + (c.wordOffset || 0) + 1e-3;
    active = 0;
    wordTimes(c).forEach(([start], i) => { if (start <= at) active = i; });
  }
  return { q: Math.round(q * 1000) / 1000, chars, active };
}

export function layoutText(g, c, W, H) {
  const font = fontOf(c.font);
  ensureFont(font);
  const unit = (Math.min(W, H) / 1080) * c.scale;
  const px = c.size * unit;
  g.font = `${c.italic ? 'italic ' : ''}${c.bold ? 800 : 400} ${px}px "${font}", "Segoe UI", sans-serif`;
  g.letterSpacing = `${(c.spacing || 0) * px}px`;
  const space = g.measureText(' ').width;
  // Thu nhỏ thì giữ nguyên cách ngắt dòng; phóng to thì tự xuống dòng để không tràn màn hình.
  const max = W * Math.min(c.wrap * c.scale, Math.max(c.wrap, 0.94));
  const lines = [];
  let index = 0;
  for (const paragraph of String(c.text).split('\n')) {
    let line = { words: [], width: 0 };
    for (const raw of splitWords(paragraph)) {
      const text = c.upper ? raw.toLocaleUpperCase('vi') : raw;
      const width = g.measureText(text).width;
      if (line.words.length && line.width + space + width > max) {
        lines.push(line);
        line = { words: [], width: 0 };
      }
      const x = line.words.length ? line.width + space : 0;
      line.words.push({ text, width, x, index: index++ });
      line.width = x + width;
    }
    lines.push(line);
  }
  const lh = px * c.lineHeight;
  const cx = W / 2 + c.x * W;
  const cy = c.py * H;
  const width = Math.max(...lines.map((l) => l.width)) + px * 0.7;
  return { px, unit, lines, lh, cx, cy, width, height: lines.length * lh };
}

const alpha = (hex, a) => `${hex}${Math.round(Math.min(1, Math.max(0, a)) * 255).toString(16).padStart(2, '0')}`;

function roundBox(g, x, y, w, h, radius, color) {
  g.fillStyle = color;
  g.beginPath();
  g.roundRect(x, y, w, h, radius);
  g.fill();
}

export function drawText(g, c, W, H, t) {
  const s = t === undefined ? { q: 1, chars: null, active: -1 } : textState(c, t);
  g.save();
  const L = layoutText(g, c, W, H);
  const { px, unit, cx, cy } = L;
  let lines = L.lines;
  const fx = s.active >= 0 ? c.voiceFx : 'none';
  if (fx === 'single') {
    const word = lines.flatMap((l) => l.words).find((w) => w.index === s.active);
    lines = word ? [{ words: [{ ...word, x: 0 }], width: word.width }] : [];
  }

  const ease = 1 - (1 - s.q) ** 3;
  let zoom = 1;
  let dx = 0;
  let dy = 0;
  if (c.anim === 'pop') zoom = 0.5 + 0.5 * (1 + 2.7 * (s.q - 1) ** 3 + 1.7 * (s.q - 1) ** 2);
  if (c.anim === 'zoom') zoom = 1.6 - 0.6 * ease;
  if (c.anim === 'slideup') dy = (1 - ease) * H * 0.07;
  if (c.anim === 'slideleft') dx = (1 - ease) * W * 0.35;
  const fading = c.anim === 'pop' ? Math.min(1, s.q * 2.5) : s.q;
  g.translate(cx + dx, cy + dy);
  g.scale(zoom, zoom);
  g.translate(-cx, -cy);
  g.globalAlpha = c.opacity * fading;
  g.textAlign = 'left';
  g.textBaseline = 'middle';
  g.lineJoin = 'round';

  // Bóng đổ tính theo điểm ảnh thật của canvas nên phải nhân thêm tỉ lệ.
  const shadow = (on) => {
    const k = g.getTransform().a;
    g.shadowColor = on ? c.shadowColor : 'transparent';
    g.shadowBlur = on ? c.shadowBlur * unit * k : 0;
    g.shadowOffsetX = g.shadowOffsetY = on ? c.shadowDist * unit * k : 0;
  };

  let budget = s.chars ?? Infinity;
  const top = cy - ((lines.length - 1) * L.lh) / 2;
  lines.forEach((line, i) => {
    const y = top + i * L.lh;
    const left = cx - line.width / 2;
    const words = [];
    for (const w of line.words) {
      if (fx === 'reveal' && w.index > s.active) continue;
      const chars = [...w.text];
      if (budget <= 0) break;
      words.push(budget < chars.length ? { ...w, text: chars.slice(0, budget).join('') } : w);
      budget -= chars.length;
    }
    if (!words.length) return;
    if (c.box) {
      shadow(c.shadow);
      roundBox(g, left - px * 0.35, y - L.lh / 2, line.width + px * 0.7, L.lh, px * c.boxRadius, alpha(c.boxColor, c.boxOpacity));
    }
    for (const w of words) {
      const current = w.index === s.active;
      g.save();
      if (fx === 'pop' && current) {
        const mx = left + w.x + w.width / 2;
        g.translate(mx, y);
        g.scale(1.2, 1.2);
        g.translate(-mx, -y);
      }
      let color = c.color;
      if (fx === 'karaoke' && w.index <= s.active) color = c.accent;
      if ((fx === 'color' || fx === 'pop' || fx === 'single') && current) color = c.accent;
      if (fx === 'highlight' && current) {
        shadow(false);
        roundBox(g, left + w.x - px * 0.14, y - px * 0.62, w.width + px * 0.28, px * 1.24, px * 0.2, c.accent);
      }
      const x = left + w.x;
      if (c.strokeOn) {
        shadow(c.shadow && !c.box);
        g.lineWidth = px * c.strokeWidth;
        g.strokeStyle = c.stroke;
        g.strokeText(w.text, x, y);
        shadow(false);
      } else {
        shadow(c.shadow && !c.box);
      }
      g.fillStyle = color;
      g.fillText(w.text, x, y);
      // Chữ phát sáng: vẽ thêm một lượt cho quầng đậm hơn.
      if (!c.strokeOn && c.shadow && c.shadowDist === 0) g.fillText(w.text, x, y);
      g.restore();
    }
  });
  g.restore();
}

/* ---------- Font Việt hóa trên máy và font người dùng tải lên ---------- */
export const customFonts = [];
const systemNames = new Set();
const requested = new Map();

// Nạp đủ các nét của một font; chỉ file nào đang dùng mới được tải.
export function ensureFont(name) {
  if (!requested.has(name)) {
    const styles = ['400', '800', 'italic 400', 'italic 800'];
    requested.set(name, Promise.allSettled(styles.map((s) => document.fonts.load(`${s} 40px "${name}"`))));
  }
  return requested.get(name);
}

export async function loadFonts() {
  if (!systemNames.size) {
    for (const { name, faces } of await (await fetch('/api/fonts/system')).json()) {
      for (const { id, weight, italic } of faces) {
        // Vài font cũ trình duyệt không nhận file thì dùng bản đã cài trong Windows.
        document.fonts.add(new FontFace(name, `url("/sysfonts/${id}"), local("${name}")`, { weight: String(weight), style: italic ? 'italic' : 'normal' }));
      }
      systemNames.add(name);
      requested.delete(name); // lỡ vẽ trước khi có danh sách thì nạp lại
    }
  }
  for (const { name, file } of await (await fetch('/api/fonts')).json()) {
    if (customFonts.includes(name)) continue;
    try {
      const face = new FontFace(name, `url("/fonts/${encodeURIComponent(file)}")`);
      await face.load();
      document.fonts.add(face);
      customFonts.push(name);
      requested.delete(name);
    } catch { /* bỏ qua file font hỏng */ }
  }
}

// Các mục cho ô chọn font, chia nhóm để dễ tìm.
export function fontOptions() {
  const system = [...systemNames];
  const starting = (prefix) => system.filter((n) => n.toUpperCase().startsWith(prefix));
  const groups = [
    ['Font của bạn', customFonts],
    ['Font Windows có dấu', FONTS],
    ['Việt hóa SVN', starting('SVN')],
    ['Việt hóa UTM', starting('UTM')],
    ['Việt hóa UVN', starting('UVN')],
    ['Font khác đủ dấu', system.filter((n) => !/^(SVN|UTM|UVN)/i.test(n))],
  ];
  return groups.filter(([, names]) => names.length).map(([label, names]) => {
    const node = Object.assign(document.createElement('optgroup'), { label: `${label} (${names.length})` });
    node.append(...names.map((n) => new Option(n, n)));
    return node;
  });
}
