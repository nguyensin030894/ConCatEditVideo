// Công thức chỉnh màu và nhận vùng da. Bản xem trước và video xuất ra cùng dùng file này nên màu giống nhau.
// File không đụng tới giao diện để máy chủ cũng nạp được.

export const GRADE_DEFAULT = { temperature: 0, tint: 0, shadows: 0, highlights: 0, vibrance: 0, skinLight: 0, skinTone: 0, smooth: 0, blemish: 0 };
const SIGNED = ['temperature', 'tint', 'shadows', 'highlights', 'vibrance', 'skinLight', 'skinTone'];
const COLOR_KEYS = SIGNED;

export const LUT_SIZE = 33;
// Bán kính làm đẹp tính theo bề rộng hình để xem trước và bản xuất cho cùng mức độ.
export const SMOOTH_SIGMA = 0.007;
export const SMOOTH_RANGE = 0.1;
export const BLEMISH_SIGMA = 0.012;

export function cleanGrade(grade) {
  const out = {};
  for (const key of Object.keys(GRADE_DEFAULT)) {
    const v = Number(grade?.[key]) || 0;
    out[key] = Math.min(1, Math.max(SIGNED.includes(key) ? -1 : 0, v));
  }
  return out;
}
export const changesColor = (g) => COLOR_KEYS.some((k) => g?.[k]);
export const isGraded = (g) => !!g && Object.keys(GRADE_DEFAULT).some((k) => g[k]);

const clamp = (v) => Math.min(1, Math.max(0, v));
const ramp = (v, a, b) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };

// Mức "giống màu da" từ 0 đến 1, xét theo sắc độ (Cb, Cr) nên da sáng hay tối đều nhận được.
export function skinWeight(r, g, b) {
  const y = (0.299 * r + 0.587 * g + 0.114 * b) * 255;
  const cb = 128 + (-0.168736 * r - 0.331264 * g + 0.5 * b) * 255;
  const cr = 128 + (0.5 * r - 0.418688 * g - 0.081312 * b) * 255;
  return ramp(cb, 70, 82) * (1 - ramp(cb, 124, 136)) * ramp(cr, 130, 140) * (1 - ramp(cr, 172, 186)) * ramp(y, 35, 70);
}

export function applyGrade(r, g, b, p) {
  const skin = skinWeight(r, g, b);
  let c = [r * (1 + 0.18 * p.temperature + 0.04 * p.tint), g * (1 - 0.12 * p.tint), b * (1 - 0.18 * p.temperature + 0.04 * p.tint)].map(clamp);
  const luma = () => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
  let y = luma();
  const lift = 0.3 * p.shadows * (1 - y) ** 2 * Math.min(1, y * 4 + 0.25) + 0.25 * p.highlights * y ** 2;
  c = c.map((v) => clamp(v + lift));
  y = luma();
  const boost = 1 + p.vibrance * (1 - (Math.max(...c) - Math.min(...c))) * 0.8;
  c = c.map((v) => clamp(y + (v - y) * boost));
  if (skin && (p.skinLight || p.skinTone)) {
    // Sáng da: nâng vùng trung tính, đồng thời bớt vàng một chút.
    c = c.map((v) => clamp(v + skin * p.skinLight * 0.7 * v * (1 - v)));
    y = luma();
    const pale = skin * Math.max(0, p.skinLight) * 0.18;
    c = c.map((v) => v + (y - v) * pale);
    // Tông da: dương là hồng hào, âm là ngả vàng.
    c = [c[0] + 0.05 * p.skinTone * skin, c[1] - 0.035 * p.skinTone * skin, c[2] + 0.04 * p.skinTone * skin].map(clamp);
  }
  return c;
}

// Bảng tra 3D, thứ tự đỏ chạy nhanh nhất (đúng chuẩn file .cube).
export function buildLut(map) {
  const n = LUT_SIZE;
  const data = new Float32Array(n * n * n * 3);
  let i = 0;
  for (let b = 0; b < n; b++) {
    for (let g = 0; g < n; g++) {
      for (let r = 0; r < n; r++) {
        data.set(map(r / (n - 1), g / (n - 1), b / (n - 1)), i);
        i += 3;
      }
    }
  }
  return data;
}
export const gradeLut = (p) => buildLut((r, g, b) => applyGrade(r, g, b, p));
// Mặt nạ da nhân với độ mạnh của hiệu ứng.
export const maskLut = (strength) => buildLut((r, g, b) => { const v = skinWeight(r, g, b) * strength; return [v, v, v]; });

export function cubeText(data) {
  const lines = [`LUT_3D_SIZE ${LUT_SIZE}`];
  for (let i = 0; i < data.length; i += 3) lines.push(`${data[i].toFixed(5)} ${data[i + 1].toFixed(5)} ${data[i + 2].toFixed(5)}`);
  return lines.join('\n');
}
