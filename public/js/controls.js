// Các ô điều khiển dùng trong bảng thuộc tính.
import { commit, changed } from './core.js';

export const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

export function field(label, control, output) {
  const title = el('span', {}, label);
  if (output) title.append(output);
  return el('div', { className: 'field' }, title, control);
}

export function slider(c, key, label, min, max, step, format, after) {
  const out = el('b', { textContent: format(c[key]) });
  const input = el('input', { type: 'range', min, max, step });
  input.value = c[key];
  input.oninput = () => {
    c[key] = Number(input.value);
    after?.();
    out.textContent = format(c[key]);
    changed();
  };
  input.onchange = commit;
  return field(label, input, out);
}

export function choice(c, key, label, options) {
  const input = el('select', {}, ...options.map(([value, text]) => new Option(text, value)));
  input.value = c[key];
  input.onchange = () => { c[key] = input.value; commit(); };
  return field(label, input);
}

export function check(c, key, label, after) {
  const input = el('input', { type: 'checkbox', checked: !!c[key] });
  input.onchange = () => { c[key] = input.checked; commit(); after?.(); };
  return el('label', { className: 'check' }, input, label);
}

export function color(c, key, label) {
  const input = el('input', { type: 'color', value: c[key] });
  input.oninput = () => { c[key] = input.value; changed(); };
  input.onchange = commit;
  return field(label, input);
}

// Nhóm thu gọn được; nhớ trạng thái mở khi bảng vẽ lại.
const opened = new Map();
export function group(title, open, ...children) {
  const node = el('details', { open: opened.get(title) ?? open }, el('summary', { textContent: title }), ...children);
  node.ontoggle = () => opened.set(title, node.open);
  return node;
}

export const percent = (v) => `${Math.round(v * 100)}%`;
export const seconds = (v) => `${v.toFixed(1)}s`;
