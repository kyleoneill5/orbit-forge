#!/usr/bin/env node
/**
 * ORBIT FORGE end-to-end playtest. Plays the real game in Chromium the way a person would:
 * desktop keyboard + mouse, and an iPhone 17 Pro Max-sized touch screen.
 *
 *   npm run build && npx vite preview --port 4173 &     # or point at the live site
 *   PLAYTEST_URL=https://kyleoneill5.github.io/orbit-forge/ npm run playtest
 *
 * Env:
 *   PLAYTEST_URL      base URL (default http://localhost:4173/orbit-forge/). A cache-busting query is added.
 *   PLAYTEST_OUT      screenshot folder (default ./playtest-shots)
 *   PLAYTEST_DEVICES  comma list: desktop,mobile (default both)
 *   PLAYTEST_PARTS    comma list of sections: unlock,builder,controls,staging,orbit,fleet,secrets,dragon (default all)
 *
 * Every check is printed as PASS/FAIL with a reason; the process exits 1 if any check fails or the page
 * logged a console error.
 */
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.env.PLAYTEST_URL || 'http://localhost:4173/orbit-forge/';
const OUT = process.env.PLAYTEST_OUT || 'playtest-shots';
const DEVICES = (process.env.PLAYTEST_DEVICES || 'desktop,mobile').split(',').map((s) => s.trim());
const PARTS = new Set((process.env.PLAYTEST_PARTS || 'unlock,builder,controls,staging,orbit,fleet,secrets,dragon,saturn,reentry').split(',').map((s) => s.trim()));
fs.mkdirSync(OUT, { recursive: true });

