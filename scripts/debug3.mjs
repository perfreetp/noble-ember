import puppeteer from 'puppeteer-core';
const browser = await puppeteer.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', headless: 'new',
  args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
  defaultViewport: { width: 1680, height: 950 }
});
const page = await browser.newPage();
await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle0' });
await new Promise((r) => setTimeout(r, 4000));

await page.evaluate(() => {
  const s = window.__bridgeScene;
  s.setCameraPreset('top');
  s.setBridgeGhost(true);
});
await new Promise((r) => setTimeout(r, 1800));
await page.screenshot({ path: 'shots/14-ghost-direct.png' });

const st = await page.evaluate(() => {
  const s = window.__bridgeScene;
  const deck = s.app.root.children.find((e) => e.name === 'bridge-deck');
  const mat = deck.render.meshInstances[0].material;
  return { blend: mat.blendType, op: mat.opacity, dw: mat.depthWrite, transparentProp: mat.transparent };
});
console.log('GHOST MAT STATE:', JSON.stringify(st));

// 进一步：把透明度降到 0.05 并强制 update
await page.evaluate(() => {
  const s = window.__bridgeScene;
  for (const m of s.ghostMats) { m.opacity = 0.05; m.blendType = 2; m.depthWrite = false; m.update(); }
});
await new Promise((r) => setTimeout(r, 1200));
await page.screenshot({ path: 'shots/15-ghost-05.png' });
await browser.close();
