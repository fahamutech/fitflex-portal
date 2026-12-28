#!/usr/bin/env node
// Flexi · local owner demonstration of AI Assistant Management (AI-2D1). LOCAL ONLY, synthetic accounts only.
//
//   node scripts/assistant-knowledge-demo.mjs seed            personas, the proposed drafts, synthetic demo articles
//   node scripts/assistant-knowledge-demo.mjs open <persona>  a browser window signed in as that persona
//   node scripts/assistant-knowledge-demo.mjs personas        the list of personas
//
// Needs a backend and a portal already running on this machine (the procedure is in fitflex-functions
// docs/ai/flexi-ai2d1-owner-demonstration.md):
//   FITFLEX_FUNCTIONS_DIR   the fitflex-functions checkout that is running           (required)
//   DEMO_DATABASE_URL       its database: localhost, named fitflex_demo_* or fitflex_e2e_*   (required for seed)
//   DEMO_DRAFTS_FILE        optional: another drafts export in the backend's docs/ai/knowledge-drafts (bare file name)
//   DEMO_API                default http://localhost:4590
//   DEMO_PORTAL             default http://localhost:4591
//   JWT_SECRET              the backend's local development secret (default: the development default)
// It refuses anything that is not this machine. It creates no real account, grants nothing to a real account,
// and never approves or publishes a proposed business draft: only articles whose key starts "demo-" are published,
// and each says in its own text that it is synthetic.
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
const API = (process.env.DEMO_API || 'http://localhost:4590').replace(/\/$/, '');
const PORTAL = (process.env.DEMO_PORTAL || 'http://localhost:4591').replace(/\/$/, '');
const BASE = '/admin/assistant/knowledge';
const stop = (message) => { console.error(`Refused: ${message}`); process.exit(1); };
if (!LOCAL.test(API) || !LOCAL.test(PORTAL)) stop('DEMO_API and DEMO_PORTAL must be http://localhost:<port>.');
if (process.env.NODE_ENV === 'production') stop('NODE_ENV=production.');
const functionsDir = process.env.FITFLEX_FUNCTIONS_DIR ? path.resolve(process.env.FITFLEX_FUNCTIONS_DIR) : stop('set FITFLEX_FUNCTIONS_DIR.');
const backend = createRequire(path.join(functionsDir, 'package.json'));
const secret = process.env.JWT_SECRET || 'fitflex-dev-secret-change-me';

