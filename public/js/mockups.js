// Hình mô phỏng giao diện từng kênh (vẽ bằng SVG trên khung 1080x1920 hoặc 1920x1080) và biểu tượng chọn kênh.
const text = (x, y, size, value, { anchor = 'start', weight = 600, opacity = 1 } = {}) =>
  `<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" text-anchor="${anchor}" dominant-baseline="central" opacity="${opacity}">${value}</text>`;
// Các biểu tượng vẽ quanh tâm (0,0) trong ô 24x24.
const icon = (x, y, size, body) => `<g transform="translate(${x} ${y}) scale(${size / 24}) translate(-12 -12)">${body}</g>`;
const line = (d, width = 2) => `<path d="${d}" fill="none" stroke="#fff" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;
const fill = (d) => `<path d="${d}"/>`;

const HEART = 'M12 21.4C5.6 16 2 12.6 2 8.4 2 5.3 4.4 3 7.4 3c1.8 0 3.6.9 4.6 2.4C13 3.9 14.8 3 16.6 3 19.6 3 22 5.3 22 8.4c0 4.2-3.6 7.6-10 13z';
const BUBBLE = 'M12 2.5C6.2 2.5 1.5 6.4 1.5 11.3c0 4.3 3.6 7.9 8.4 8.6V23c5.5-2.7 12.6-6.5 12.6-11.7 0-4.9-4.7-8.8-10.5-8.8z';
const DOTS = '<g fill="#555"><circle cx="7.5" cy="11.3" r="1.5"/><circle cx="12" cy="11.3" r="1.5"/><circle cx="16.5" cy="11.3" r="1.5"/></g>';
const BOOKMARK = 'M5 2.5h14a1 1 0 0 1 1 1V22l-8-5.2L4 22V3.5a1 1 0 0 1 1-1z';
const SHARE = 'M13.5 3 23 11.5 13.500 20v-5.2C7.500 14.800 4 16.800 1.500 21c0-7 4-12.200 12-13V3z';
const NOTE = 'M13 2h3.200c.3 2.8 2 4.5 4.800 4.8v3.300a8.600 8.600 0 0 1-4.7-1.500v7a6.200 6.200 0 1 1-6.2-6.2c.3 0 .7 0 1 .1v3.400a2.900 2.900 0 1 0 1.9 2.700z';
const THUMB = 'M2 10h4v11H2zm6 11V10l5-8c1.6 0 2.800 1.300 2.500 3L15 9h5.500c1.300 0 2.200 1.200 1.900 2.400l-2.1 8c-.3 1-1.100 1.600-2.100 1.600z';
const SEARCH = line('M10.500 3.500a7 7 0 1 0 0 14 7 7 0 1 0 0-14zM15.800 15.800 21 21', 2.4);
const PLANE = line('M22 3 2 10.500l8 3 3 8zM10 13.500 22 3');
const CAMERA = line('M3 8h4l2-3h6l2 3h4v12H3zM12 10.500a3.500 3.500 0 1 0 0 7 3.500 3.500 0 1 0 0-7z');
const MORE = '<circle cx="4" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="20" cy="12" r="2"/>';
const AVATAR = '<circle cx="12" cy="9" r="4"/><path d="M4.500 20c.7-4.3 3.7-6 7.500-6s6.800 1.700 7.500 6z"/>';

const circle = (x, y, r, opacity = 0.85) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff" opacity="${opacity}"/>`;
const avatar = (x, y, r) => `${circle(x, y, r)}<g style="fill:#9a9a9a">${icon(x, y, r * 1.5, AVATAR)}</g>`;
const action = (x, y, body, label, size = 84) => icon(x, y, size, body) + (label ? text(x, y + 70, 36, label, { anchor: 'middle' }) : '');

