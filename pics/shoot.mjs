import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
const OUT = 'pics/out'; mkdirSync(OUT, { recursive: true });
const br = await chromium.launch(); const log = [];
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
for (const [name, w, h, lang] of [['computer-en', 1366, 860, 'en'], ['computer-sw', 1366, 860, 'sw'], ['phone-sw', 390, 844, 'sw'], ['phone-en', 360, 740, 'en']]) {
  const ctx = await br.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: w < 500 ? 2 : 1, serviceWorkers: 'block' });
  const p = await ctx.newPage();
  await p.addInitScript((l) => localStorage.setItem('locale', l), lang);
  await p.route(/^https?:\/\/(?!localhost)/, (r) => {
    const u = new URL(r.request().url()); if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    if (u.pathname.endsWith('/auth/options')) return r.fulfill({ json: { pinLogin: true }, headers: cors });
    if (u.pathname.endsWith('/auth/pin/login')) return r.fulfill({ json: { token: 'T', user: { id: 'u1', userType: 'member', displayName: 'Mfano' } }, headers: cors });
    if (u.pathname.endsWith('/organizer/me')) return r.fulfill({ status: 403, json: { error: 'forbidden' }, headers: cors });
    if (u.hostname.includes('bfast')) return r.fulfill({ status: 404, json: { error: 'not_found' }, headers: cors });
    return r.abort();
  });
  const shot = async (n) => { await p.waitForTimeout(700); log.push(`${name} ${n} ${p.url()} overflow=${await p.evaluate(() => document.documentElement.scrollWidth - innerWidth)}`); await p.screenshot({ path: `${OUT}/${n}-${name}.jpg`, type: 'jpeg', quality: 82, fullPage: true }); };
  await p.goto('http://localhost:4174/login/'); await p.getByTestId('pin-method-btn').waitFor(); await shot('1-login');
  await p.getByTestId('login-organizer-link').click(); await p.getByTestId('login-organizer-new').waitFor(); await shot('2-organizer');
  await p.getByTestId('pin-method-btn').click(); await p.getByTestId('pin-identifier-input').fill('0754123678'); await p.getByTestId('pin-input').fill('4821'); await p.getByTestId('pin-submit').click();
  await p.getByTestId('organizer-intro').waitFor({ timeout: 15000 }).catch((e) => log.push(`FAIL ${e.message.slice(0, 200)}`)); await shot('3-form');
  await ctx.close();
}
console.log(log.join('\n')); writeFileSync(`${OUT}/log.txt`, log.join('\n')); await br.close();
