// Chuyển động chậm cho ảnh tĩnh (phóng vào, thu ra, lướt ngang). Dùng chung cho khung xem trước và khi xuất,
// để hai nơi chạy cùng một công thức.
export const MOTIONS = {
  '': 'Đứng yên',
  in: 'Phóng vào chậm',
  out: 'Thu ra chậm',
  left: 'Lướt sang trái',
  right: 'Lướt sang phải',
};
export const ZOOM = 0.12; // phóng vào / thu ra thêm 12% so với lúc đầu
export const PAN_ZOOM = 1.14; // lướt ngang thì phóng sẵn 14% để có chỗ trượt

export const isMotion = (m) => Object.hasOwn(MOTIONS, m) && m !== '';

// p: 0..1 là đã đi được bao nhiêu phần của clip. Trả về mức phóng và vị trí khung nhìn trên phần ảnh dư (0 là mép trái, 1 là mép phải).
export function motionAt(motion, p) {
  const t = Math.min(1, Math.max(0, p));
  if (motion === 'in') return { zoom: 1 + ZOOM * t, at: 0.5 };
  if (motion === 'out') return { zoom: 1 + ZOOM * (1 - t), at: 0.5 };
  if (motion === 'left') return { zoom: PAN_ZOOM, at: t };
  if (motion === 'right') return { zoom: PAN_ZOOM, at: 1 - t };
  return { zoom: 1, at: 0.5 };
}
