// 运行时调试：检查地面纹理、ghost 材质、图层状态，并截两张诊断图
import puppeteer from 'puppeteer-core';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const browser = await puppeteer.launch({
  executablePath: CHROME, headless: 'new',
  args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist'],
  defaultViewport: { width: 1680, height: 950 }
});
const page = await browser.newPage();
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle0' });
await new Promise((r) => setTimeout(r, 4000));

const info = await page.evaluate(() => {
  const s = window.__bridgeScene;
  const app = s.app;
  // 遍历场景实体找地面
  const entities = [];
  app.root.forEach((e) => {
    if (e.render) {
      const mi = e.render.meshInstances?.[0];
      const mat = mi?.material;
      entities.push({
        name: e.name,
        enabled: e.enabled,
        pos: [e.getPosition().x.toFixed(1), e.getPosition().y.toFixed(2), e.getPosition().z.toFixed(1)],
        matType: mat?.constructor?.name,
        blend: mat?.blendType,
        opacity: mat?.opacity,
        useLighting: mat?.useLighting,
        hasDiffuseMap: !!mat?.diffuseMap,
        mapSrc: mat?.diffuseMap?.source?.constructor?.name || (mat?.diffuseMap?._source ? 'canvas?' : null),
        mapW: mat?.diffuseMap?.width, mapH: mat?.diffuseMap?.height,
        depthWrite: mat?.depthWrite,
        meshVerts: mi?.mesh?.vertexBuffer?.numVertices
      });
    }
  });
  const ghost = s.ghostMats.map((m) => ({ blend: m.blendType, op: m.opacity, dw: m.depthWrite }));
  return { entities, ghost, errs: [] };
});
console.log(JSON.stringify(info, null, 1));
console.log('PAGE ERRORS:', errs.slice(0, 10));

// 关闭照度/眩光图层后截图看裸地面
await page.evaluate(() => {
  const btns = [...document.querySelectorAll('.tool-btn')];
  const byText = (t) => btns.find((b) => b.textContent.includes(t));
  byText('照度')?.click();
  byText('眩光')?.click();
});
await new Promise((r) => setTimeout(r, 800));
await page.screenshot({ path: 'shots/10-ground-only.png' });

// 开桥体透视 + 俯视
await page.evaluate(() => {
  const btns = [...document.querySelectorAll('.tool-btn')];
  btns[1].click(); // 俯视
});
await new Promise((r) => setTimeout(r, 1800));
const ghostAfter = await page.evaluate(() => window.__bridgeScene.ghostMats.map((m) => ({ blend: m.blendType, op: m.opacity, dw: m.depthWrite })));
console.log('GHOST AFTER TOP:', JSON.stringify(ghostAfter));
await page.screenshot({ path: 'shots/11-top-ghost-debug.png' });

await browser.close();
