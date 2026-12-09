// A messaging app: each scene is a question you send and the answers that come back.
const BG = '#E9EEF6', ME = '#3D5AFE', HIM = '#FFFFFF', INK = '#111827', DIM = '#6B7280', HOT = '#FFE08A';

export default {
  name: 'khung-chat',
  traits: {
    layout: 'ứng dụng nhắn tin: câu hỏi là bong bóng bên phải, ảnh gửi kèm và các câu trả lời bên trái',
    palette: 'xám xanh sáng, bong bóng xanh dương và trắng',
    type: 'Segoe UI thường và semibold',
    motion: 'bong bóng nảy ra từ góc, chấm "đang gõ", cuộc trò chuyện tự cuộn lên',
    captions: 'chữ hiện trong ô soạn tin như đang gõ theo giọng đọc',
  },
  fonts: { Ui: 'segoeui.ttf', UiB: 'seguisb.ttf' },
  art: { O: '#3D5AFE', D: '#111827', W: '#FFFFFF', G: '#CBD5E1', S: '#E2E8F0', T: '#22B8CF', V: '#10B981' },
  music: { style: 'pluck' },
  draw({ g, W, H, kit, img, t, T, i, n, scene, active, age, starts, words }) {
    g.fillStyle = BG; g.fillRect(0, 0, W, H);
    const bubble = (x, y, w, h, fill, mine, p, fn) => {
      const s = 0.3 + 0.7 * kit.pop(p), ax = mine ? x + w : x;
      g.save(); g.globalAlpha = kit.clamp(p * 2); g.translate(ax, y + h); g.scale(s, s); g.translate(-ax, -y - h);
      kit.box(x, y, w, h, mine ? [40, 40, 8, 40] : [40, 40, 40, 8], fill);
      fn(); g.restore();
    };

    // question bubble
    g.font = '58px UiB';
    const q = kit.wrap(scene.title, 720), qw = Math.max(...q.map(l => g.measureText(l).width)) + 80, qh = q.length * 74 + 56;
    const intro = !scene.cards.length, picH = intro ? 700 : 500, rowH = 108;
    const msgs = scene.cards.map((_, k) => k).filter(k => age(k) > 0);
    // scroll up when the conversation gets taller than the screen
    const base = 250 + qh + 36 + picH + 36;
    const over = k => Math.max(0, base + (k + 1) * rowH - 1590);
    let scroll = 0;
    for (const k of msgs) scroll += (over(k) - scroll) * kit.ease(age(k) / 0.3);

    g.save(); g.translate(0, -scroll);
    bubble(W - 50 - qw, 250, qw, qh, ME, true, (t - 0.05) / 0.3, () => {
      g.font = '58px UiB'; g.fillStyle = '#fff';
      q.forEach((l, k) => g.fillText(l, W - 50 - qw + 40, 250 + 80 + k * 74));
    });
    const py = 250 + qh + 36;
    bubble(50, py, 900, picH, HIM, false, (t - 0.3) / 0.3, () => kit.contain(img, 80, py + 20, 840, picH - 40));
    let y = py + picH + 20;
    for (const k of msgs) {
      const text = scene.cards[k], on = k === active;
      const size = kit.fit(text, 820, 48, 'UiB'), w = g.measureText(text).width + 76;
      bubble(50, y, w, rowH - 18, on ? HOT : HIM, false, age(k) / 0.28, () => {
        g.font = `${size}px UiB`; g.fillStyle = INK; g.fillText(text, 88, y + 45 + size * 0.32);
      });
      y += rowH;
    }
    // typing dots before the next answer
    const waiting = msgs.length < scene.cards.length ? starts[msgs.length] - t : -1;
    if (waiting > 0 && t > 0.6) {
      kit.box(50, y, 170, 80, [36, 36, 36, 8], HIM);
      for (let d = 0; d < 3; d++) { g.fillStyle = DIM; g.beginPath(); g.arc(95 + d * 40, y + 40 - Math.max(0, Math.sin(T * 9 - d)) * 10, 11, 0, 7); g.fill(); }
    }
    g.restore();

    // header
    g.fillStyle = '#fff'; g.fillRect(0, 0, W, 200);
    g.fillStyle = '#D6DCE8'; g.fillRect(0, 200, W, 2);
    g.fillStyle = ME; g.beginPath(); g.arc(100, 112, 52, 0, 7); g.fill();
    g.fillStyle = '#fff'; g.font = '40px UiB'; g.textAlign = 'center'; g.fillText('AI', 100, 126); g.textAlign = 'left';
    g.fillStyle = INK; g.font = '46px UiB'; g.fillText('Hỏi nhanh đáp gọn', 180, 105);
    g.fillStyle = DIM; g.font = '32px Ui'; g.fillText(scene.tag, 180, 152);
    g.textAlign = 'right'; g.fillText(`${i + 1}/${n}`, 1030, 126); g.textAlign = 'left';

    // composer = captions
    const cap = kit.caption(words, t, 6);
    g.font = '52px Ui';
    const rows = kit.rows(cap.words, 800), h = 70 + rows.length * 68, top = 1860 - h;
    g.fillStyle = '#fff'; g.fillRect(0, top - 40, W, H - top + 40);
    kit.box(40, top, 1000, h, 56, '#F1F4F9');
    let tail = 90;
    rows.forEach((row, r) => {
      for (const { word, x, width } of row.items) {
        if (t < word.t - 0.03) continue;
        const yy = top + 82 + r * 68;
        g.fillStyle = word === cap.active ? ME : INK; g.fillText(word.w, 90 + x, yy);
        tail = 90 + x + width;
      }
    });
    if (Math.floor(T * 3) % 2) { g.fillStyle = ME; g.fillRect(tail + 8, top + h - 98, 4, 60); }
    g.fillStyle = ME; g.beginPath(); g.arc(970, top + h / 2, 44, 0, 7); g.fill();
    g.fillStyle = '#fff'; g.beginPath(); g.moveTo(952, top + h / 2 - 20); g.lineTo(995, top + h / 2); g.lineTo(952, top + h / 2 + 20); g.lineTo(962, top + h / 2); g.fill();
  },
};
