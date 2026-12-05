// Thông số từng kênh: vùng bị giao diện của ứng dụng che và giới hạn chữ khi đăng.
// File không đụng tới giao diện để máy chủ cũng nạp được.
// Vùng che tính bằng điểm ảnh trên khung xuất (1080x1920 hoặc 1920x1080), là số ước lượng vì ứng dụng có thể đổi giao diện.

export const CHANNELS = {
  tiktok: { label: 'TikTok', ratio: '9:16', safe: { top: 280, bottom: 420, left: 60, right: 170 }, title: 100, caption: 2200, tags: 5, cart: true },
  reels: { label: 'Instagram Reels', ratio: '9:16', safe: { top: 220, bottom: 440, left: 60, right: 140 }, title: 125, caption: 2200, tags: 5 },
  fbreels: { label: 'Facebook Reels', ratio: '9:16', safe: { top: 270, bottom: 480, left: 60, right: 140 }, title: 100, caption: 2200, tags: 5 },
  shorts: { label: 'YouTube Shorts', ratio: '9:16', safe: { top: 140, bottom: 400, left: 50, right: 150 }, title: 100, caption: 5000, tags: 5 },
  youtube: { label: 'YouTube (ngang)', ratio: '16:9', safe: { top: 90, bottom: 130, left: 80, right: 80 }, title: 100, caption: 5000, tags: 5 },
};

// Tên sản phẩm hiện ở giỏ hàng gắn trên video TikTok. Người dùng sửa được nếu ứng dụng báo số khác.
export const CART_LIMIT = 30;

export const countChars = (text) => [...String(text || '').normalize('NFC')].length;

// Cắt cho vừa giới hạn mà không đứt giữa chữ.
export function clip(text, max) {
  const clean = String(text || '').normalize('NFC').replace(/\s+/g, ' ').trim();
  if (countChars(clean) <= max) return clean;
  const head = [...clean].slice(0, max + 1).join('');
  const space = head.lastIndexOf(' ');
  return (space > 0 ? head.slice(0, space) : [...clean].slice(0, max).join('')).replace(/[\s,;:|\-–]+$/, '');
}
