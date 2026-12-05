// 时间轴常量与换算
export const SLOT_MIN = 10; // 吸附粒度 10 分钟
export const ROW_HOURS = 12; // 08:00 - 20:00
export const PX_PER_MIN = 2.4; // 10 分钟 = 24px, 全天 1728px

export function minToPx(min, workStart) {
  return (min - workStart) * PX_PER_MIN;
}
export function pxToMin(px, workStart) {
  return workStart + px / PX_PER_MIN;
}
export function snap(value) {
  return Math.round(value / SLOT_MIN) * SLOT_MIN;
}
export function fmtMin(min) {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}
export function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export function shiftDate(dateStr, delta) {
  const d = new Date(dateStr + 'T00:00:00');
  d.setDate(d.getDate() + delta);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export const REACTION_LABEL = ['0 无反应', '1 轻度红斑', '2 明显红斑', '3 水肿/灼痛', '4 水疱'];
