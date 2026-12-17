import { chromium } from 'playwright';
const URL0 = process.env.PLAYTEST_URL || 'http://127.0.0.1:4232/orbit-forge/';
const OUT = process.env.OUT || '/workspace/orbit-forge-audio/shots';
const dev = process.env.DEV || 'desktop';
const id = process.env.ID || 'aether';
const DO = { desktop: { viewport: { width: 1440, height: 900 } }, mobile: { viewport: { width: 440, height: 956 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await chromium.launch({ args: ['--autoplay-policy=user-gesture-required'] });
const ctx = await b.newContext(DO[dev]); const page = await ctx.newPage(); const errs = []; const net = [];
page.on('pageerror', (e) => errs.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
page.on('response', (r) => { if (r.url().includes('/audio/')) net.push(r.status() + ' ' + r.url().split('/').pop()); });
await page.goto(URL0 + '?v=a' + Date.now() + '&owner=NEILL5'); await page.waitForFunction(() => !!window.__OF); await sleep(600);
const pre = await page.evaluate(() => ({ ctx: window.__OF.audio.ctx ? window.__OF.audio.ctx.state : 'none' }));
const cdp = await ctx.newCDPSession(page);
const click = async (sel) => { const el = await page.$(sel); if (!el) return false; const bb = await el.boundingBox(); if (!bb) return false;
  const x = bb.x + bb.width / 2, y = bb.y + bb.height / 2;
  if (dev === 'mobile') { await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); }
  else await page.mouse.click(x, y); return true; };
const press = (a) => click('[data-action="' + a + '"]');
await press('sandbox'); await sleep(500);
const unlocked = await page.evaluate(() => window.__OF.audio.ctx && window.__OF.audio.ctx.state);
await press('rockets'); await sleep(400);
if (!(await click('[data-blueprint="' + id + '"]'))) { await page.evaluate(() => window.__OF.showTitle()); await sleep(200); await press('hangar'); await sleep(400); await press('fly-' + id); await sleep(400); await press('reveal-go'); await sleep(900); }
await sleep(400);
if (await page.evaluate(() => window.__OF.state.screen) === 'builder') await press('launch');
await page.waitForFunction(() => window.__OF.state.screen === 'flight', null, { timeout: 10000 }).catch(() => {});
await sleep(1500);
const A = () => page.evaluate(() => { const a = window.__OF.audio; const s = window.__OF.state.sim; const v = s && s.vessels[s.active];
  return { state: a.ctx && a.ctx.state, loaded: a.loaded, errors: a.errors, level: +a.level().toFixed(4), ev: a.stats.events.slice(-8), booms: a.stats.booms || 0, far: +(a.stats.far || 0).toFixed(2), maxDesc: a.stats.maxDesc || 0, pk: +(a.stats.peak || 0).toFixed(3), nan: a.stats.nan || 0, jump: +(a.stats.jump || 0).toFixed(3), alt: v ? Math.round(Math.hypot(v.x, v.y) - s.system[v.soi].radius) : null, n: s ? s.vessels.length : 0 }; });
const peak = async (ms) => { await page.evaluate(() => { window.__OF.audio.stats.peak = 0; }); let m = 0, last; const t = Date.now(); while (Date.now() - t < ms) { last = await A(); m = Math.max(m, last.level); await sleep(100); } return { ...last, peak: +m.toFixed(4) }; };
const res = { dev, id, preGesture: pre.ctx, afterFirstTap: unlocked };
res.padQuiet = await peak(800);
await press('auto'); await press('throttle-max');
res.liftoff = await peak(3000);
await page.screenshot({ path: OUT + '/' + dev + '-' + id + '-liftoff.png' });
let t0 = Date.now();
while (Date.now() - t0 < 120000) { const a = await A(); if (a.alt > 2600) break; await sleep(200); }
const n0 = (await A()).n;
if (dev === 'mobile') await press('stage'); else await page.keyboard.press('Space');
res.staging = await peak(2500);
res.staging.split = res.staging.n > n0;
for (const w of [1, 1]) await press('warp-up');
t0 = Date.now(); let maxFar = 0;
while (Date.now() - t0 < 200000) { const a = await A(); maxFar = Math.max(maxFar, a.far); if (a.alt > 75000) break; await sleep(300); }
await press('warp-down'); await press('warp-down');
res.vacuum = await peak(2500);
await page.screenshot({ path: OUT + '/' + dev + '-' + id + '-vacuum.png' });
// Booster comes home in the background: wait for its boom / landing burn.
t0 = Date.now();
while (Date.now() - t0 < 15000) { const a = await A(); maxFar = Math.max(maxFar, a.far); if (a.booms > 0 && maxFar > 0) break; await sleep(300); }
res.boosterReturn = { ...(await A()), maxFarLandingBurn: maxFar };
if (process.env.RETURN) {
  t0 = Date.now(); while (Date.now() - t0 < 60000 && !(await page.$('[data-action="return"]'))) await sleep(500);
  res.returnBtn = await press('return');
  for (const w of [1, 1, 1]) await press('warp-up');
  await page.evaluate(() => { window.__OF.audio.stats.peak = 0; window.__OF.audio.stats.air = 0; });
  let maxLvl = 0, landed = false; t0 = Date.now();
  while (Date.now() - t0 < 420000) { const a = await A(); maxLvl = Math.max(maxLvl, a.level);
    const st = await page.evaluate(() => { const s = window.__OF.state.sim; const v = s.vessels[s.active]; return { landed: !!(v.landed || v.caught), exploded: !!v.exploded, air: window.__OF.audio.stats.air || 0 }; });
    if (st.landed || st.exploded) { landed = st; await sleep(2500); break; } await sleep(400); }
  const a = await A();
  res.reentryLanding = { landed, maxAirLayer: +(await page.evaluate(() => window.__OF.audio.stats.air || 0)).toFixed(2), maxRms: +maxLvl.toFixed(3), pk: a.pk, nan: a.nan, ev: a.ev };
  await page.screenshot({ path: OUT + '/' + dev + '-' + id + '-landed.png' });
}
await page.evaluate(() => { window.__OF.state.save.settings.sound = false; window.__OF.audio.applySettings(); });
await sleep(1200);
res.muted = await peak(1000);
await page.evaluate(() => { window.__OF.state.save.settings.sound = true; window.__OF.audio.applySettings(); });
res.net = net; res.errs = errs;
console.log(JSON.stringify(res));
await ctx.close(); await b.close();
