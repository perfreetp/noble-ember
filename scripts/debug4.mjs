import puppeteer from 'puppeteer-core';
import { writeFileSync } from 'node:fs';
const browser = await puppeteer.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', headless: 'new',
  args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
  defaultViewport: { width: 1680, height: 950 }
});
const page = await browser.newPage();
await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle0' });
await new Promise((r) => setTimeout(r, 4500));

// 导出热力画布与眩光画布
const canvases = await page.evaluate(() => ({
  heat: window.__bridgeScene.heatCanvas.toDataURL('image/png'),
  glare: window.__bridgeScene.glareCanvas.toDataURL('image/png'),
  ground: window.__bridgeScene.app.root.children.find((e) => e.name === 'ground-markings')?.render?.meshInstances?.[0]?.material?.diffuseMap?.source?.toDataURL?.() || null
}));
for (const [k, url] of Object.entries(canvases)) {
  if (url && url.startsWith('data:image')) {
    writeFileSync(`shots/${k}-canvas.png`, Buffer.from(url.split(',')[1], 'base64'));
    console.log('saved', k);
  }
}

// 受控分析视图：俯视 + 隐藏桥面板 + 关光束锥 + 关眩光，只看地面涂装+热力
await page.evaluate(() => {
  const s = window.__bridgeScene;
  s.setCameraPreset('top');
  s.setBridgeGhost(true);
  s.lampViews.forEach((v) => { v.beam.enabled = false; });
  s.setGlareVisible(false);
});
await new Promise((r) => setTimeout(r, 1800));
await page.screenshot({ path: 'shots/16-heat-only-top.png' });

// 透视默认视角、关锥关眩光，看热力在正常视角的表现
await page.evaluate(() => {
  const s = window.__bridgeScene;
  s.setCameraPreset('perspective');
  s.setBridgeGhost(false);
});
await new Promise((r) => setTimeout(r, 1400));
await page.screenshot({ path: 'shots/17-heat-only-persp.png' });

await browser.close();
