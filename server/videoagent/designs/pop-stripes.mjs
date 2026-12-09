// Bold colour blocks, numbered cards flying in from both sides. (The skill's first look.)
const INK = '#141413', PAPER = '#FAF9F5', YEL = '#FFD23F';
const BG = ['#141413', '#E8714A', '#2F5FD0', '#6B3FA0', '#1F7A6D'];

export default {
  name: 'pop-stripes',
  traits: {
    layout: 'tiêu đề trên, khung hình giữa, danh sách thẻ đánh số bên dưới',
    palette: 'mỗi cảnh một màu nền đậm, điểm nhấn vàng',
    type: 'Segoe UI Black, chữ trắng to',
    motion: 'cảnh quét vào từ phải, thẻ bay vào hai bên, nảy theo beat',
    captions: '4 chữ viền đen ở đáy, chữ đang đọc màu vàng',
  },
  music: { style: 'house' },
  draw({ g, W, H, kit, img, t, T, dur, i, n, scene, active, age, words, beat }) {
    const bg = i === 0 || i === n - 1 ? BG[0] : BG[1 + ((i - 1) % 4)];
    g.fillStyle = bg; g.fillRect(0, 0, W, H);
    g.save(); g.globalAlpha = 0.07; g.fillStyle = '#fff'; g.translate(W / 2, H / 2); g.rotate(-0.45);
    for (let x = -1700 + (T * 90) % 220; x < 1700; x += 220) g.fillRect(x, -1500, 90, 3000);
    g.restore();
    for (let k = 0; k < n; k++) {
      const w = (960 - (n - 1) * 10) / n, x = 60 + k * (w + 10), f = k < i ? 1 : k === i ? t / dur : 0;
      kit.box(x, 66, w, 12, 6, 'rgba(255,255,255,0.28)');
      if (f > 0) kit.box(x, 66, Math.max(12, w * f), 12, 6, YEL);
    }
    g.save(); g.translate((1 - kit.pop(t / 0.28)) * W * 0.6, 0);
    const intro = !scene.cards.length;
    g.font = '34px Bold';
    kit.box(60, 130, g.measureText(scene.tag).width + 56, 70, 35, YEL); g.fillStyle = INK; g.fillText(scene.tag, 88, 177);
    g.font = `${intro ? 108 : 80}px Black`;
    const title = kit.wrap(scene.title, 950), lh = intro ? 130 : 100;
    title.forEach((l, k) => kit.around(60, 300 + k * lh + (intro ? 20 : 0), kit.pop((t - 0.05 - k * 0.1) / 0.35), 0, () => { g.fillStyle = '#fff'; g.fillText(l, 0, 0); }));
    const top = 300 + (title.length - 1) * lh + (intro ? 90 : 55);
    const cardH = scene.cards.length >= 5 ? 112 : 128, gap = 18;
    const artH = intro ? 760 : Math.min(620, 1560 - top - scene.cards.length * (cardH + gap));
    kit.around(W / 2, top + artH / 2, kit.pop((t - 0.08) / 0.4) * (1 + 0.025 * beat), Math.sin(T * 2.2) * 0.015, () => {
      kit.box(-466, -artH / 2 + 18, 960, artH, 48, 'rgba(0,0,0,0.3)');
      kit.box(-480, -artH / 2, 960, artH, 48, PAPER);
      kit.contain(img, -450, -artH / 2 + 20, 900, artH - 40);
    });
    let y = top + artH + 30;
    scene.cards.forEach((text, k) => {
      const a = age(k);
      if (a > 0) {
        const on = k === active, from = k % 2 ? 1 : -1;
        kit.around(W / 2 + (1 - kit.pop(a / 0.32)) * from * 900, y + cardH / 2, on ? 1.03 + 0.015 * beat : 0.97, on ? -0.008 * from : 0, () => {
          kit.box(-480, -cardH / 2, 960, cardH, 30, on ? YEL : PAPER);
          kit.box(-456, -36, 72, 72, 36, on ? INK : bg);
          g.font = '40px Black'; g.fillStyle = '#fff'; g.textAlign = 'center'; g.fillText(String(k + 1), -420, 15); g.textAlign = 'left';
          const size = kit.fit(text, 800, 48, 'Bold'); g.fillStyle = INK; g.fillText(text, -356, size * 0.34);
        });
      }
      y += cardH + gap;
    });
    g.restore();
    const cap = kit.caption(words, t);
    g.font = '62px Black'; g.lineJoin = 'round'; g.lineWidth = 14; g.strokeStyle = INK;
    const rows = kit.rows(cap.words, 900);
    rows.forEach((row, r) => {
      const y2 = 1740 - (rows.length - 1 - r) * 80;
      for (const { word, x } of row.items) {
        const px = (W - row.width) / 2 + x;
        g.strokeText(word.w, px, y2); g.fillStyle = word === cap.active ? YEL : '#fff'; g.fillText(word.w, px, y2);
      }
    });
  },
};
