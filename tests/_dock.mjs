import { chromium } from 'playwright';
const URL0 = process.env.PLAYTEST_URL || 'http://127.0.0.1:4296/orbit-forge/';
const OUT = process.env.OUT || '/workspace/orbit-forge-dock/after';
const Q = process.env.Q || ('?v=d' + Date.now() + '&owner=NEILL5');
const ids = (process.env.IDS || 'aether,colossus').split(',');
const DO = { desktop: { viewport: { width: 1440, height: 900 } }, portrait: { viewport: { width: 440, height: 956 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, landscape: { viewport: { width: 956, height: 440 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await chromium.launch();
for (const dev of Object.keys(DO)) for (const id of ids) {
  const ctx = await b.newContext(DO[dev]); const page = await ctx.newPage(); const errs = [];
  page.on('pageerror', (e) => errs.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  await page.goto(URL0 + Q); await page.waitForFunction(() => !!window.__OF); await sleep(500);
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
  await sleep(900);
  const box = () => page.evaluate(() => { const d = document.querySelector('.hud-left'); if (!d) return { screen: window.__OF.state.screen }; const r = d.getBoundingClientRect(); const dk = document.querySelector('.dock'); const k = dk ? dk.getBoundingClientRect() : { width: 0, height: 0 };
    return { leftW: Math.round(r.width), leftH: Math.round(r.height), right: Math.round(r.right), dockW: Math.round(k.width), dockH: Math.round(k.height), vw: innerWidth, vh: innerHeight, area: Math.round(100 * r.width * r.height / (innerWidth * innerHeight)) }; });
  await page.screenshot({ path: OUT + '/' + dev + '-' + id + '-pad.png' });
  const b0 = await box();
  await press('auto'); await press('throttle-max');
  const t0 = Date.now(); while (Date.now() - t0 < 60000) { const a = await page.evaluate(() => { const s = window.__OF.state.sim; const v = s.vessels[s.active]; return Math.hypot(v.x, v.y) - s.system[v.soi].radius; }); if (a > 1500) break; await sleep(200); }
  await page.screenshot({ path: OUT + '/' + dev + '-' + id + '-ascent-open.png' });
  const toggled = await press('dock-toggle'); await sleep(400);
  const b1 = toggled ? await box() : null;
  if (toggled) await page.screenshot({ path: OUT + '/' + dev + '-' + id + '-ascent-closed.png' });
  if (toggled) { await press('dock-toggle'); await sleep(300); }
  const reopened = toggled ? await page.evaluate(() => !document.querySelector('.dock-wrap').classList.contains('closed')) : null;
  const steerOk = await press('steer-left');
  const stageOk = dev === 'desktop' ? true : await press('stage');
  console.log(JSON.stringify({ dev, id, open: b0, closed: b1, reopened, steerOk, stageOk, errs }));
  await ctx.close();
}
await b.close();
