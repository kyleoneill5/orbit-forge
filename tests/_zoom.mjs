import { chromium } from 'playwright';
const URL0 = process.env.PLAYTEST_URL || 'http://127.0.0.1:4291/orbit-forge/';
const OUT = process.env.OUT || '/workspace/orbit-forge-zoom/before';
const devs = (process.env.DEV || 'desktop,mobile,landscape').split(',');
const id = process.env.ID || 'aether';
const ZS = (process.env.ZS || '1,3,10,40,150,600,3000,30000').split(',').map(Number);
const ALTS = (process.env.ALTS || '0,2000,15000,50000,150000').split(',').map(Number);
const DO = { desktop: { viewport: { width: 1440, height: 900 } }, mobile: { viewport: { width: 440, height: 956 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, landscape: { viewport: { width: 956, height: 440 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await chromium.launch();
for (const dev of devs) {
  const ctx = await b.newContext(DO[dev]); const page = await ctx.newPage(); const errs = [];
  page.on('pageerror', (e) => errs.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  await page.goto(URL0 + '?v=z' + Date.now() + '&owner=NEILL5'); await page.waitForFunction(() => !!window.__OF); await sleep(500);
  const cdp = await ctx.newCDPSession(page);
  const click = async (sel) => { const el = await page.$(sel); if (!el) return false; const bb = await el.boundingBox(); if (!bb) return false;
    const x = bb.x + bb.width / 2, y = bb.y + bb.height / 2;
    if (dev !== 'desktop') { await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); }
    else await page.mouse.click(x, y); return true; };
  const press = (a) => click('[data-action="' + a + '"]');
  await press('sandbox'); await sleep(400); await press('rockets'); await sleep(400);
  await click('[data-blueprint="' + id + '"]'); await sleep(400);
  if (await page.evaluate(() => window.__OF.state.screen) === 'builder') await press('launch');
  await page.waitForFunction(() => window.__OF.state.screen === 'flight', null, { timeout: 10000 }).catch(() => {});
  await sleep(800);
  const alt = () => page.evaluate(() => { const s = window.__OF.state.sim; const v = s.vessels[s.active]; return Math.hypot(v.x, v.y) - s.system[v.soi].radius; });
  const shoot = async (tag) => { for (const z of ZS) { await page.evaluate((z) => { window.__OF.state.zoomT = null; window.__OF.state.zoom = z; }, z); await sleep(350); await page.screenshot({ path: OUT + '/' + dev + '-' + tag + '-z' + z + '.png' }); } await page.evaluate(() => { window.__OF.state.zoom = 1; }); };
  // Pad: zoom out with the real button and (touch) a pinch, then the fixed ladder.
  const zs = [];
  for (let i = 0; i < 6; i++) { if (dev === 'desktop') await press('zoom-out'); else await press('zoom-out'); await sleep(120); zs.push(+(await page.evaluate(() => window.__OF.state.zoom)).toFixed(2)); }
  if (dev !== 'desktop') {
    const cx = DO[dev].viewport.width / 2, cy = DO[dev].viewport.height / 2;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: cx - 60, y: cy, id: 1 }, { x: cx + 60, y: cy, id: 2 }] });
    for (let k = 1; k <= 8; k++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: cx - 60 + k * 6, y: cy, id: 1 }, { x: cx + 60 - k * 6, y: cy, id: 2 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    zs.push('pinch:' + (+(await page.evaluate(() => window.__OF.state.zoom)).toFixed(2)));
  }
  await sleep(300); await page.screenshot({ path: OUT + '/' + dev + '-pad-buttons.png' });
  console.log(dev, 'zoom steps', zs.join(' '));
  await page.evaluate(() => { window.__OF.state.zoom = 1; });
  if (ALTS.includes(0)) await shoot('a0');
  await press('auto'); await press('throttle-max');
  for (const A of ALTS.filter((a) => a > 0)) {
    const t0 = Date.now();
    while (Date.now() - t0 < 240000) { const a = await alt(); if (a >= A) break; if (a > 3000) await page.evaluate(() => { window.__OF.state.sim.warp = 4; }); await sleep(150); }
    await page.evaluate(() => { window.__OF.state.sim.warp = 1; window.__OF.state.paused = true; });
    await shoot('a' + A / 1000 + 'k');
    await page.evaluate(() => { window.__OF.state.paused = false; });
  }
  console.log(dev, 'done', errs.length ? 'ERRORS ' + errs.join(' | ') : 'no errors');
  await ctx.close();
}
await b.close();