const statusBar = [
  text(127, 62, 50, '9:41', { anchor: 'middle', weight: 700 }),
  '<path d="M852 74h9v-9h-9zm15 0h9v-15h-9zm15 0h9v-22h-9zm15 0h9v-29h-9z"/>',
  '<g fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round"><path d="M922 55q19-17 38 0"/><path d="M931 65q10-9 20 0"/></g><circle cx="941" cy="73" r="5"/>',
  '<rect x="978" y="47" width="60" height="28" rx="8" fill="none" stroke="#fff" stroke-width="3" opacity=".7"/><rect x="983" y="52" width="50" height="18" rx="4"/><rect x="1041" y="55" width="5" height="12" rx="2"/>',
].join('');

const MOCKS = {
  tiktok: () => [
    statusBar,
    text(303, 210, 44, 'Explore', { anchor: 'middle', opacity: 0.65 }),
    text(530, 210, 44, 'Following', { anchor: 'middle', opacity: 0.65 }),
    text(767, 210, 44, 'For You', { anchor: 'middle', weight: 700 }),
    '<rect x="728" y="252" width="80" height="7" rx="3"/>',
    icon(978, 208, 74, SEARCH),
    avatar(987, 868, 60),
    action(987, 1062, fill(HEART), '2.8M'),
    action(987, 1250, fill(BUBBLE) + DOTS, '2.8M'),
    action(987, 1437, fill(BOOKMARK), '2.8M'),
    action(987, 1627, fill(SHARE), '2.8M'),
    circle(987, 1823, 56, 0.35), icon(987, 1823, 58, fill(NOTE)),
    text(32, 1695, 58, 'Your name', { weight: 700 }),
    text(32, 1785, 40, 'Here are some descriptions about videos', { weight: 400 }),
    text(32, 1860, 40, 'See original'),
  ],
  reels: () => [
    statusBar,
    text(50, 200, 62, 'Reels', { weight: 700 }), icon(990, 200, 76, CAMERA),
    action(995, 980, line(HEART), '2.8M'),
    action(995, 1170, line(BUBBLE), '2.8M'),
    action(995, 1360, PLANE, '2.8M'),
    action(995, 1530, MORE, '', 66),
    '<rect x="955" y="1630" width="80" height="80" rx="16" fill="none" stroke="#fff" stroke-width="7"/>',
    avatar(80, 1640, 42),
    text(145, 1640, 44, 'Your name', { weight: 700 }),
    '<rect x="400" y="1607" width="170" height="66" rx="16" fill="none" stroke="#fff" stroke-width="3"/>', text(485, 1640, 36, 'Follow', { anchor: 'middle' }),
    text(40, 1735, 40, 'Here are some descriptions about videos', { weight: 400 }),
    text(40, 1815, 36, '♫ Original audio', { weight: 400 }),
  ],
  fbreels: () => [
    statusBar,
    text(50, 200, 62, 'Reels', { weight: 700 }), icon(870, 200, 70, CAMERA), icon(990, 200, 70, SEARCH),
    action(995, 960, fill(THUMB), '2.8M', 76),
    action(995, 1150, fill(BUBBLE), '2.8M', 76),
    action(995, 1340, fill(SHARE), '2.8M', 76),
    action(995, 1510, MORE, '', 66),
    avatar(80, 1560, 42),
    text(145, 1560, 44, 'Your name · Follow', { weight: 700 }),
    text(40, 1660, 40, 'Here are some descriptions about videos', { weight: 400 }),
    text(40, 1740, 36, '♫ Original audio', { weight: 400 }),
    '<rect x="40" y="1810" width="1000" height="80" rx="40" fill="none" stroke="#fff" stroke-width="3" opacity=".7"/>', text(85, 1850, 34, 'Add a comment…', { weight: 400 }),
  ],
  shorts: () => [
    statusBar,
    icon(860, 200, 72, SEARCH), `<g transform="rotate(90 990 200)">${icon(990, 200, 64, MORE)}</g>`,
    action(990, 870, fill(THUMB), '2.8M', 76),
    action(990, 1060, `<g transform="rotate(180 12 12)">${fill(THUMB)}</g>`, 'Dislike', 76),
    action(990, 1250, fill(BUBBLE), '2.8M', 76),
    action(990, 1440, fill(SHARE), 'Share', 76),
    action(990, 1630, line('M4 9h12l-3-4M20 15H8l3 4', 2.4), 'Remix', 76),
    avatar(80, 1680, 42),
    text(145, 1680, 42, '@yourname', { weight: 700 }),
    '<rect x="430" y="1645" width="220" height="70" rx="35"/>', '<g style="fill:#111">', text(540, 1680, 34, 'Subscribe', { anchor: 'middle' }), '</g>',
    text(40, 1775, 40, 'Here are some descriptions about videos', { weight: 400 }),
    '<rect x="945" y="1760" width="90" height="90" rx="18" opacity=".6"/>',
  ],
  youtube: () => [
    text(60, 65, 44, 'Video title', { weight: 700 }), `<g transform="rotate(90 1860 65)">${icon(1860, 65, 52, MORE)}</g>`,
    '<rect x="60" y="962" width="1800" height="8" rx="4" opacity=".45"/><rect x="60" y="962" width="640" height="8" rx="4" style="fill:#f03"/><circle cx="700" cy="966" r="15" style="fill:#f03"/>',
    icon(85, 1020, 46, fill('M5 3v18l16-9z')), text(150, 1020, 34, '0:12 / 0:33', { weight: 400 }),
    icon(1835, 1020, 48, line('M3 8V3h5M16 3h5v5M21 16v5h-5M8 21H3v-5', 2.4)),
    icon(1730, 1020, 48, line('M12 8a4 4 0 1 0 0 8 4 4 0 1 0 0-8zM12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2', 2)),
  ],
};

