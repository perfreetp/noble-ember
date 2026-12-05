/**
 * 现场照片处理：统一压缩到 200KB 以下再进入本地队列。
 * 策略：先限制最长边 → 逐档降低 JPEG 质量 → 仍超限则继续缩尺寸，
 * 保证手机大图（数 MB）在弱网/队列场景下也能快速同步。
 */
export const MAX_PHOTO_BYTES = 200 * 1024;

function loadImage(file) {
  return new Promise((resolve, reject) => {
    if (typeof createImageBitmap === 'function') {
      createImageBitmap(file).then(resolve).catch(() => {
        const url = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
        img.onerror = (e) => { URL.revokeObjectURL(url); reject(e); };
        img.src = url;
      });
    } else {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = (e) => { URL.revokeObjectURL(url); reject(e); };
      img.src = url;
    }
  });
}

function canvasToJpeg(canvas, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('图片编码失败'))), 'image/jpeg', quality);
  });
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

function drawCover(img, maxDim) {
  const srcW = img.width || img.naturalWidth;
  const srcH = img.height || img.naturalHeight;
  const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
  const w = Math.max(1, Math.round(srcW * scale));
  const h = Math.max(1, Math.round(srcH * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff'; // JPEG 无透明通道，铺白底
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  return { canvas, width: w, height: h };
}

/** 压缩用户选择/拍摄的图片文件，返回 { dataUrl, size, width, height, quality } */
export async function compressImage(file, { maxBytes = MAX_PHOTO_BYTES } = {}) {
  const img = await loadImage(file);
  let maxDim = 1600;
  let { canvas, width, height } = drawCover(img, maxDim);
  let quality = 0.82;
  let blob = await canvasToJpeg(canvas, quality);

  // 第一阶段：降质量
  while (blob.size > maxBytes && quality > 0.3) {
    quality = Math.round((quality - 0.12) * 100) / 100;
    blob = await canvasToJpeg(canvas, quality);
  }
  // 第二阶段：缩尺寸 + 适度质量
  while (blob.size > maxBytes && Math.max(width, height) > 360) {
    maxDim = Math.round(Math.max(width, height) * 0.82);
    ({ canvas, width, height } = drawCover(img, maxDim));
    quality = 0.62;
    blob = await canvasToJpeg(canvas, quality);
    while (blob.size > maxBytes && quality > 0.28) {
      quality = Math.round((quality - 0.1) * 100) / 100;
      blob = await canvasToJpeg(canvas, quality);
    }
  }

  const dataUrl = await blobToDataUrl(blob);
  return { dataUrl, size: blob.size, width, height, quality, underLimit: blob.size <= maxBytes };
}

/**
 * 生成一张“示例现场照”（Canvas 绘制营区黄昏场景），
 * 同样走压缩管线，保证无相机/无文件的桌面演示与自动化测试可走通完整流程。
 */
export async function renderSamplePhoto({ maxBytes = MAX_PHOTO_BYTES } = {}) {
  const w = 960;
  const h = 720;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  // 天空
  const sky = ctx.createLinearGradient(0, 0, 0, h * 0.62);
  sky.addColorStop(0, '#1c2a4a');
  sky.addColorStop(1, '#60769e');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h * 0.62);
  // 月亮
  ctx.fillStyle = 'rgba(236,240,248,0.9)';
  ctx.beginPath(); ctx.arc(w * 0.78, h * 0.2, 34, 0, Math.PI * 2); ctx.fill();
  // 远景楼
  ctx.fillStyle = '#121a28';
  ctx.fillRect(w * 0.05, h * 0.34, w * 0.17, h * 0.28);
  ctx.fillRect(w * 0.83, h * 0.3, w * 0.14, h * 0.32);
  // 地面
  ctx.fillStyle = '#1a222c';
  ctx.fillRect(0, h * 0.62, w, h * 0.38);
  // 围墙 + 垛口
  const wallY = h * 0.52;
  ctx.fillStyle = '#4a5666';
  ctx.fillRect(0, wallY, w, h * 0.2);
  for (let x = 0; x < w; x += 52) ctx.fillRect(x, wallY - 20, 28, 22);
  // 东门岗亭/大门
  ctx.fillStyle = '#343e4e';
  ctx.fillRect(w * 0.4, h * 0.36, w * 0.2, h * 0.36);
  ctx.fillStyle = '#141c2a';
  ctx.fillRect(w * 0.44, h * 0.42, w * 0.12, h * 0.3);
  ctx.fillStyle = '#788ca0';
  ctx.fillRect(w * 0.47, h * 0.46, w * 0.06, h * 0.26);
  for (let x = w * 0.48; x < w * 0.53; x += 16) { ctx.fillStyle = '#1e2838'; ctx.fillRect(x, h * 0.46, 4, h * 0.26); }
  // 灯光
  ctx.fillStyle = 'rgba(255,196,92,0.25)';
  ctx.beginPath(); ctx.arc(w * 0.5, h * 0.34, 40, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#ffc45c';
  ctx.beginPath(); ctx.arc(w * 0.5, h * 0.34, 12, 0, Math.PI * 2); ctx.fill();
  // 路面透视线
  ctx.strokeStyle = 'rgba(144,160,180,0.5)';
  ctx.lineWidth = 6;
  ctx.beginPath(); ctx.moveTo(w * 0.5, h * 0.72); ctx.lineTo(w * 0.12, h); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(w * 0.5, h * 0.72); ctx.lineTo(w * 0.88, h); ctx.stroke();
  // 水印条（模拟取证照片信息）
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.fillRect(0, h - 56, w, 56);
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.font = '26px system-ui, sans-serif';
  ctx.fillText('营区巡更 · 示例现场照（压缩后入队）', 24, h - 20);

  // 走与真实照片相同的压缩编码流程
  let quality = 0.8;
  let blob = await canvasToJpeg(canvas, quality);
  while (blob.size > maxBytes && quality > 0.3) {
    quality -= 0.12;
    blob = await canvasToJpeg(canvas, quality);
  }
  const dataUrl = await blobToDataUrl(blob);
  return { dataUrl, size: blob.size, width: w, height: h, quality, underLimit: blob.size <= maxBytes, sample: true };
}
