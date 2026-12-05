/**
 * 定位：优先浏览器 GPS；不可用 / 被拒 / 非安全上下文（HTTP 局域网）/ 超时
 * 时回退到点位坐标 + 小范围随机抖动，并如实标记 locationSource。
 * 这样“没信号”或桌面演示时打卡记录依然带经纬度；真机 HTTPS 下使用真实 GPS。
 */

function hashStr(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = ((h << 5) - h + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

/** 以点位为中心生成稳定但每次不同的模拟坐标（约 ±5m） */
export function simulatedPosition(point) {
  const seed = hashStr(`${point.id}-${Date.now() % 100000}`);
  const dx = ((seed % 1000) / 1000 - 0.5) * 10; // 米
  const dy = (((seed >> 3) % 1000) / 1000 - 0.5) * 10;
  const lat = point.lat + dy / 111320;
  const lng = point.lng + dx / (111320 * Math.cos((point.lat * Math.PI) / 180));
  return { lat: Number(lat.toFixed(7)), lng: Number(lng.toFixed(7)), accuracy: 8 + (seed % 12), source: 'simulated' };
}

export function getGpsPosition(timeoutMs = 4500) {
  return new Promise((resolve) => {
    if (!('geolocation' in navigator) || !window.isSecureContext) {
      resolve(null);
      return;
    }
    let settled = false;
    const done = (v) => { if (!settled) { settled = true; resolve(v); } };
    try {
      navigator.geolocation.getCurrentPosition(
        (p) => done({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy, source: 'gps' }),
        () => done(null),
        { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 20000 },
      );
    } catch {
      done(null);
    }
    setTimeout(() => done(null), timeoutMs + 600);
  });
}

/**
 * 解析打卡坐标。
 * @param mode 'auto' 先 GPS 后兜底；'sim' 直接使用点位模拟坐标
 */
export async function resolveCheckinGeo(point, mode = 'auto') {
  if (mode === 'sim') return simulatedPosition(point);
  const gps = await getGpsPosition();
  if (gps) return gps;
  return simulatedPosition(point);
}
