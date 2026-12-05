// Chỉnh màu và làm đẹp da cho khung xem trước bằng card đồ họa (WebGL2).
import { gradeLut, maskLut, changesColor, cleanGrade, LUT_SIZE, SMOOTH_SIGMA, SMOOTH_RANGE, BLEMISH_SIGMA } from './grade.js';

const VERTEX = `#version 300 es
out vec2 uv;
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  uv = vec2(p.x, 1.0 - p.y);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
precision highp sampler3D;
in vec2 uv;
out vec4 color;
uniform sampler2D picture;
uniform sampler3D grade, blemishMask, smoothMask;
uniform vec2 texel;      // một điểm ảnh theo tọa độ uv
uniform float width, blemish, smoothing, graded;

vec3 look(sampler3D lut, vec3 c) { return texture(lut, c * ${(LUT_SIZE - 1) / LUT_SIZE} + ${0.5 / LUT_SIZE}).rgb; }
vec2 spiral(int i, int n) {
  float r = sqrt((float(i) + 0.5) / float(n));
  float a = float(i) * 2.399963;
  return r * vec2(cos(a), sin(a));
}

void main() {
  vec4 source = texture(picture, uv);
  vec3 c = source.rgb;
  float spot = blemish > 0.0 ? look(blemishMask, c).r : 0.0;
  float soft = smoothing > 0.0 ? look(smoothMask, c).r : 0.0;
  if (spot > 0.0 || soft > 0.0) {
    // Nền trung bình quanh điểm ảnh: dùng để lấp chỗ tối hơn xung quanh (mụn, thâm).
    vec3 base = vec3(0.0);
    float total = 0.0;
    for (int i = 0; i < 32; i++) {
      vec2 o = spiral(i, 32) * width * ${BLEMISH_SIGMA} * 2.0;
      float w = exp(-dot(o, o) / (2.0 * pow(width * ${BLEMISH_SIGMA}, 2.0)));
      base += texture(picture, uv + o * texel).rgb * w;
      total += w;
    }
    base /= total;
    vec3 center = mix(c, max(c, base), spot);
    vec3 sum = center;
    float count = 1.0;
    if (soft > 0.0) {
      for (int i = 0; i < 32; i++) {
        vec2 o = spiral(i, 32) * width * ${SMOOTH_SIGMA} * 2.0;
        vec3 n = texture(picture, uv + o * texel).rgb;
        n = mix(n, max(n, base), spot);
        vec3 d = n - center;
        float w = exp(-dot(o, o) / (2.0 * pow(width * ${SMOOTH_SIGMA}, 2.0)) - dot(d, d) / (6.0 * ${SMOOTH_RANGE * SMOOTH_RANGE}));
        sum += n * w;
        count += w;
      }
    }
    c = mix(center, sum / count, soft);
  }
  if (graded > 0.5) c = look(grade, c);
  color = vec4(c, source.a);
}`;

let gl = null;
let uniforms = null;
let textures = null;
let broken = false;

function setup() {
  const canvas = document.createElement('canvas');
  gl = canvas.getContext('webgl2', { premultipliedAlpha: false, preserveDrawingBuffer: true });
  if (!gl) throw new Error('Máy không hỗ trợ WebGL2');
  const program = gl.createProgram();
  for (const [type, code] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, code);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  gl.useProgram(program);
  uniforms = Object.fromEntries(['picture', 'grade', 'blemishMask', 'smoothMask', 'texel', 'width', 'blemish', 'smoothing', 'graded'].map((n) => [n, gl.getUniformLocation(program, n)]));
  const make = (target, unit) => {
    const t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(target, t);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(target, k, v);
    if (target === gl.TEXTURE_3D) gl.texParameteri(target, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE);
    return t;
  };
  textures = { picture: make(gl.TEXTURE_2D, 0), grade: make(gl.TEXTURE_3D, 1), blemishMask: make(gl.TEXTURE_3D, 2), smoothMask: make(gl.TEXTURE_3D, 3) };
  ['picture', 'grade', 'blemishMask', 'smoothMask'].forEach((n, i) => gl.uniform1i(uniforms[n], i));
}

const loaded = {}; // bảng tra đang nằm trên card đồ họa
function upload(name, unit, key, build) {
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_3D, textures[name]);
  if (loaded[name] === key) return;
  loaded[name] = key;
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGB8, LUT_SIZE, LUT_SIZE, LUT_SIZE, 0, gl.RGB, gl.UNSIGNED_BYTE, Uint8Array.from(build(), (v) => Math.round(v * 255)));
}

// Trả về canvas chứa khung hình đã chỉnh, hoặc chính nguồn nếu máy không chạy được.
export function beautify(source, grade, width, height) {
  if (broken) return source;
  try {
    if (!gl) setup();
    const p = cleanGrade(grade);
    const k = Math.min(1, 960 / Math.max(width, height));
    const w = Math.max(2, Math.round(width * k));
    const h = Math.max(2, Math.round(height * k));
    if (gl.canvas.width !== w || gl.canvas.height !== h) Object.assign(gl.canvas, { width: w, height: h });
    gl.viewport(0, 0, w, h);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, textures.picture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    const graded = changesColor(p);
    upload('grade', 1, JSON.stringify(p), () => gradeLut(p));
    upload('blemishMask', 2, p.blemish, () => maskLut(p.blemish));
    upload('smoothMask', 3, p.smooth, () => maskLut(p.smooth));
    gl.uniform2f(uniforms.texel, 1 / w, 1 / h);
    gl.uniform1f(uniforms.width, w);
    gl.uniform1f(uniforms.blemish, p.blemish);
    gl.uniform1f(uniforms.smoothing, p.smooth);
    gl.uniform1f(uniforms.graded, graded ? 1 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return gl.canvas;
  } catch (e) {
    console.error(e);
    broken = true;
    return source;
  }
}
