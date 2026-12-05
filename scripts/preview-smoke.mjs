import puppeteer from 'puppeteer-core';
const browser = await puppeteer.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', headless: 'new',
  args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
  defaultViewport: { width: 1600, height: 900 }
});
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto('http://127.0.0.1:4173/', { waitUntil: 'networkidle0', timeout: 60000 });
await new Promise((r) => setTimeout(r, 5000));
const info = await page.evaluate(() => ({
  scene: !!window.__bridgeScene,
  labels: window.__bridgeScene?.projectLabels?.().length ?? 0,
  lamps: window.__bridgeScene?.project?.lamps?.length ?? 0,
  rightCode: document.querySelector('.panel-right .lamp-code')?.textContent || null,
  kpi: document.querySelectorAll('.kpi').length,
  canvas: !!document.querySelector('.gl-canvas')
}));
console.log('PREVIEW SMOKE:', JSON.stringify(info));
await page.screenshot({ path: 'shots/final-05-preview.png' });
console.log('ERRORS:', errors.filter((e) => !/favicon|404/.test(e)).slice(0, 10));
await browser.close();
process.exit(errors.filter((e) => !/favicon|404/.test(e)).length ? 1 : 0);
