import puppeteer from 'puppeteer-core';
import { mkdir } from 'node:fs/promises';

const out = new URL('../preview/', import.meta.url).pathname;
await mkdir(out, { recursive: true });
const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars'],
});
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
await page.setViewport({ width: 440, height: 956, deviceScaleFactor: 2, isMobile: true, hasTouch: true });

async function shot(name, query, wait = 700) {
  await page.goto(`http://127.0.0.1:5173/orbit-forge/${query}`, { waitUntil: 'networkidle0' });
  await new Promise((r) => setTimeout(r, wait));
  await page.screenshot({ path: `${out}${name}.png` });
  console.log('wrote', name, 'errors', errors.length);
}

await shot('01-title', '');
await shot('02-builder', '?shot=builder');
await shot('03-launch', '?shot=launch', 400);
await shot('04-ascent', '?shot=ascent', 500);
console.log(errors.slice(0, 8).join('\n') || 'no console errors');
await browser.close();
