import puppeteer from 'puppeteer-core';
const browser = await puppeteer.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', headless: 'new',
  args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
  defaultViewport: { width: 1680, height: 950 }
});
const page = await browser.newPage();
await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle0' });
await new Promise((r) => setTimeout(r, 4000));

const probe = await page.evaluate(() => {
  const s = window.__bridgeScene;
  const deckEnt = s.app.root.children.find((e) => e.name === 'bridge-deck');
  const mi = deckEnt?.render?.meshInstances?.[0];
  const mat = mi?.material;
  const [g0, g1] = s.ghostMats;
  // 点击照度开关两次（切到关再切回开），观察 class
  const btns = [...document.querySelectorAll('.tool-btn')];
  const heatBtn = btns.find((b) => b.textContent.includes('照度'));
  const before = heatBtn.className;
  heatBtn.click();
  const afterClick = heatBtn.className;
  return {
    deckMatIsGhost1: mat === g1,
    deckMatBlend: mat?.blendType, deckMatOp: mat?.opacity,
    ghost1Blend: g1?.blendType, ghost1Op: g1?.opacity,
    heatBefore: before, heatAfterClick: afterClick,
    heatEntityEnabled: s.heatEntity.enabled
  };
});
console.log('PROBE1', JSON.stringify(probe, null, 1));
await new Promise((r) => setTimeout(r, 600));
const probe2 = await page.evaluate(() => ({ heatEnabled: window.__bridgeScene.heatEntity.enabled }));
console.log('PROBE2', JSON.stringify(probe2));
await page.screenshot({ path: 'shots/12-toggle-off.png' });

// 隐藏桥板实体截图
await page.evaluate(() => {
  const s = window.__bridgeScene;
  const deck = s.app.root.children.find((e) => e.name === 'bridge-deck');
  deck.enabled = false;
  // 同时隐藏所有光束锥
  s.lampViews.forEach((v) => { v.beam.enabled = false; });
});
await new Promise((r) => setTimeout(r, 800));
await page.screenshot({ path: 'shots/13-deck-hidden.png' });
await browser.close();
