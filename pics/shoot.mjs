import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
const OUT = 'pics/out'; mkdirSync(OUT, { recursive: true });
const br = await chromium.launch(); const log = [];
for (const [name, w, h, lang] of [['portal-computer-en', 1366, 860, 'en'], ['portal-computer-sw', 1366, 860, 'sw'], ['portal-phone-sw', 390, 844, 'sw'], ['portal-phone-en', 360, 740, 'en']]) {
  const p = await br.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: w < 500 ? 2 : 1 });
  await p.addInitScript((l) => localStorage.setItem('locale', l), lang);
  await p.route(/^https?:\/\/(?!localhost)/, (r) => r.request().url().endsWith('/auth/options') ? r.fulfill({ json: { pinLogin: true }, headers: { 'access-control-allow-origin': '*' } }) : r.abort());
  await p.goto('http://localhost:4174/login/'); await p.getByTestId('pin-method-btn').waitFor(); await p.waitForTimeout(800);
  const a = p.getByTestId('login-create-account-link'); const b = await a.boundingBox();
  log.push(`${name} "${await a.textContent()}" ${await a.getAttribute('href')} box=${JSON.stringify(b)} overflow=${await p.evaluate(() => document.documentElement.scrollWidth - innerWidth)}`);
  await p.screenshot({ path: `${OUT}/${name}.jpg`, type: 'jpeg', quality: 82, fullPage: true }); await p.close();
}
console.log(log.join('\n')); writeFileSync(`${OUT}/log.txt`, log.join('\n')); await br.close();