const persona = (name, title, aclPermissions) => ({ name, title, claims: { sub: `demo_ak_${name}`, userType: 'admin', portalUser: true, aclPermissions } });
export const PERSONAS = [
  persona('viewer', 'Synthetic viewer (read only)', ['knowledge_view']),
  persona('author', 'Synthetic author (writes drafts)', ['knowledge_view', 'knowledge_author']),
  persona('reviewer', 'Synthetic reviewer (approves or sends back)', ['knowledge_view', 'knowledge_review']),
  persona('translator', 'Synthetic translator', ['knowledge_view', 'knowledge_translate']),
  persona('translation_reviewer', 'Synthetic translation reviewer', ['knowledge_view', 'knowledge_translation_review']),
  persona('publisher', 'Synthetic publisher', ['knowledge_view', 'knowledge_publish']),
];
const P = Object.fromEntries(PERSONAS.map(p => [p.name, p]));
const tokenOf = claims => backend('jsonwebtoken').sign(claims, secret, { expiresIn: '8h', issuer: 'fitflex' });
async function call(method, url, who, body) {
  const res = await fetch(`${API}${url}`, { method, headers: { authorization: `Bearer ${tokenOf(P[who].claims)}`, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  let json = null; try { json = await res.json(); } catch { /* not JSON */ }
  return { status: res.status, body: json };
}
const must = async (method, url, who, body) => { const r = await call(method, url, who, body); if (r.status !== 200) throw new Error(`${method} ${url} as ${who}: ${r.status} ${JSON.stringify(r.body)}`); return r.body; };

const NOTE = '[Synthetic demonstration text. Not approved FitFlex knowledge.]';
/** Clearly labelled synthetic articles for the approved-knowledge simulation. `from` copies the wording of a proposed draft. */
const FIXTURES = [
  { key: 'demo-what-is-fitflex', from: 'what-is-fitflex', question: 'What is FitFlex Africa?' },
  { key: 'demo-create-account', from: 'create-account' },
  { key: 'demo-find-gym', from: 'find-gym', question: 'How do I find a gym?' },
  { key: 'demo-checkin-how', from: 'checkin-how', question: 'How do I check in?' },
  { key: 'demo-gyms-for-my-tier', from: 'gyms-for-my-tier', question: 'Can I use any gym?' },
  { key: 'demo-find-trainer', from: 'find-trainer' },
  { key: 'demo-shop-order-track', from: 'shop-order-track' },
  { key: 'demo-change-language', from: 'change-language', question: 'How do I change the application language?' },
  // Money: sensitive, and the payment product is not confirmed as live. Flexi withholds it until the Playground's
  // Advanced mode is told to assume otherwise. This is the product restriction demonstration.
  { key: 'demo-payment-pending', from: 'payment-pending', question: 'What happens if my payment is pending?', verified: true },
  // AI-2D3: three pass articles for the membership-intent demonstration (upgrade, expiry, pending). Commercially
  // sensitive, and the pass is not confirmed for Flexi: withheld until the Playground assumes the proposed pilot.
  { key: 'demo-upgrade-pass', from: 'upgrade-pass', question: 'How do I upgrade my pass?', verified: true },
  { key: 'demo-pass-expiry', from: 'pass-expiry', question: 'When does my pass end?', verified: true },
  { key: 'demo-pass-pending', from: 'pass-pending', question: 'Why is my pass pending?', verified: true },
  // Left waiting for review, with a marked Kiswahili placeholder, for the review and translation demonstrations.
  { key: 'demo-renew-pass', from: 'renew-pass', stage: 'pending_review', swPlaceholder: true },
];

async function seed() {
  const url = process.env.DEMO_DATABASE_URL ? new URL(process.env.DEMO_DATABASE_URL) : stop('set DEMO_DATABASE_URL.');
  const name = decodeURIComponent(url.pathname.replace(/^\//, ''));
  if (!['localhost', '127.0.0.1'].includes(url.hostname)) stop(`the database host must be localhost, not ${url.hostname}.`);
  if (!/^fitflex_(demo|e2e)_[a-z0-9_]+$/.test(name)) stop('the database must be named fitflex_demo_* or fitflex_e2e_*.');
  const { Client } = backend('pg');
  const db = new Client({ connectionString: url.toString() });
  await db.connect();
  try {
    for (const p of PERSONAS) {
      await db.query(`insert into "User" (id, "userType", "displayName", "accountStatus", "updatedAt", "portalUser", "aclPermissions") values ($1,'admin',$2,'active',now(),true,$3)
        on conflict (id) do update set "aclPermissions" = excluded."aclPermissions", "accountStatus" = 'active', "portalUser" = true, "displayName" = excluded."displayName"`, [p.claims.sub, p.title, p.claims.aclPermissions]);
    }
  } finally { await db.end(); }
  console.log(`Personas ready: ${PERSONAS.map(p => p.name).join(', ')}`);
  if ((await call('GET', `${BASE}/me`, 'viewer')).status !== 200) stop(`the staff knowledge API did not answer at ${API}. Is the backend running with AI_KNOWLEDGE_ADMIN=true on this database?`);

  // 1. The proposed business drafts, through the backend's own import tool, as the synthetic author. Drafts only.
  const tool = await import(pathToFileURL(path.join(functionsDir, 'scripts', 'assistant', 'import-knowledge-drafts.mjs')).href);
  // DEMO_DRAFTS_FILE picks another export in the same folder (a bare file name), for example the revision-1 wording.
  // Either way they are imported as drafts and stay drafts; a key that already exists is left exactly as it is.
  const draftsName = process.env.DEMO_DRAFTS_FILE || 'flexi-knowledge-drafts-batch-1.json';
  if (!/^flexi-knowledge-drafts-[a-z0-9-]+\.json$/.test(draftsName)) stop('DEMO_DRAFTS_FILE must be the bare name of a flexi-knowledge-drafts-*.json file in docs/ai/knowledge-drafts.');
  const { articles } = backend(path.join(functionsDir, 'docs', 'ai', 'knowledge-drafts', draftsName));
  console.log(`Drafts file: ${draftsName}`);
  const imported = await tool.importDrafts({ request: (method, u, body) => call(method, u, 'author', body), articles });
  console.log(`Proposed drafts: created ${imported.created.length}, already there ${imported.existing.length}, failed ${imported.failed.length}`);
  if (imported.failed.length) throw new Error(JSON.stringify(imported.failed));

  // 2. Synthetic demo articles, each taken through the real lifecycle by the persona allowed to do each step.
  const have = new Set((await must('GET', `${BASE}/articles?limit=200`, 'viewer')).articles.map(a => a.articleKey));
  const rev = async (articleId, versionId) => (await must('GET', `${BASE}/articles/${articleId}`, 'viewer')).versions.find(v => v.id === versionId).revision;
  let made = 0;
  for (const f of FIXTURES) {
    if (have.has(f.key)) continue;
    const src = articles.find(a => a.articleKey === f.from);
    if (!src) continue; // this drafts file does not hold the wording this fixture copies (for example the Wave 1 file)
    const created = await must('POST', `${BASE}/articles`, 'author', {
      articleKey: f.key, categoryKey: src.categoryKey, audience: src.audience, authorisedRoles: src.authorisedRoles, productKey: src.productKey, requiredFlags: src.requiredFlags,
      sensitivity: src.sensitivity, capability: src.capability, sourceRef: `synthetic demonstration fixture (wording copied from the proposed draft ${src.articleKey})`,
      ...(f.verified ? { sourceVerifiedAt: new Date().toISOString() } : {}),
      translations: [{ locale: 'en', title: `[Synthetic demo] ${src.en.title}`, question: f.question ?? src.en.question, answer: `${NOTE}\n${src.en.answer}`.slice(0, 2000), alternativeQuestions: [src.en.question, ...src.en.alternativeQuestions].slice(0, 20), keywords: src.en.keywords }],
    });
    const step = async (action, who, extra = {}) => must('POST', `${BASE}/versions/${created.versionId}/${action}`, who, { expectedRevision: await rev(created.articleId, created.versionId), ...extra });
    if (f.swPlaceholder) {
      await must('PUT', `${BASE}/versions/${created.versionId}/translations/sw`, 'translator', { title: `[SW PENDING NATIVE REVIEW] ${src.en.title}`, question: `[SW PENDING NATIVE REVIEW] ${src.en.question}`, answer: `[SW PENDING NATIVE REVIEW] ${src.en.answer}`.slice(0, 2000), alternativeQuestions: [], keywords: [], forNativeReview: true, expectedRevision: await rev(created.articleId, created.versionId) });
    }
    await must('POST', `${BASE}/versions/${created.versionId}/translations/en/approve`, 'translation_reviewer', { expectedRevision: await rev(created.articleId, created.versionId) });
    await step('submit', 'author');
    if (f.stage !== 'pending_review') { await step('approve', 'reviewer'); await step('publish', 'publisher'); }
    made += 1;
  }
  const there = FIXTURES.filter(f => have.has(f.key)).length;
  console.log(`Synthetic demo articles: created ${made}, already there ${there}${made + there < FIXTURES.length ? `, not in this drafts file ${FIXTURES.length - made - there}` : ''}`);
  console.log(`\nOpen the portal as a persona:  node scripts/assistant-knowledge-demo.mjs open author`);
}

async function open(name) {
  if (!P[name]) stop(`unknown persona "${name}". One of: ${PERSONAS.map(p => p.name).join(', ')}`);
  const { chromium } = await import('@playwright/test');
  const headless = process.env.DEMO_HEADLESS === '1';
  const browser = await chromium.launch({ headless });
  const context = await browser.newContext({ viewport: { width: 1360, height: 900 }, timezoneId: 'Africa/Dar_es_Salaam' });
  const c = P[name].claims;
  await context.addInitScript(([token, user]) => { localStorage.setItem('token', token); localStorage.setItem('user', user); localStorage.setItem('locale', 'en'); },
    [tokenOf(c), JSON.stringify({ id: c.sub, displayName: P[name].title, email: `${c.sub}@demo.test`, ...c })]);
  const page = await context.newPage();
  await page.goto(`${PORTAL}/admin/assistant-knowledge`);
  await page.getByTestId('ak-root').waitFor({ timeout: 120_000 });
  console.log(`Signed in as ${P[name].title}. Close the browser window to end.`);
  if (headless) { console.log(`title: ${await page.title()}`); await browser.close(); return; }
  await new Promise(resolve => browser.on('disconnected', resolve));
}

const [command, arg] = process.argv.slice(2);
if (command === 'seed') seed().catch((e) => { console.error(e.message); process.exit(1); });
else if (command === 'open') open(arg).catch((e) => { console.error(e.message); process.exit(1); });
else { for (const p of PERSONAS) console.log(`${p.name.padEnd(22)} ${p.title}  [${p.claims.aclPermissions.join(', ')}]`); }