const results = [];
function check(device, area, name, pass, detail = '') {
  results.push({ device, area, name, pass: !!pass, detail });
  console.log((pass ? 'PASS' : 'FAIL') + '  [' + device + '] ' + area + ' / ' + name + (detail ? '  (' + detail + ')' : ''));
  return !!pass;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const bust = (extra = '') => BASE + (BASE.includes('?') ? '&' : '?') + 'pt=' + Date.now() + extra;

const DEVICE_OPTS = {
  desktop: { viewport: { width: 1440, height: 900 } },
  mobile: {
    viewport: { width: 440, height: 956 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1',
  },
};

/** One device session: page, input helpers in the device's own modality, and game-state readers. */
class Player {
  constructor(device, page, cdp) {
    this.device = device; this.page = page; this.cdp = cdp; this.touch = device === 'mobile';
    this.errors = [];
  }
  sel(action) { return '[data-action="' + action + '"]'; }
  async center(selector) {
    const box = await this.page.locator(selector).first().boundingBox();
    if (!box) throw new Error('not visible: ' + selector);
    return { x: box.x + box.width / 2, y: box.y + box.height / 2, box };
  }
  /** Tap on a phone, click with the mouse on desktop. */
  async press(action) {
    const s = this.sel(action);
    await this.page.locator(s).first().waitFor({ state: 'visible', timeout: 8000 });
    if (this.touch) await this.page.locator(s).first().tap();
    else await this.page.locator(s).first().click();
    await this.frames(3);
  }
  async tapSel(selector) {
    await this.page.locator(selector).first().waitFor({ state: 'visible', timeout: 8000 });
    if (this.touch) await this.page.locator(selector).first().tap();
    else await this.page.locator(selector).first().click();
    await sleep(120);
  }
  async touchEvt(type, pts) {
    await this.cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, i) => ({ x: p.x, y: p.y, id: i, radiusX: 6, radiusY: 6, force: 1 })) });
  }
  async down(x, y) { if (this.touch) await this.touchEvt('touchStart', [{ x, y }]); else { await this.page.mouse.move(x, y); await this.page.mouse.down(); } }
  async move(x, y) { if (this.touch) await this.touchEvt('touchMove', [{ x, y }]); else await this.page.mouse.move(x, y); }
  async up() { if (this.touch) await this.touchEvt('touchEnd', []); else await this.page.mouse.up(); }
  async drag(from, to, steps = 12, holdMs = 0) {
    await this.down(from.x, from.y);
    for (let i = 1; i <= steps; i++) { await this.move(from.x + ((to.x - from.x) * i) / steps, from.y + ((to.y - from.y) * i) / steps); await sleep(25); }
    if (holdMs) await sleep(holdMs);
    await this.up();
    await sleep(150);
  }
  /** Press and hold a HUD button (steering) for ms. */
  async hold(action, ms, during) {
    const c = await this.center(this.sel(action));
    await this.down(c.x, c.y);
    await this.frames(4); // the game has seen the press, however slow the frames are
    await sleep(ms * 0.6);
    const mid = during ? await during() : null;
    await sleep(ms * 0.4);
    await this.up();
    return mid;
  }
  /** Hold a key until the game reacts (or timeout): real players hold until they see the change. */
  async keyUntil(code, fn, arg, minMs = 300, timeout = 8000) {
    await this.page.keyboard.down(code);
    await sleep(minMs);
    try { await this.page.waitForFunction(fn, arg, { timeout }); } catch { /* reported by the check */ }
    await this.page.keyboard.up(code);
    await this.frames(3);
  }
  async key(code, ms = 0) {
    if (ms) { await this.page.keyboard.down(code); await sleep(ms); await this.page.keyboard.up(code); } else await this.page.keyboard.press(code);
    await this.frames(3);
  }
  /** Wait for n rendered frames so queued commands reach the simulation. */
  async frames(n = 3) {
    await this.page.evaluate((k) => new Promise((res) => { let i = 0; const f = () => (++i >= k ? res() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
  }
  async shot(name) {
    const file = path.join(OUT, this.device + '-' + name + '.png');
    // CSS-pixel captures: device-pixel captures of a busy canvas take tens of seconds in software GL.
    await this.page.screenshot({ path: file, scale: 'css', timeout: process.env.SHOT_TIMEOUT ? Number(process.env.SHOT_TIMEOUT) : 300000 });
    return file;
  }
  /** Snapshot of the flight in plain numbers. */
  async fs() {
    return this.page.evaluate(() => {
      const OF = window.__OF; const st = OF.state; const s = st.sim;
      if (!s) return { screen: st.screen, none: true };
      const v = s.vessels[s.active]; const body = s.system[v.soi]; const mu = body.mu;
      const r = Math.hypot(v.x, v.y); const sp2 = v.vx * v.vx + v.vy * v.vy;
      const eps = sp2 / 2 - mu / r; const h = v.x * v.vy - v.y * v.vx;
      const e = Math.sqrt(Math.max(0, 1 + (2 * eps * h * h) / (mu * mu)));
      const a = eps < 0 ? -mu / (2 * eps) : Infinity;
      const vr = (v.vx * v.x + v.vy * v.y) / r;
      return {
        screen: st.screen, paused: st.paused, auto: st.auto, recover: st.recover, zoom: st.zoom, pan: { ...st.pan },
        t: s.t, alt: r - body.radius, spd: Math.sqrt(sp2), vr, apo: eps < 0 ? a * (1 + e) - body.radius : Infinity, peri: eps < 0 ? a * (1 - e) - body.radius : -Infinity,
        thr: s.input.throttle, sas: s.input.sas, rcs: s.input.rcs, warp: s.warp, n: s.vessels.length, active: s.active,
        name: v.name, profile: v.profile, id: v.id, ang: v.angle, angVel: v.angVel, stick: v.stickNow || 0, exploded: !!v.exploded, landed: !!v.landed, caught: !!v.caught,
        gim: Math.max(0, ...v.parts.map((p) => Math.abs(p.gimNow || 0))),
        lit: v.parts.filter((p) => !p.gone && (p.thrNow || 0) > 0.01).map((p) => p.defId),
        notes: s.notes.map((n) => n.text), landings: s.log.landings.length, catches: s.log.catches.length,
        sail: !!v.sail, hook: v.hook ? { spin: v.hook.spin, released: v.hook.released } : null,
        others: s.vessels.map((o, i) => ({ i, id: o.id, name: o.name, landed: !!o.landed, caught: !!o.caught, exploded: !!o.exploded, auto: !!o.autoInput, x: o.x, y: o.y, alt: Math.hypot(o.x, o.y) - s.system[o.soi].radius })),
      };
    });
  }
  async waitFor(fn, arg, timeout = 15000) {
    try { await this.page.waitForFunction(fn, arg, { timeout, polling: 200 }); return true; } catch { return false; }
  }
}

async function openSession(browser, device, query = '') {
  const ctx = await browser.newContext(DEVICE_OPTS[device]);
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  const p = new Player(device, page, cdp);
  page.on('console', (m) => { if (m.type() === 'error') p.errors.push(m.text()); });
  page.on('pageerror', (e) => p.errors.push('pageerror: ' + e.message));
  await page.goto(bust(query), { waitUntil: 'load' });
  await page.waitForFunction(() => !!window.__OF, null, { timeout: 20000 });
  await sleep(600);
  return { ctx, page, p };
}

async function toBuilder(p) {
  const st = await p.page.evaluate(() => window.__OF.state.screen);
  if (st !== 'builder') { await p.page.evaluate(() => window.__OF.showTitle()); await sleep(200); await p.press('sandbox'); }
  await p.waitFor(() => window.__OF.state.screen === 'builder');
}
async function pickRocket(p, id) {
  await toBuilder(p);
  await p.press('rockets');
  await p.tapSel('[data-blueprint="' + id + '"]');
  return p.waitFor((id2) => window.__OF.state.screen === 'builder' && window.__OF.state.buildSource === id2, id, 5000);
}
async function launchFromBuilder(p) {
  await p.press('launch');
  return p.waitFor(() => window.__OF.state.screen === 'flight' && !!window.__OF.state.sim, null, 8000);
}

// ——————————————————— Sections ———————————————————

async function sectionUnlock(browser, device) {
  // Settings code path, fresh storage.
  {
    const { ctx, p } = await openSession(browser, device);
    await p.press('settings');
    const input = p.page.locator('[data-field="code"]');
    if (p.touch) await input.tap(); else await input.click();
    await input.fill('neill5');
    await p.press('enter-code');
    const sec = await p.page.evaluate(() => window.__OF.state.save.secrets);
    check(device, 'unlock', 'NEILL5 typed in Settings unlocks all five', ['nova', 'leviathan', 'helios', 'phantom', 'hook'].every((k) => sec[k] && sec[k] !== 'locked'), JSON.stringify(sec));
    p.errors.length && check(device, 'unlock', 'no console errors (settings)', false, p.errors.join(' | '));
    await ctx.close();
  }
  // URL path.
  const { ctx, p } = await openSession(browser, device, '&owner=NEILL5');
  const sec = await p.page.evaluate(() => window.__OF.state.save.secrets);
  check(device, 'unlock', '?owner=NEILL5 unlocks all five', ['nova', 'leviathan', 'helios', 'phantom', 'hook'].every((k) => sec[k] && sec[k] !== 'locked'), JSON.stringify(sec));
  await p.press('hangar');
  const open = await p.page.locator('[data-secret]:not(.locked)').count();
  check(device, 'unlock', 'Secret Hangar lists five open hulls', open === 5, open + ' open');
  await p.shot('hangar');
  check(device, 'unlock', 'no console errors', p.errors.length === 0, p.errors.join(' | '));
  await ctx.close();
}

async function sectionBuilder(browser, device) {
  const { ctx, p } = await openSession(browser, device, '&owner=NEILL5');
  await p.press('sandbox');
  check(device, 'builder', 'Launch opens the builder', await p.waitFor(() => window.__OF.state.screen === 'builder'));
  await p.shot('builder');
  // Rocket picker: every fleet preset and every secret loads and sits on the pad.
  for (const id of ['aether', 'aether-crew', 'heavy', 'colossus', 'nova', 'leviathan', 'helios', 'phantom', 'hook']) {
    const ok = await pickRocket(p, id);
    const parts = await p.page.evaluate(() => window.__OF.state.build.parts.length);
    check(device, 'picker', 'picker loads ' + id, ok && parts > 0, parts + ' parts');
    if (['aether', 'aether-crew', 'heavy', 'colossus'].includes(id)) {
      const flew = await launchFromBuilder(p);
      await sleep(1200);
      const f = await p.fs();
      check(device, 'picker', id + ' stands on the pad', flew && !f.exploded && f.spd < 1, 'alt ' + f.alt.toFixed(1));
      await p.shot('pad-' + id);
      await p.press('pause');
      await p.press('to-builder');
    }
  }
  // Drag a part from the tray and snap it to a node.
  await pickRocket(p, 'aether');
  await p.press('cat-aero');
  const chip = p.page.locator('.chip').first();
  const chipId = await chip.getAttribute('data-part');
  const before = await p.page.evaluate(() => window.__OF.state.build.parts.length);
  const cb = await chip.boundingBox();
  const from = { x: cb.x + cb.width / 2, y: cb.y + cb.height / 2 };
  await p.down(from.x, from.y);
  await p.move(from.x, from.y - 30);
  await sleep(100);
  const target = await p.page.evaluate(() => {
    const st = window.__OF.state; const r = window.__OF.renderer;
    const nodes = (st.drag?.nodes || []).filter((n) => n.kind === 'radial');
    const n = nodes.sort((a, b) => a.y - b.y)[0] || st.drag?.nodes?.[0];
    return n ? r.projectCss(n.x, n.y) : null;
  });
  let snapped = false;
  if (target) {
    for (let i = 1; i <= 14; i++) { await p.move(from.x + ((target.x + 4 - from.x) * i) / 14, from.y - 30 + ((target.y - from.y + 30) * i) / 14); await sleep(30); }
    await sleep(200);
    snapped = await p.page.evaluate(() => !!(window.__OF.state.drag && window.__OF.state.drag.snap && window.__OF.state.drag.ghost));
    await p.shot('builder-snap');
  }
  await p.up();
  await sleep(300);
  const after = await p.page.evaluate(() => window.__OF.state.build.parts.length);
  check(device, 'builder', 'drag ' + chipId + ' shows a snap ghost on a node', snapped, target ? 'node at ' + Math.round(target.x) + ',' + Math.round(target.y) : 'no node');
  check(device, 'builder', 'drop attaches it (with symmetry)', after > before, before + ' -> ' + after);
  // Tap the new part on the canvas to select it, rotate, flip, delete, undo.
  const newest = await p.page.evaluate(() => { const b = window.__OF.state.build; const q = b.parts[b.parts.length - 1]; return { uid: q.uid, ...window.__OF.renderer.projectCss(q.wx, q.wy) }; });
  if (p.touch) await p.page.touchscreen.tap(newest.x, newest.y); else await p.page.mouse.click(newest.x, newest.y);
  await sleep(250);
  const selUid = await p.page.evaluate(() => window.__OF.state.selected);
  check(device, 'builder', 'tap a placed part selects it', selUid != null, 'selected ' + selUid);
  if (selUid != null) {
    const rot0 = await p.page.evaluate((u) => { const q = window.__OF.state.build.parts.find((x) => x.uid === u); return (q.lrot || 0) + (q.arot || 0); }, selUid);
    await p.press('rotate');
    const rot1 = await p.page.evaluate((u) => { const q = window.__OF.state.build.parts.find((x) => x.uid === u); return (q.lrot || 0) + (q.arot || 0); }, selUid);
    check(device, 'builder', 'Rotate turns the part', Math.abs(rot1 - rot0) > 0.5, rot0.toFixed(2) + ' -> ' + rot1.toFixed(2));
    await p.press('flip');
    const fl = await p.page.evaluate((u) => window.__OF.state.build.parts.find((x) => x.uid === u).flip, selUid);
    check(device, 'builder', 'Flip mirrors the part', fl === -1, 'flip ' + fl);
    const n0 = await p.page.evaluate(() => window.__OF.state.build.parts.length);
    await p.press('delete');
    const n1 = await p.page.evaluate(() => window.__OF.state.build.parts.length);
    check(device, 'builder', 'Delete removes it', n1 < n0, n0 + ' -> ' + n1);
    await p.press('undo');
    const n2 = await p.page.evaluate(() => window.__OF.state.build.parts.length);
    check(device, 'builder', 'Undo brings it back', n2 === n0, n1 + ' -> ' + n2);
  }
  // Tap-to-add (no drag) for people who do not want to drag.
  await p.press('cat-engines');
  const e0 = await p.page.evaluate(() => window.__OF.state.build.parts.length);
  await p.tapSel('.chip');
  const e1 = await p.page.evaluate(() => window.__OF.state.build.parts.length);
  check(device, 'builder', 'tap a tray part auto-attaches or explains', e1 >= e0, e0 + ' -> ' + e1);
  if (e1 > e0) await p.press('undo');
  // Save a design and load it back from the picker.
  await p.press('save-design');
  await p.press('rockets');
  const has = await p.page.locator('[data-design="0"]').count();
  if (has) await p.tapSel('[data-design="0"]');
  const nm = await p.page.evaluate(() => window.__OF.state.build.name);
  check(device, 'builder', 'Save, then load the saved design from the picker', has === 1 && !!nm, nm);
  // Zoom the hangar.
  const bz0 = await p.page.evaluate(() => window.__OF.state.buildZoom || 1);
  if (!p.touch) { await p.page.mouse.move(700, 400); await p.page.mouse.wheel(0, -400); await sleep(200); }
  else {
    await p.touchEvt('touchStart', [{ x: 200, y: 400 }, { x: 240, y: 440 }]);
    for (let i = 1; i <= 8; i++) { await p.touchEvt('touchMove', [{ x: 200 - i * 10, y: 400 - i * 10 }, { x: 240 + i * 10, y: 440 + i * 10 }]); await sleep(30); }
    await p.touchEvt('touchEnd', []);
    await sleep(200);
  }
  const bz1 = await p.page.evaluate(() => window.__OF.state.buildZoom || 1);
  check(device, 'builder', (p.touch ? 'pinch' : 'wheel') + ' zooms the hangar', Math.abs(bz1 - bz0) > 0.05, bz0.toFixed(2) + ' -> ' + bz1.toFixed(2));
  check(device, 'builder', 'no console errors', p.errors.length === 0, p.errors.join(' | '));
  await ctx.close();
}

async function sectionControls(browser, device) {
  const { ctx, p } = await openSession(browser, device);
  await p.press('sandbox');
  await pickRocket(p, 'aether');
  check(device, 'controls', 'Launch button starts the flight', await launchFromBuilder(p));
  await sleep(500);
  await p.shot('hud');
  let f = await p.fs();
  // Throttle.
  if (p.touch) {
    const c = await p.center('[data-control="throttle"]');
    await p.drag({ x: c.x, y: c.box.y + c.box.height - 4 }, { x: c.x, y: c.box.y + c.box.height * 0.45 }, 10);
    f = await p.fs();
    check(device, 'controls', 'throttle slider drag up', f.thr > 0.4 && f.thr < 0.75, 'thr ' + f.thr.toFixed(2));
    await p.drag({ x: c.x, y: c.box.y + c.box.height * 0.45 }, { x: c.x, y: c.box.y + c.box.height * 0.8 }, 8);
    const f2 = await p.fs();
    check(device, 'controls', 'throttle slider drag down', f2.thr < f.thr, f.thr.toFixed(2) + ' -> ' + f2.thr.toFixed(2));
  } else {
    await p.keyUntil('KeyW', () => window.__OF.state.sim.input.throttle >= 0.3, null, 600);
    f = await p.fs();
    check(device, 'controls', 'throttle up (W held)', f.thr >= 0.2, 'thr ' + f.thr.toFixed(2));
    await p.keyUntil('ShiftLeft', (t0) => window.__OF.state.sim.input.throttle > t0 + 0.08, f.thr, 300);
    const fS = await p.fs();
    check(device, 'controls', 'throttle up (Shift held)', fS.thr > f.thr, f.thr.toFixed(2) + ' -> ' + fS.thr.toFixed(2));
    await p.keyUntil('KeyS', (t0) => window.__OF.state.sim.input.throttle < t0 - 0.08, fS.thr, 300);
    const f2 = await p.fs();
    check(device, 'controls', 'throttle down (S held)', f2.thr < fS.thr, fS.thr.toFixed(2) + ' -> ' + f2.thr.toFixed(2));
    await p.key('KeyZ'); f = await p.fs();
    check(device, 'controls', 'full throttle (Z)', f.thr === 1);
    await p.key('KeyX'); f = await p.fs();
    check(device, 'controls', 'cut throttle (X)', f.thr === 0);
    // Throttle slider with the mouse too.
    const c = await p.center('[data-control="throttle"]');
    await p.drag({ x: c.x, y: c.box.y + c.box.height - 4 }, { x: c.x, y: c.box.y + c.box.height * 0.5 }, 8);
    f = await p.fs();
    check(device, 'controls', 'throttle slider drag (mouse)', f.thr > 0.35 && f.thr < 0.7, 'thr ' + f.thr.toFixed(2));
  }
  await p.press('throttle-cut'); f = await p.fs();
  check(device, 'controls', 'Cut button', f.thr === 0);
  await p.press('throttle-max'); f = await p.fs();
  check(device, 'controls', 'Max button', f.thr === 1);
  // Liftoff.
  const lift0 = await p.fs();
  await p.waitFor((a0) => { const s = window.__OF.state.sim; const v = s.vessels[s.active]; return Math.hypot(v.x, v.y) - 400000 > a0 + 60; }, lift0.alt, 120000);
  const lift1 = await p.fs();
  check(device, 'controls', 'liftoff: altitude and speed rise', lift1.alt > lift0.alt + 10 && lift1.spd > 5, 'alt ' + lift0.alt.toFixed(0) + ' -> ' + lift1.alt.toFixed(0) + ', spd ' + lift1.spd.toFixed(0));
  await p.shot('liftoff');
  // Plume shot: engines in the upper third of the frame so the whole exhaust column, steam and dust show.
  const frameEngines = (zoom, below) => p.page.evaluate(([z, b]) => {
    const st = window.__OF.state; const v = st.sim.vessels[st.sim.active];
    const ys = v.parts.filter((q) => !q.gone).map((q) => q.oy);
    const h = Math.max(...ys) - Math.min(...ys);
    st.zoom = z; st.pan = { x: 0, y: -(h * 0.5) - b };
  }, [zoom, below]);
  await p.page.evaluate(() => { const st = window.__OF.state; const v = st.sim.vessels[st.sim.active]; const ys = v.parts.filter((q) => !q.gone).map((q) => q.oy); const h = Math.max(...ys) - Math.min(...ys); st.zoom = 1.6; st.pan = { x: 0, y: -h * 0.3 }; });
  await p.frames(4); await sleep(400);
  await p.shot('liftoff-plume');
  await frameEngines(0.32, 3);
  await p.frames(4); await sleep(400);
  await p.shot('liftoff-closeup-engines');
  await p.page.evaluate(() => { window.__OF.state.zoom = 1; window.__OF.state.pan = { x: 0, y: 0 }; });
  // Steering both ways, with gimbal.
  const settle = () => p.waitFor(() => { const s = window.__OF.state.sim; return Math.abs(s.vessels[s.active].angVel || 0) < 0.003; }, null, 30000);
  for (const [dir, sign] of [['left', 1], ['right', -1]]) {
    await settle(); // let SAS stop the previous rotation first
    const a0 = (await p.fs()).ang;
    let mid;
    if (p.touch) mid = await p.hold('steer-' + dir, 900, () => p.fs());
    else { await p.page.keyboard.down(dir === 'left' ? 'KeyA' : 'KeyD'); await p.frames(4); await sleep(550); mid = await p.fs(); await sleep(350); await p.page.keyboard.up(dir === 'left' ? 'KeyA' : 'KeyD'); }
    const a1 = (await p.fs()).ang;
    check(device, 'controls', 'steer ' + dir + (p.touch ? ' (hold button)' : ' (' + (dir === 'left' ? 'A' : 'D') + ' held)'), Math.sign(mid.stick) === sign && (mid.angVel * sign > 0.005 || (a1 - a0) * sign > 0.002) && mid.gim > 0.001, 'stick ' + mid.stick.toFixed(2) + ' angVel ' + mid.angVel.toFixed(3) + ' dAng ' + (a1 - a0).toFixed(3) + ' gimbal ' + (mid.gim * 57.3).toFixed(1) + 'deg');
  }
  if (!p.touch) {
    // Arrow keys and the on-screen steer buttons with the mouse.
    await settle();
    const mid = await p.hold('steer-left', 900, () => p.fs());
    check(device, 'controls', 'steer left (mouse on button)', mid.stick > 0 && mid.angVel > 0.005, 'stick ' + mid.stick.toFixed(2) + ' angVel ' + mid.angVel.toFixed(3));
    await settle();
    await p.page.keyboard.down('ArrowRight'); await p.frames(4); await sleep(400); const mr = await p.fs(); await p.page.keyboard.up('ArrowRight');
    check(device, 'controls', 'steer right (arrow key)', mr.stick < 0 && mr.angVel < -0.005, 'stick ' + mr.stick.toFixed(2) + ' angVel ' + mr.angVel.toFixed(3));
    // A quick tap between two frames must still register.
    await settle();
    const tap0 = (await p.fs()).ang;
    const tapMax = await p.page.evaluate(() => new Promise((res) => {
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyA' }));
      window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyA' }));
      let n = 0; let best = 0; let stick = 0;
      const f = () => { const s = window.__OF.state.sim; const v = s.vessels[s.active]; best = Math.max(best, v.angVel || 0); stick = Math.max(stick, s.input.stickX || 0); if (++n >= 8) res({ best, stick }); else requestAnimationFrame(f); };
      requestAnimationFrame(f);
    }));
    void tap0;
    check(device, 'controls', 'one-frame key tap is not lost', tapMax.stick > 0 && tapMax.best > 0.0002, 'stick ' + tapMax.stick + ' peak angVel ' + tapMax.best.toFixed(4));
  }
  // SAS cycles, RCS toggles.
  const s0 = (await p.fs()).sas;
  await p.press('sas');
  const s1 = (await p.fs()).sas;
  check(device, 'controls', 'SAS button cycles mode', s1 !== s0, s0 + ' -> ' + s1);
  if (!p.touch) { await p.key('KeyT'); const s2 = (await p.fs()).sas; check(device, 'controls', 'SAS key (T)', s2 !== s1, s1 + ' -> ' + s2); }
  const r0 = (await p.fs()).rcs;
  await p.press('rcs');
  const r1 = (await p.fs()).rcs;
  check(device, 'controls', 'RCS button toggles', r1 !== r0, r0 + ' -> ' + r1);
  if (!p.touch) { await p.key('KeyR'); const r2 = (await p.fs()).rcs; check(device, 'controls', 'RCS key (R)', r2 !== r1); }
  // Map view.
  await p.press('map');
  f = await p.fs();
  check(device, 'controls', 'Map opens', f.screen === 'map');
  await sleep(600);
  await p.shot('map-ascent');
  if (!p.touch) { await p.key('KeyM'); f = await p.fs(); check(device, 'controls', 'Map closes (M)', f.screen === 'flight'); }
  else { await p.press('map'); f = await p.fs(); check(device, 'controls', 'Map closes', f.screen === 'flight'); }
  // Time warp.
  await p.press('warp-up');
  f = await p.fs();
  check(device, 'controls', 'warp up', f.warp === 2, f.warp + 'x');
  await p.press('warp-down');
  f = await p.fs();
  check(device, 'controls', 'warp down', f.warp === 1, f.warp + 'x');
  if (!p.touch) { await p.key('Period'); const w = (await p.fs()).warp; await p.key('Comma'); const w2 = (await p.fs()).warp; check(device, 'controls', 'warp keys (. and ,)', w === 2 && w2 === 1, w + ' then ' + w2); }
  // Camera: zoom and pan.
  const z0 = (await p.fs()).zoom;
  await p.press('zoom-in');
  const z1 = (await p.fs()).zoom;
  await p.press('zoom-out');
  const z2 = (await p.fs()).zoom;
  check(device, 'controls', 'zoom buttons', z1 < z0 && z2 > z1, z0.toFixed(2) + ' -> ' + z1.toFixed(2) + ' -> ' + z2.toFixed(2));
  const vp = p.page.viewportSize();
  if (p.touch) {
    await p.touchEvt('touchStart', [{ x: 180, y: 420 }, { x: 260, y: 500 }]);
    for (let i = 1; i <= 8; i++) { await p.touchEvt('touchMove', [{ x: 180 + i * 6, y: 420 + i * 6 }, { x: 260 - i * 6, y: 500 - i * 6 }]); await sleep(30); }
    await p.touchEvt('touchEnd', []);
    await sleep(200);
    const z3 = (await p.fs()).zoom;
    check(device, 'controls', 'pinch zoom', Math.abs(z3 - z2) > 0.02, z2.toFixed(2) + ' -> ' + z3.toFixed(2));
  } else {
    await p.page.mouse.move(vp.width / 2, vp.height / 2);
    await p.page.mouse.wheel(0, 300);
    await sleep(200);
    const z3 = (await p.fs()).zoom;
    check(device, 'controls', 'mouse wheel zoom', z3 > z2, z2.toFixed(2) + ' -> ' + z3.toFixed(2));
  }
  const pan0 = (await p.fs()).pan;
  await p.drag({ x: vp.width * 0.5, y: vp.height * 0.42 }, { x: vp.width * 0.5 + 60, y: vp.height * 0.42 + 70 }, 8);
  const pan1 = (await p.fs()).pan;
  check(device, 'controls', 'drag pans the camera', Math.hypot(pan1.x - pan0.x, pan1.y - pan0.y) > 0.5, JSON.stringify(pan1));
  if (!p.touch) { await p.key('KeyC'); const pc = (await p.fs()).pan; check(device, 'controls', 'C recentres the camera', pc.x === 0 && pc.y === 0); }
  else { await p.page.evaluate(() => { window.__OF.state.pan = { x: 0, y: 0 }; window.__OF.state.zoom = 1; }); }
  // Pause, settings from pause, resume.
  await p.press('pause');
  f = await p.fs();
  const t0 = f.t;
  await sleep(700);
  const t1 = (await p.fs()).t;
  check(device, 'controls', 'Pause stops the clock', f.paused && t1 === t0 && (await p.page.locator('[data-overlay="pause"]').count()) === 1);
  await p.shot('pause');
  await p.press('pause-settings');
  const real0 = await p.page.evaluate(() => !!window.__OF.state.save.settings.realistic);
  await p.press('toggle-realistic');
  const real1 = await p.page.evaluate(() => !!window.__OF.state.save.settings.realistic);
  check(device, 'controls', 'Settings opens from pause and toggles', real1 !== real0, real0 + ' -> ' + real1);
  await p.press('toggle-realistic');
  await p.press('back');
  f = await p.fs();
  check(device, 'controls', 'back from Settings returns to the flight', f.screen === 'flight');
  if (!p.touch) {
    await p.key('KeyP');
    const pp = (await p.fs()).paused;
    await p.key('KeyP');
    const pr = (await p.fs()).paused;
    check(device, 'controls', 'P pauses and resumes', pp && !pr);
  }
  // Legs, engines preset, stage button exist and respond.
  const g0 = await p.page.evaluate(() => { const s = window.__OF.state.sim; return !!s.vessels[s.active].gear; });
  await p.press('gear');
  const g1 = await p.page.evaluate(() => { const s = window.__OF.state.sim; return !!s.vessels[s.active].gear; });
  check(device, 'controls', 'Legs button', g1 !== g0);
  await p.press('gear');
  check(device, 'controls', 'no console errors', p.errors.length === 0, p.errors.join(' | '));
  await ctx.close();
}

async function sectionStaging(browser, device) {
  const { ctx, p } = await openSession(browser, device);
  await p.press('sandbox');
  await pickRocket(p, 'aether');
  await launchFromBuilder(p);
  await p.press('throttle-max');
  // Stage 2.5 km above the pad (the site sits on high ground, so measure from where we started).
  await p.waitFor(() => { const s = window.__OF.state.sim; const v = s.vessels[s.active]; return Math.hypot(v.x, v.y) - 400000 > (v.alt0 || 0) + 2500; }, null, 240000);
  const f0 = await p.fs();
  if (p.touch) await p.press('stage'); else await p.key('Space');
  await sleep(300);
  const f1 = await p.fs();
  check(device, 'staging', (p.touch ? 'Stage button' : 'Space') + ' separates the booster', f1.n === f0.n + 1, f0.n + ' -> ' + f1.n + ' craft');
  await p.page.evaluate(() => { window.__OF.state.zoom = 1.6; });
  await sleep(250);
  await p.shot('staging-separation');
  const gap = await p.page.evaluate(() => { const s = window.__OF.state.sim; const a = s.vessels[s.active]; const b = s.vessels[s.vessels.length - 1]; return Math.hypot(a.x - b.x, a.y - b.y); });
  // Wait on simulated time, not wall time: headless frame rates vary a lot under load.
  const tSep = await p.page.evaluate(() => window.__OF.state.sim.t);
  await p.waitFor((t0) => window.__OF.state.sim.t > t0 + 3.5, tSep, 30000);
  const gap2 = await p.page.evaluate(() => { const s = window.__OF.state.sim; const a = s.vessels[s.active]; const b = s.vessels[s.vessels.length - 1]; return Math.hypot(a.x - b.x, a.y - b.y); });
  const f2 = await p.fs();
  check(device, 'staging', 'spent stage falls away (gap grows)', gap2 > gap + 3, gap.toFixed(1) + ' m -> ' + gap2.toFixed(1) + ' m');
  check(device, 'staging', 'upper-stage engine lights after separation', f2.lit.length > 0, f2.lit.join(','));
  await p.shot('staging-ignition');
  const boost = await p.page.evaluate(() => { const s = window.__OF.state.sim; const b = s.vessels[s.vessels.length - 1]; return { auto: !!b.autoInput, tgt: b.recTgt && b.recTgt.kind }; });
  check(device, 'staging', 'booster gets its own flight computer for the return', boost.auto, JSON.stringify(boost));
  // Switching craft must never cut the upper stage's engines, autopilot or not.
  const upperState = () => p.page.evaluate(() => { const s = window.__OF.state.sim; const u = s.vessels[0]; return { t: s.t, thr: s.active === 0 ? s.input.throttle : (u.autoInput ? u.autoInput.throttle : 0), lit: u.parts.reduce((a, q) => a + (q.gone ? 0 : q.thrNow || 0), 0), spd: Math.hypot(u.vx, u.vy), active: s.active }; });
  const u0 = await upperState();
  await p.press('switch');
  const tSw = await p.page.evaluate(() => window.__OF.state.sim.t);
  await p.waitFor((t0) => window.__OF.state.sim.t > t0 + 3, tSw, 60000);
  const u1 = await upperState();
  check(device, 'staging', 'upper stage keeps burning while you fly the booster (manual throttle)', u1.active !== 0 && u1.thr > 0.5 && u1.lit > 0.3,
    'thr ' + u1.thr.toFixed(2) + ', engines ' + u1.lit.toFixed(2) + ', speed ' + u0.spd.toFixed(0) + ' -> ' + u1.spd.toFixed(0) + ' m/s');
  await p.press('switch');
  await p.frames(4);
  const u2 = await upperState();
  check(device, 'staging', 'switching back keeps the upper stage throttle and plume', u2.active === 0 && u2.thr > 0.5 && u2.lit > 0.3, 'thr ' + u2.thr.toFixed(2) + ', engines ' + u2.lit.toFixed(2));
  // Hand the upper stage to the autopilot (as a player would), then fly the booster.
  await p.press('auto');
  await sleep(300);
  await p.press('switch');
  const fb = await p.fs();
  check(device, 'staging', 'Switch craft moves control to the booster', /stage/i.test(fb.name) && fb.recover, fb.name + ' recover ' + fb.recover);
  {
    const a0 = await upperState();
    await p.waitFor((t0) => window.__OF.state.sim.t > t0 + 3, a0.t, 60000);
    const a1 = await upperState();
    check(device, 'staging', 'upper stage keeps burning on autopilot while you fly the booster', a1.thr > 0.05 && a1.lit > 0.05, 'thr ' + a1.thr.toFixed(2) + ', speed ' + a0.spd.toFixed(0) + ' -> ' + a1.spd.toFixed(0) + ' m/s');
  }
  await p.page.evaluate(() => { window.__OF.state.zoom = 1; });
  // Let the flight computer bring it home (player can take over any time with throttle/steer).
  for (let i = 0; i < 6; i++) await p.press('warp-up');
  const home = await p.waitFor(() => { const s = window.__OF.state.sim; const v = s.vessels[s.active]; return v.landed || v.exploded || v.caught; }, null, 420000);
  const fl = await p.fs();
  const bl = await p.page.evaluate(() => { const s = window.__OF.state.sim; const v = s.vessels[s.active]; const l = s.log.landings.filter((x) => x.name === v.name).pop(); return l ? { kind: l.kind, speed: l.speed } : null; });
  check(device, 'staging', 'booster flies back and lands softly on the pad or Of Course I Still Love You', home && fl.landed && !fl.exploded && bl && /pad|barge/.test(bl.kind) && bl.speed < 3,
    JSON.stringify(bl) + ' / ' + fl.notes.slice(-3).join(' / '));
  const lost = await p.page.evaluate(() => window.__OF.state.sim.vessels.filter((x) => x.exploded).map((x) => x.name + ' @' + (x.maxAlt | 0) + 'm max, t' + (window.__OF.state.sim.t | 0)));
  check(device, 'staging', 'no hard landings or crashes', !lost.length && !fl.notes.some((n) => /hard landing|lost at sea|destroyed|crash/i.test(n)), fl.notes.filter((n) => /hard|lost|destroy|crash/i.test(n)).join(' / ') + ' ' + lost.join('; '));
  await p.page.evaluate(() => { window.__OF.state.zoom = 2.2; });
  await sleep(1500);
  await p.shot('booster-landed');
  check(device, 'staging', 'no console errors', p.errors.length === 0, p.errors.join(' | '));
  await ctx.close();
}

/** Autopilot flight to orbit, following the booster down on the way. */
const upperOf = (p) => p.page.evaluate(() => { const s = window.__OF.state.sim; const u = s.vessels[0]; return { t: s.t, thr: s.active === 0 ? s.input.throttle : (u.autoInput ? u.autoInput.throttle : 0), lit: u.parts.reduce((a, q) => a + (q.gone ? 0 : q.thrNow || 0), 0), spd: Math.hypot(u.vx, u.vy), active: s.active }; });
async function flyToOrbit(p, device, id, area, opts = {}) {
  await pickRocket(p, id);
  await launchFromBuilder(p);
  await p.press('auto');
  for (let i = 0; i < 3; i++) await p.press('warp-up');
  const samples = [];
  let staged = false; let followed = false; let midShot = false; let vacShot = false;
  const deadline = Date.now() + (opts.budgetMs || 900000);
  let last = await p.fs();
  const n0 = last.n;
  while (Date.now() < deadline) {
    await sleep(1000);
    const f = await p.fs();
    if (f.none) break;
    samples.push({ t: f.t, alt: f.alt, spd: f.spd });
    if (process.env.PLAYTEST_TRACE) console.log('trace', id, f.t.toFixed(0), 'alt', (f.alt / 1000).toFixed(1), 'Ap', (f.apo / 1000).toFixed(0), 'Pe', (f.peri / 1000).toFixed(0), 'thr', f.thr.toFixed(2), 'warp', f.warp, 'auto', f.auto, 'act', f.name, 'lit', f.lit.join('+'));
    if (!midShot && f.alt > 12000 && !staged) {
      midShot = true;
      await p.page.evaluate(() => { window.__OF.state.zoom = 0.5; });
      await sleep(300);
      await p.shot(id + '-mid-ascent-plume');
      await p.page.evaluate(() => { window.__OF.state.zoom = 1; });
    }
    if (!staged && f.n > n0) {
      staged = true;
      await p.page.evaluate(() => { window.__OF.state.zoom = 1.8; });
      await sleep(200);
      await p.shot(id + '-staging');
      await p.page.evaluate(() => { window.__OF.state.zoom = 1; });
      if (opts.follow) {
        await sleep(1500);
        // 1) Autopilot off, engines still burning by hand: switching away must not cut them, and the stage keeps speeding up.
        await p.press('auto');
        const m0 = await upperOf(p);
        await p.press('switch');
        await p.waitFor((t0) => window.__OF.state.sim.t > t0 + 4, m0.t, 60000);
        const m1 = await upperOf(p);
        check(device, area, id + ': upper stage keeps burning and speeding up while you fly the booster (autopilot off)', m1.active !== 0 && m1.thr > 0.3 && m1.lit > 0.3 && m1.spd > m0.spd + 5,
          'thr ' + m1.thr.toFixed(2) + ', engines ' + m1.lit.toFixed(2) + ', speed ' + m0.spd.toFixed(0) + ' -> ' + m1.spd.toFixed(0) + ' m/s');
        // Cycle back to the upper stage (with side boosters there are several craft in the rotation).
        for (let k = 0; k < 6; k++) {
          await p.press('switch');
          await p.frames(4);
          if ((await upperOf(p)).active === 0) break;
        }
        const m2 = await upperOf(p);
        check(device, area, id + ': switching back to the upper stage keeps its throttle and plume', m2.active === 0 && m2.thr > 0.3 && m2.lit > 0.3, 'thr ' + m2.thr.toFixed(2) + ', engines ' + m2.lit.toFixed(2));
        await p.press('auto');
        // 2) Autopilot on: same, the stage flies itself while you fly the booster.
        const a0 = await upperOf(p);
        await p.press('switch');
        await p.waitFor((t0) => window.__OF.state.sim.t > t0 + 4, a0.t, 60000);
        const a1 = await upperOf(p);
        check(device, area, id + ': upper stage keeps burning and speeding up on autopilot while you fly the booster', a1.active !== 0 && a1.thr > 0.05 && a1.lit > 0.05 && a1.spd > a0.spd + 5,
          'thr ' + a1.thr.toFixed(2) + ', speed ' + a0.spd.toFixed(0) + ' -> ' + a1.spd.toFixed(0) + ' m/s');
        const fb = await p.fs();
        followed = /stage/i.test(fb.name);
        const done = await p.waitFor(() => { const s = window.__OF.state.sim; const v = s.vessels[s.active]; if (Math.hypot(v.x, v.y) - 400000 < 1800 && !window.__shotLow) { window.__shotLow = 1; } return v.landed || v.exploded || v.caught; }, null, 600000);
        const fl = await p.fs();
        await p.page.evaluate(() => { window.__OF.state.zoom = 2; });
        await sleep(1200);
        await p.shot(id + '-booster-' + (fl.caught ? 'caught' : 'landed'));
        await p.page.evaluate(() => { window.__OF.state.zoom = 1; });
        check(device, area, id + ' booster recovered (' + (fl.caught ? 'tower catch' : 'landing') + ')', done && (fl.landed || fl.caught) && !fl.exploded && !fl.notes.some((n) => /hard landing|lost at sea/i.test(n)), fl.notes.slice(-4).join(' / '));
        // Back to the upper stage, which kept flying itself.
        if (await p.page.locator('.ended').count()) await p.press('switch-after');
        for (let k = 0; k < 4; k++) {
          if (await p.page.locator('.ended').count()) break;
          await p.press('switch');
          const fu = await p.fs();
          if (fu.auto || !/stage/i.test(fu.name)) break;
        }
        for (let i = 0; i < 4; i++) await p.press('warp-up');
      }
    }
    if (staged && !vacShot && f.alt > 95000 && f.lit.length) {
      vacShot = true;
      await p.page.evaluate(() => { window.__OF.state.zoom = 0.6; });
      await sleep(300);
      await p.shot(id + '-vacuum-plume');
      await p.page.evaluate(() => { window.__OF.state.zoom = 1; });
    }
    if (f.peri > 100000 && !f.auto) break;
    if (f.exploded) break;
    // Keep warping on the coast once the air is behind us.
    if (f.alt > 95000 && f.warp < 50 && !f.lit.length) await p.press('warp-up');
    last = f;
  }
  const f = await p.fs();
  const early = samples.filter((s) => s.t < 90);
  const rising = early.length > 4 && early[early.length - 1].alt > early[0].alt + 5000 && early[early.length - 1].spd > early[0].spd + 200;
  check(device, area, id + ': altitude and speed rise through ascent', rising, early.length ? 'alt ' + (early[0].alt / 1000).toFixed(1) + '->' + (early[early.length - 1].alt / 1000).toFixed(1) + ' km, spd ' + early[0].spd.toFixed(0) + '->' + early[early.length - 1].spd.toFixed(0) : 'no samples');
  check(device, area, id + ': stages in flight', staged, f.notes.filter((n) => /stag/i.test(n)).join(','));
  check(device, area, id + ': reaches a stable orbit', f.peri > 100000 && !f.exploded, 'Ap ' + (f.apo / 1000).toFixed(0) + ' km, Pe ' + (f.peri / 1000).toFixed(0) + ' km');
  await p.page.evaluate(() => { window.__OF.state.zoom = 1; });
  await sleep(400);
  await p.shot(id + '-orbit');
  await p.press('map');
  await sleep(700);
  await p.shot(id + '-orbit-map');
  await p.press('map');
  return { f, followed };
}

async function sectionOrbit(browser, device) {
  const { ctx, p } = await openSession(browser, device);
  await p.press('sandbox');
  await flyToOrbit(p, device, 'aether', 'orbit', { follow: true });
  const land = await p.page.evaluate(() => window.__OF.state.sim.log.landings.map((l) => l.kind));
  check(device, 'orbit', 'drone-ship landing logged', land.includes('barge'), land.join(','));
  check(device, 'orbit', 'no console errors', p.errors.length === 0, p.errors.join(' | '));
  await ctx.close();
}

async function sectionFleet(browser, device) {
  for (const id of ['heavy', 'colossus']) {
    const { ctx, p } = await openSession(browser, device);
    await p.press('sandbox');
    const { f } = await flyToOrbit(p, device, id, 'fleet', { follow: true });
    if (id === 'colossus') check(device, 'fleet', 'Starship hot-stages', f.notes.includes('Hot staging'));
    if (id === 'heavy') {
      const st = await p.page.evaluate(() => window.__OF.state.sim.vessels.filter((v) => v.recTgt).map((v) => ({ k: v.recTgt.kind, landed: !!v.landed, x: !!v.exploded })));
      check(device, 'fleet', 'Falcon Heavy: both side boosters and the core land', st.length === 3 && st.every((s) => s.landed && !s.x), JSON.stringify(st));
    }
    check(device, 'fleet', id + ': no console errors', p.errors.length === 0, p.errors.join(' | '));
    await ctx.close();
  }
}

async function sectionSecrets(browser, device) {
  const { ctx, p } = await openSession(browser, device, '&owner=NEILL5');
  for (const id of ['nova', 'leviathan', 'helios', 'phantom', 'hook']) {
    await p.page.evaluate(() => window.__OF.showTitle());
    await p.press('hangar');
    await p.press('fly-' + id);
    const rev = await p.waitFor((i) => !!document.querySelector('[data-reveal="' + i + '"]'), id, 4000);
    check(device, 'secrets', id + ': first-time reveal plays', rev);
    if (rev) { await sleep(1300); await p.shot('reveal-' + id); await p.press('reveal-go'); }
    let f = await p.fs();
    check(device, 'secrets', id + ': loads and is selectable', f.profile === id, f.name);
    let ok = false; let detail = '';
    if (id === 'nova') {
      await p.press('auto');
      for (let i = 0; i < 3; i++) await p.press('warp-up');
      let spikeLow = false; let nukeHigh = false;
      const end = Date.now() + 300000;
      while (Date.now() < end) {
        await sleep(1000);
        f = await p.fs();
        if (f.alt < 15000 && f.lit.includes('engine-spike')) spikeLow = true;
        if (f.alt > 45000 && f.lit.includes('engine-nuclear') && !f.lit.includes('engine-spike')) { nukeHigh = true; await p.shot('secret-nova-nuclear'); break; }
        if (f.alt > 8000 && f.alt < 9500) await p.shot('secret-nova-spike');
        if (f.exploded) break;
      }
      ok = spikeLow && nukeHigh; detail = 'spike low ' + spikeLow + ', nuclear high ' + nukeHigh;
    } else if (id === 'leviathan') {
      await p.press('auto');
      await sleep(3500);
      f = await p.fs();
      await p.shot('secret-leviathan');
      // Measure over 8 s of game time (wall time varies with load).
      // Software-GL mobile runs can be slower than 0.1 s of game time per real second, so allow plenty of wall time.
      const a0 = f.alt; const t0 = f.t; await p.waitFor((t) => window.__OF.state.sim.t > t + 8, t0, 300000); f = await p.fs();
      ok = f.lit.filter((x) => x === 'engine-ring').length === 6 && f.t - t0 >= 8 && f.alt > a0 + 50 && !f.exploded;
      detail = f.lit.length + ' ring clusters lit, alt ' + a0.toFixed(0) + ' -> ' + f.alt.toFixed(0) + ' m over ' + (f.t - t0).toFixed(1) + ' s game time';
    } else if (id === 'helios') {
      const apo0 = f.apo;
      await p.press('sail');
      for (let i = 0; i < 6; i++) await p.press('warp-up');
      await sleep(6000);
      f = await p.fs();
      await p.shot('secret-helios');
      ok = f.sail && f.apo > apo0 + 2000;
      detail = 'Ap ' + (apo0 / 1000).toFixed(1) + ' -> ' + (f.apo / 1000).toFixed(1) + ' km at ' + f.warp + 'x';
    } else if (id === 'phantom') {
      await p.press('auto');
      await sleep(9000);
      f = await p.fs();
      await p.page.evaluate(() => { window.__OF.state.zoom = 0.7; });
      await sleep(300);
      await p.shot('secret-phantom');
      ok = f.lit.includes('engine-fusion') && f.spd > 150 && !f.exploded;
      detail = 'spd ' + f.spd.toFixed(0) + ' m/s';
    } else if (id === 'hook') {
      await p.press('throttle-max');
      await sleep(5000);
      const sp = (await p.fs()).hook;
      await p.shot('secret-hook-spin');
      await p.press('throttle-cut');
      await p.press('release');
      await sleep(800);
      f = await p.fs();
      await p.shot('secret-hook-release');
      ok = sp && sp.spin > 0.05 && f.name === 'Fling';
      detail = 'spin ' + (sp ? sp.spin.toFixed(3) : '-') + ' rad/s, now flying ' + f.name;
    }
    check(device, 'secrets', id + ': flies with its special feature', ok, detail);
    await p.press('pause');
    await p.press('exit');
  }
  check(device, 'secrets', 'no console errors', p.errors.length === 0, p.errors.join(' | '));
  await ctx.close();
}

// ——————————————————— Saturn V ———————————————————
async function sectionSaturn(browser, device) {
  const area = 'saturn';
  const { ctx, p } = await openSession(browser, device);
  await p.press('sandbox');
  check(device, area, 'Saturn V is in the rocket picker', await pickRocket(p, 'saturn'));
  await p.page.evaluate(() => { window.__OF.state.zoom = 0.6; });
  await launchFromBuilder(p);
  await p.press('auto');
  // Liftoff: all five F-1s lit, centre engine still on.
  await p.waitFor(() => window.__OF.state.sim.t > 6, null, 120000);
  // Frame all 111 m, escape tower included.
  await p.page.evaluate(() => { window.__OF.state.zoom = 1.15; }); await sleep(500);
  await p.shot('saturn-liftoff');
  let f = await p.fs();
  const chuteBtn = await p.page.locator(p.sel('chute')).count();
  check(device, area, 'no Chutes button on the stacked ascent', chuteBtn === 0, 'chute buttons ' + chuteBtn);
  check(device, area, 'liftoff on the S-IC F-1 cluster', f.lit.includes('engine-f1-5') && f.alt > 10, f.lit.join('+'));
  await p.page.evaluate(() => { window.__OF.state.zoom = 1; });
  for (let i = 0; i < 3; i++) await p.press('warp-up');
  const ok1 = await p.waitFor(() => window.__OF.state.sim.log.notes.includes('Stage'), null, 900000);
  // Game time, not wall time: the J-2s light a beat after the ullage motors settle the propellant.
  const tSt = (await p.fs()).t;
  await p.waitFor((t0) => { const s = window.__OF.state.sim; const v = s.vessels[s.active]; return s.t > t0 + 8 || v.parts.some((q) => !q.gone && q.defId === 'engine-j2-5' && (q.thrNow || 0) > 0.05); }, tSt, 120000);
  f = await p.fs();
  await p.page.evaluate(() => { window.__OF.state.zoom = 1.4; }); await sleep(300);
  await p.shot('saturn-sii-ignition');
  const notes = await p.page.evaluate(() => window.__OF.state.sim.log.notes.slice());
  check(device, area, 'S-IC centre engine cuts off before staging', ok1 && notes.indexOf('Centre engine cutoff') >= 0 && notes.indexOf('Centre engine cutoff') < notes.indexOf('Stage'), notes.slice(0, 6).join(' / '));
  check(device, area, 'S-II J-2s light right after S-IC separation', f.lit.includes('engine-j2-5'), 'lit ' + f.lit.join('+'));
  await p.page.evaluate(() => { window.__OF.state.zoom = 1; });
  const orb = await p.waitFor(() => !window.__OF.state.auto && window.__OF.state.sim.log.notes.includes('Escape tower jettisoned'), null, 1500000);
  f = await p.fs();
  const n2 = await p.page.evaluate(() => window.__OF.state.sim.log.notes.slice());
  check(device, area, 'interstage and escape tower go after S-II ignition', n2.includes('Interstage away') && n2.indexOf('Escape tower jettisoned') > n2.indexOf('Stage'), n2.join(' / ').slice(0, 200));
  check(device, area, 'Saturn V reaches orbit on autopilot', orb && f.peri > 90000 && !f.exploded, 'Ap ' + (f.apo / 1000).toFixed(0) + ' km, Pe ' + (f.peri / 1000).toFixed(0) + ' km');
  await p.shot('saturn-orbit');
  check(device, area, 'no console errors', p.errors.length === 0, p.errors.join(' | '));
  await ctx.close();
}

// ——————————————————— Crew Dragon ———————————————————
/** Game-state snapshot for the capsule checks. */
async function dragonState(p) {
  return p.page.evaluate(() => {
    const s = window.__OF.state.sim; const v = s.vessels[s.active]; const body = s.system[v.soi];
    const ids = v.parts.filter((q) => !q.gone).map((q) => q.defId);
    return {
      t: s.t, alt: Math.hypot(v.x, v.y) - body.radius, spd: Math.hypot(v.vx, v.vy), ids, abort: v.abort ? v.abort.phase : null,
      sd: !!v.superDracoOn, landed: !!v.landed, splashed: !!v.splashed, exploded: !!v.exploded, skipped: !!v.skipped,
      plasma: v.plasma || 0, g: v.gLoad || 0, maxG: v.maxG || 0, shield: v.shieldFrac, chute: v.chute || 0,
      nose: (v.parts.find((q) => q.defId === 'dragon-nose') || {}).open, notes: s.log.notes.slice(), angVel: v.angVel || 0,
      hud: document.getElementById('telemetry')?.textContent || '', returning: !!window.__OF.state.returning,
    };
  });
}
/** Wait on game time for a condition over dragonState (polls once a second). */
async function untilDragon(p, pred, budgetMs) {
  // budgetMs is wall time, but headless browsers (especially mobile, or a loaded box) can run the sim well
  // below real time: a Starship return needs ~600 s of game time from the plasma shot to touchdown, which
  // took 9-12 min of wall time on passes but over 25 min on loaded runs that were then scored as failures
  // while the ship was still descending at 58-74 km. So keep waiting past the wall budget while game time
  // keeps advancing, up to 4x the wall budget, and stop early only if the game clock stalls for 3 min.
  const start = Date.now(); void budgetMs;
  let d = await dragonState(p); const t0 = d.t; let lastT = d.t, lastAdvance = Date.now();
  for (;;) {
    if (pred(d) || d.exploded) return d;
    await sleep(1000); d = await dragonState(p);
    if (d.t > lastT + 0.01) { lastT = d.t; lastAdvance = Date.now(); }
    // Decide on game state, not a timer: a mobile Starship return on a loaded box was scored failed at
    // 4.2 km while still descending, because the 4x wall cap ran out before touchdown. Keep waiting until the
    // craft is down (landed, splashed or skipped) or has crashed, and give up only if the game clock itself
    // stops advancing for 10 minutes (a hung page).
    if (d.splashed || d.skipped) return d;
    if (Date.now() - lastAdvance > 600000) return d;
  }
  return d;
}
async function maxWarp(p) { for (let i = 0; i < 4; i++) { try { await p.press('warp-up'); } catch { break; } } }

/** Place a free Dragon (after a pad abort split it off) at the top of the air at flight-path angle gam. */
async function placeEntry(p, gam, speed, a0) {
  await p.page.evaluate(({ gam, speed, a0 }) => {
    const s = window.__OF.state.sim; const v = s.vessels[s.active]; const R = s.system[v.soi].radius;
    const ang = Math.atan2(v.y, v.x); v.x = Math.cos(ang) * (R + a0); v.y = Math.sin(ang) * (R + a0);
    const ux = Math.cos(ang), uy = Math.sin(ang); const g = gam * Math.PI / 180;
    v.vx = (-uy * Math.cos(g) - ux * Math.sin(g)) * speed; v.vy = (ux * Math.cos(g) - uy * Math.sin(g)) * speed;
    v.angle = Math.atan2(v.vy, v.vx) + Math.PI; v.angVel = 0; v.abort = null; v.landed = false; v.chute = 0; v.maxG = 0; v.gLoad = 0;
    v.ret = { phase: 'entry' }; window.__OF.state.returning = true; window.__OF.state.auto = false;
    for (const q of v.parts) { q.ripped = false; }
    s.vessels = [v]; s.active = 0;
  }, { gam, speed, a0 });
}

async function sectionDragon(browser, device) {
  const area = 'dragon';
  // 1) Pad abort.
  {
    const { ctx, p } = await openSession(browser, device);
    await p.press('sandbox');
    check(device, area, 'Falcon 9 Crew is in the rocket picker', await pickRocket(p, 'aether-crew'));
    await launchFromBuilder(p);
    let d = await dragonState(p);
    check(device, area, 'Crew Dragon, trunk, nose cone and chutes are on the stack', ['dragon-nose', 'pod-drake', 'trunk', 'dragon-drogues', 'dragon-mains'].every((i) => d.ids.includes(i)), d.ids.join(','));
    await p.shot('dragon-pad');
    await p.press('abort');
    await sleep(500);
    d = await untilDragon(p, (x) => x.sd, 20000);
    await p.shot('dragon-pad-abort-superdracos');
    check(device, area, 'pad abort: SuperDracos fire and the capsule leaves the rocket', !!d.abort && !d.ids.includes('tank-upper'), 'abort ' + d.abort + ', ids ' + d.ids.join(','));
    d = await untilDragon(p, (x) => x.alt > 800, 120000);
    check(device, area, 'pad abort: capsule climbs clear', d.alt > 800, (d.alt | 0) + ' m');
    d = await untilDragon(p, (x) => x.notes.includes('Drogues deployed'), 400000);
    await p.page.evaluate(() => { window.__OF.state.zoom = 2.5; }); await sleep(400); await p.shot('dragon-pad-abort-drogues');
    d = await untilDragon(p, (x) => x.notes.includes('Mains deployed'), 400000);
    await sleep(5000); await p.shot('dragon-pad-abort-mains');
    check(device, area, 'pad abort: trunk dropped, drogues then mains', !d.ids.includes('trunk') && d.notes.indexOf('Mains deployed') > d.notes.indexOf('Drogues deployed') && d.notes.includes('Drogues deployed'), d.notes.slice(-6).join(' / '));
    await maxWarp(p);
    d = await untilDragon(p, (x) => x.landed, 600000);
    check(device, area, 'pad abort: crew comes down safely under four mains', d.landed && !d.exploded, d.notes.slice(-4).join(' / '));
    await p.shot('dragon-pad-abort-down');
    check(device, area, 'pad abort: no console errors', p.errors.length === 0, p.errors.join(' | '));
    await ctx.close();
  }
  // 2) In-flight abort on the way up.
  {
    const { ctx, p } = await openSession(browser, device);
    await p.press('sandbox');
    await pickRocket(p, 'aether-crew');
    await launchFromBuilder(p);
    await p.press('auto');
    await maxWarp(p);
    let d = await untilDragon(p, (x) => x.t > 50, 400000);
    await p.press('abort');
    d = await untilDragon(p, (x) => x.sd, 20000);
    await p.page.evaluate(() => { window.__OF.state.zoom = 1.6; }); await sleep(300);
    await p.shot('dragon-inflight-abort');
    check(device, area, 'in-flight abort: escapes the climbing Falcon 9', !!d.abort && !d.ids.includes('tank-upper'), 'T+' + d.t.toFixed(0) + ' s, ' + (d.alt / 1000).toFixed(1) + ' km');
    await maxWarp(p);
    d = await untilDragon(p, (x) => x.landed, 900000);
    check(device, area, 'in-flight abort: drogues, mains, and a safe landing', d.landed && !d.exploded && d.notes.includes('Mains deployed'), d.notes.slice(-5).join(' / '));
    check(device, area, 'in-flight abort: no console errors', p.errors.length === 0, p.errors.join(' | '));
    await ctx.close();
  }
  // 3) Orbit, separation, nose, RCS, return from orbit at a good angle, splashdown.
  {
    const { ctx, p } = await openSession(browser, device);
    await p.press('sandbox');
    await flyToOrbit(p, device, 'aether-crew', area, { budgetMs: 2400000 });
    let d = await dragonState(p);
    // One press: Dragon separation (the trunk stays on until just before entry).
    for (let i = 0; i < 3 && d.ids.includes('tank-upper'); i++) { await p.press('stage'); await p.waitFor(() => { const s = window.__OF.state.sim; return !s.vessels[s.active].parts.some((q) => !q.gone && q.defId === 'tank-upper'); }, null, 8000); d = await dragonState(p); }
    check(device, area, 'orbit: Dragon separates from the second stage with its trunk', !d.ids.includes('tank-upper') && d.ids.includes('trunk') && d.alt > 90000, d.ids.join(',') + ' at ' + (d.alt / 1000).toFixed(0) + ' km');
    await p.press('nose');
    await sleep(500);
    d = await dragonState(p);
    await p.page.evaluate(() => { window.__OF.state.zoom = 3; }); await sleep(400); await p.shot('dragon-orbit-nose-open');
    check(device, area, 'orbit: nose cone opens', d.nose === true);
    // flyToOrbit leaves the map open; steer from the flight view.
    if (await p.page.evaluate(() => window.__OF.state.screen === 'map')) await p.press('map');
    await p.waitFor(() => window.__OF.state.screen === 'flight', null, 8000);
    const a0 = await p.page.evaluate(() => { const s = window.__OF.state.sim; return s.vessels[s.active].angle; });
    let mid = null;
    if (p.touch) mid = await p.hold('steer-right', 1500, () => dragonState(p));
    else { await p.page.keyboard.down('KeyD'); await p.frames(4); await sleep(900); mid = await dragonState(p); await p.page.keyboard.up('KeyD'); }
    const a1 = await p.page.evaluate(() => { const s = window.__OF.state.sim; return s.vessels[s.active].angle; });
    check(device, area, 'orbit: Draco RCS turns the capsule', Math.abs((mid && mid.angVel) || 0) > 0.005 || Math.abs(a1 - a0) > 0.01, 'rate ' + ((mid && mid.angVel) || 0).toFixed(3) + ', turned ' + (a1 - a0).toFixed(3) + ' rad');
    await p.press('return');
    d = await untilDragon(p, (x) => x.notes.includes('Deorbit burn complete'), 600000);
    check(device, area, 'return: deorbit burn completes', d.notes.includes('Deorbit burn complete'), d.notes.slice(-3).join(' / '));
    await maxWarp(p);
    d = await untilDragon(p, (x) => x.plasma > 0.5, 900000);
    await p.page.evaluate(() => { window.__OF.state.zoom = 1.2; }); await sleep(600);
    await p.shot('dragon-reentry-plasma');
    check(device, area, 'return: nose closed and trunk gone before the plasma', d.nose === false && !d.ids.includes('trunk'), 'nose ' + d.nose + ', ids ' + d.ids.join(','));
    check(device, area, 'return: plasma sheath and g-load on the HUD', d.plasma > 0.5 && /G-load/.test(d.hud) && /Shield/.test(d.hud), 'plasma ' + d.plasma.toFixed(2) + ' hud ' + d.hud.slice(0, 120));
    d = await untilDragon(p, (x) => x.notes.includes('Mains deployed'), 900000);
    await sleep(4000); await p.page.evaluate(() => { window.__OF.state.zoom = 2.5; }); await sleep(400);
    await p.shot('dragon-mains');
    await maxWarp(p);
    d = await untilDragon(p, (x) => x.landed, 900000);
    await p.page.evaluate(() => { window.__OF.state.zoom = 0.6; }); await sleep(3500);
    await p.shot('dragon-splashdown');
    check(device, area, 'return: good-angle entry ends in a splashdown with shield to spare', d.landed && !d.exploded && d.shield > 0.05, 'splashed ' + d.splashed + ', shield ' + (d.shield ?? 0).toFixed(2) + ', max ' + d.maxG.toFixed(1) + ' g, ' + d.notes.slice(-3).join(' / '));
    check(device, area, 'return: no console errors', p.errors.length === 0, p.errors.join(' | '));
    await ctx.close();
  }
  // 4) Shallow and steep entries.
  for (const [name, gam, speed, a0] of [['shallow', 2, 2000, 90800], ['steep', 70, 1760, 95000]]) {
    const { ctx, p } = await openSession(browser, device);
    await p.press('sandbox');
    await pickRocket(p, 'aether-crew');
    await launchFromBuilder(p);
    await p.press('abort');
    await sleep(800);
    await p.press('trunk').catch(() => {});
    await placeEntry(p, gam, speed, a0);
    const d = await untilDragon(p, (x) => x.skipped || x.exploded || x.landed, 600000);
    await p.shot('dragon-entry-' + name);
    if (name === 'shallow') check(device, area, 'shallow entry skips back out of the atmosphere', d.skipped && d.notes.includes('Skipped out of the atmosphere'), d.notes.slice(-3).join(' / '));
    else check(device, area, 'steep entry crushes or burns up the capsule', d.exploded && d.notes.some((n) => /Crushed|Burned up/.test(n)), 'max ' + d.maxG.toFixed(1) + ' g, ' + d.notes.slice(-3).join(' / '));
    check(device, area, name + ' entry: no console errors', p.errors.length === 0, p.errors.join(' | '));
    await ctx.close();
  }
}

// ——————————————————— Return from orbit: Starship and Apollo ———————————————————
async function returnHome(p, device, area, name, zoomShip) {
  if (await p.page.evaluate(() => window.__OF.state.screen === 'map')) await p.press('map');
  await p.waitFor(() => window.__OF.state.screen === 'flight', null, 8000);
  await p.press('return');
  let d = await untilDragon(p, (x) => x.notes.includes('Deorbit burn complete'), 900000);
  check(device, area, name + ': deorbit burn completes', d.notes.includes('Deorbit burn complete'), d.notes.slice(-3).join(' / '));
  await maxWarp(p);
  d = await untilDragon(p, (x) => x.plasma > 0.6, 1200000);
  await p.page.evaluate((z) => { window.__OF.state.zoom = z; }, zoomShip); await sleep(700);
  await p.shot(name.toLowerCase().replace(/\W+/g, '-') + '-reentry-plasma');
  const hud = d.hud;
  check(device, area, name + ': plasma sheath, g-load and heat on the HUD', d.plasma > 0.6 && /G-load/.test(hud) && /Heat|Shield/.test(hud), 'plasma ' + d.plasma.toFixed(2) + ' | ' + hud.slice(0, 140));
  await maxWarp(p);
  d = await untilDragon(p, (x) => x.landed, 1500000);
  await p.page.evaluate((z) => { window.__OF.state.zoom = z * 1.5; }, zoomShip); await sleep(700);
  await p.shot(name.toLowerCase().replace(/\W+/g, '-') + '-down');
  return d;
}

async function sectionReentry(browser, device) {
  const area = 'reentry';
  {
    const { ctx, p } = await openSession(browser, device);
    await p.press('sandbox');
    await flyToOrbit(p, device, 'colossus', area, { budgetMs: 2400000 });
    const d = await returnHome(p, device, area, 'Starship', 0.8);
    check(device, area, 'Starship: belly-flop entry, flip and landing burn, down intact', d.landed && !d.exploded && d.notes.includes('Flip and landing burn'), d.notes.slice(-4).join(' / '));
    check(device, area, 'Starship return: no console errors', p.errors.length === 0, p.errors.join(' | '));
    await ctx.close();
  }
  {
    const { ctx, p } = await openSession(browser, device);
    await p.press('sandbox');
    await flyToOrbit(p, device, 'saturn', area, { budgetMs: 2400000 });
    let d = await dragonState(p);
    for (let i = 0; i < 4 && d.ids.includes('tank-sivb'); i++) { await p.press('stage'); await sleep(600); d = await dragonState(p); }
    check(device, area, 'Apollo: CSM separates from the S-IVB', !d.ids.includes('tank-sivb') && d.ids.includes('apollo-cm'), d.ids.join(','));
    d = await returnHome(p, device, area, 'Apollo CM', 2.5);
    check(device, area, 'Apollo: SM jettisoned, drogues then mains, CM down intact', d.landed && !d.exploded && d.notes.includes('Service module jettisoned') && d.notes.includes('Mains deployed') && !d.ids.includes('apollo-sm'), d.notes.slice(-6).join(' / '));
    check(device, area, 'Apollo return: no console errors', p.errors.length === 0, p.errors.join(' | '));
    await ctx.close();
  }
}

// ——————————————————— Run ———————————————————
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const t0 = Date.now();
try {
  for (const device of DEVICES) {
    const run = async (name, fn) => {
      if (!PARTS.has(name)) return;
      try { await fn(browser, device); } catch (e) { check(device, name, 'section ran to the end', false, String(e && e.message || e).split('\n')[0]); }
    };
    await run('unlock', sectionUnlock);
    await run('builder', sectionBuilder);
    await run('controls', sectionControls);
    await run('staging', sectionStaging);
    await run('orbit', sectionOrbit);
    await run('fleet', sectionFleet);
    await run('secrets', sectionSecrets);
    await run('dragon', sectionDragon);
    await run('saturn', sectionSaturn);
    await run('reentry', sectionReentry);
  }
} finally {
  await browser.close();
}
const fails = results.filter((r) => !r.pass);
fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify({ url: BASE, at: new Date().toISOString(), seconds: Math.round((Date.now() - t0) / 1000), results }, null, 2));
console.log('\n' + (results.length - fails.length) + '/' + results.length + ' checks passed in ' + Math.round((Date.now() - t0) / 1000) + ' s against ' + BASE);
if (fails.length) { console.log('FAILED:'); for (const f of fails) console.log('  [' + f.device + '] ' + f.area + ' / ' + f.name + '  ' + f.detail); }
process.exit(fails.length ? 1 : 0);