export const mockSvg = (id, [W, H]) =>
  `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" fill="#fff" font-family="'Segoe UI', sans-serif">${MOCKS[id]().join('')}</svg>`;

const badge = (body) => `<svg viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
export const LOGOS = {
  tiktok: badge(`<rect width="24" height="24" rx="6" fill="#000"/><g transform="translate(4.3 4.6) scale(.62)"><path d="${NOTE}" fill="#25f4ee" transform="translate(-1 -.8)"/><path d="${NOTE}" fill="#fe2c55" transform="translate(1 .8)"/><path d="${NOTE}" fill="#fff"/></g>`),
  reels: badge('<defs><linearGradient id="igLogo" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#feda75"/><stop offset=".35" stop-color="#fa7e1e"/><stop offset=".6" stop-color="#d62976"/><stop offset="1" stop-color="#4f5bd5"/></linearGradient></defs><rect width="24" height="24" rx="6" fill="url(#igLogo)"/><g fill="none" stroke="#fff" stroke-width="1.8"><rect x="5" y="5" width="14" height="14" rx="4.5"/><circle cx="12" cy="12" r="3.4"/></g><circle cx="16.2" cy="7.9" r="1.1" fill="#fff"/>'),
  fbreels: badge('<rect width="24" height="24" rx="12" fill="#1877f2"/><path d="M13.2 24v-8.4h2.8l.5-3.5h-3.3V9.8c0-1 .5-1.9 2-1.9h1.5V4.9s-1.4-.2-2.7-.2c-2.7 0-4.4 1.6-4.4 4.6v2.8h-3v3.5h3V24z" fill="#fff"/>'),
  shorts: badge('<path d="M16.8 2.300c2.900-1.500 6 2 4.100 4.700l-2.400 2.200c3.600.2 4 5 .9 6.600L7.2 21.700c-2.900 1.500-6-2-4.1-4.700l2.400-2.200c-3.600-.2-4-5-.9-6.6z" fill="#f03"/><path d="M9.700 8.600v6.8l5.8-3.400z" fill="#fff"/>'),
  youtube: badge('<rect x="0" y="4" width="24" height="16" rx="4.5" fill="#f03"/><path d="M9.700 8.400v7.200l6.200-3.600z" fill="#fff"/>'),
};
