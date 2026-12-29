// Flexi · AI Assistant Management (AI-2C): the staff knowledge portal against a REAL local backend on an isolated test database
// (playwright.assistant-knowledge.config.ts). Every person and every article here is made up: accounts are "e2e_ak_*" and
// article keys start "demo-", which the product itself labels "Synthetic". No AI model is connected and none is called; the
// customer assistant's switches stay off for the whole run.
import { createHash } from 'node:crypto';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { backendRequire, noSidewaysScroll, sql, type Claims } from './gym-directory.helpers';
import { assistantKnowledgeMessages } from '../../src/lib/i18n-assistant-knowledge';

const flagOn = (process.env.AI_KNOWLEDGE_FLAG ?? 'true') === 'true';
const API = process.env.FITFLEX_API_URL!;
const SHOTS = process.env.AK_SHOTS || '';
const en = assistantKnowledgeMessages.en as Record<string, string>;
const HOME = '/admin/assistant-knowledge';
const BASE = '/admin/assistant/knowledge';
const letters = (n: number) => Array.from({ length: n }, () => 'abcdefghijklmnopqrstuvwxyz'[Math.floor(Math.random() * 26)]).join('');
const run = letters(6);
/** The purpose the backend stores on a one-time UAT link (uat-sign-in-service.mjs). */
const UAT_LINK_PURPOSE = 'uat_sign_in';
/** Made-up words nothing else in the database can match (the matcher forgives small spelling differences). */
const word = () => `${letters(4)}q${letters(5)}`;

const staff = (name: string, aclPermissions: string[]): Claims => ({ sub: `e2e_ak_${name}`, userType: 'admin', portalUser: true, aclPermissions });
const U = {
  viewer: staff('viewer', ['knowledge_view']),
  author: staff('author', ['knowledge_view', 'knowledge_author']),
  translator: staff('translator', ['knowledge_view', 'knowledge_translate']),
  translationReviewer: staff('translation_reviewer', ['knowledge_view', 'knowledge_translation_review']),
  reviewer: staff('reviewer', ['knowledge_view', 'knowledge_review']),
  publisher: staff('publisher', ['knowledge_view', 'knowledge_publish']),
  /** An administrator with other duties and no knowledge permission. */
  restrictedAdmin: staff('restricted_admin', ['users', 'gyms']),
  /** Reviews AND publishes: allowed for ordinary content, refused for sensitive content. */
  reviewerPublisher: staff('reviewer_publisher', ['knowledge_view', 'knowledge_review', 'knowledge_publish', 'knowledge_translation_review']),
  /** A super-admin: no knowledge permission by name, so no access. */
  root: { sub: 'e2e_ak_root', userType: 'admin' } as Claims,
  /** Not staff at all. */
  outsider: { sub: 'e2e_ak_member', userType: 'member' } as Claims,
};
const tokenOf = (c: Claims): string => backendRequire()('jsonwebtoken').sign(c, process.env.GD_JWT_SECRET!, { expiresIn: '2h', issuer: 'fitflex' });
async function signIn(page: Page, c: Claims, locale = 'en', token = flagOn ? tokenOf(c) : 'x') {
  page.on('pageerror', e => console.log(`PAGE ERROR: ${e.message}`));   // a crashed screen says why in the run's output
  page.on('response', r => { if (r.status() >= 400 && process.env.AK_DEBUG) console.log(`HTTP ${r.status()} ${r.url()}`); });
  page.on('pageerror', e => { if (process.env.AK_DEBUG) console.log(`STACK: ${(e.stack ?? '').slice(0, 900)}`); });
  page.on('console', m => { if (m.type() === 'error' && process.env.AK_DEBUG) console.log(`CONSOLE: ${m.text().slice(0, 600)}`); });
  await page.addInitScript(([token, user, l]) => { localStorage.setItem('token', token); localStorage.setItem('user', user); localStorage.setItem('locale', l); },
    [token, JSON.stringify({ id: c.sub, displayName: `Synthetic ${c.sub}`, email: `${c.sub}@e2e.test`, ...c }), locale] as const);
}
async function api(method: string, p: string, c: Claims, body?: object) {
  const r = await fetch(`${API}${p}`, { method, headers: { 'content-type': 'application/json', authorization: `Bearer ${tokenOf(c)}` }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => ({})) as Record<string, any> };
}
/** The backend that runs as UAT: its own address, database and signing secret. */
const uat = {
  api: process.env.AK_UAT_API_URL!,
  token: (c: Claims): string => backendRequire()('jsonwebtoken').sign(c, process.env.AK_UAT_JWT_SECRET!, { expiresIn: '2h', issuer: 'fitflex' }),
  async call(method: string, p: string, c: Claims, body?: object) {
    const r = await fetch(`${uat.api}${p}`, { method, headers: { 'content-type': 'application/json', authorization: `Bearer ${uat.token(c)}` }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json().catch(() => ({})) as Record<string, any> };
  },
  async sql(text: string, values: unknown[] = []) {
    const { Client } = backendRequire()('pg'); const db = new Client({ connectionString: process.env.AK_UAT_DATABASE_URL }); await db.connect();
    try { return await db.query(text, values); } finally { await db.end(); }
  },
};
const ok = async (method: string, p: string, c: Claims, body?: object) => { const r = await api(method, p, c, body); if (r.status >= 300) throw new Error(`${method} ${p} → ${r.status} ${JSON.stringify(r.body)}`); return r.body; };
/** A picture of the whole screen. The shell scrolls its own content, so the window is made tall for the picture and put back. */
async function shot(page: Page, file: string) {
  if (!SHOTS) return;
  const size = page.viewportSize() ?? { width: 1280, height: 720 };
  const tall = await page.evaluate(() => Math.max(...Array.from(document.querySelectorAll('main, [data-testid="ak-root"]')).map(e => (e as HTMLElement).scrollHeight), 600));
  await page.setViewportSize({ width: size.width, height: Math.min(6000, tall + 220) });
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(SHOTS, `${file}.png`), fullPage: true });
  await page.setViewportSize(size);
}

type Made = { articleId: string; versionId: string; key: string; question: string; answer: string };
const body = (key: string, over: Record<string, unknown> = {}) => {
  const [w1, w2] = [word(), word()];
  const question = `How does ${w1} ${w2} work?`;
  const answer = `Synthetic answer about ${w1} ${w2}. Not real FitFlex information.`;
  return { key, question, answer, payload: {
    articleKey: key, categoryKey: 'KB-01', audience: 'public', productKey: 'company_info', sourceRef: 'synthetic e2e source', sourceVerifiedAt: '2026-12-20T00:00:00Z', sensitivity: 'public', capability: 'explain',
    translations: [{ locale: 'en', title: `Synthetic ${w1} ${w2}`, question, answer, alternativeQuestions: [], keywords: [w1, w2] }], ...over } };
};
const rev = async (versionId: string, articleId: string) => (await ok('GET', `${BASE}/articles/${articleId}`, U.viewer)).versions.find((v: any) => v.id === versionId).revision as number;
/** An article taken to a stage through the API by the right four people (the UI journeys below do the same by hand). */
async function make(name: string, stage: 'draft' | 'pending_review' | 'approved' | 'published', over: Record<string, unknown> = {}): Promise<Made> {
  const b = body(`demo-${run}-${name}`, over);
  const made = await ok('POST', `${BASE}/articles`, U.author, b.payload);
  const out = { articleId: made.articleId, versionId: made.versionId, key: b.key, question: b.question, answer: b.answer };
  const act = async (action: string, who: Claims, extra = {}) => ok('POST', `${BASE}/versions/${out.versionId}/${action}`, who, { expectedRevision: await rev(out.versionId, out.articleId), ...extra });
  if (stage === 'draft') return out;
  await ok('POST', `${BASE}/versions/${out.versionId}/translations/en/approve`, U.translationReviewer, { expectedRevision: await rev(out.versionId, out.articleId) });
  await act('submit', U.author);
  if (stage === 'pending_review') return out;
  await act('approve', U.reviewer);
  if (stage === 'approved') return out;
  await act('publish', U.publisher);
  return out;
}

const open = async (page: Page, id: string, extra = '') => { await page.goto(`${HOME}?article=${id}${extra}`); await expect(page.getByTestId('ak-article')).toBeVisible(); };
/** A lifecycle step from the article's action list: confirm it, or give the reason it asks for. */
async function step(page: Page, key: string, reason?: string) {
  await page.getByTestId(`ak-step-${key}`).click();
  if (reason !== undefined) { await page.getByTestId('ak-reason').fill(reason); await page.getByTestId('ak-reason-confirm').click(); }
  else await page.getByRole('alertdialog').getByRole('button', { name: en[`ak.act.${key}`], exact: true }).click();
}
const status = (page: Page, value: string) => expect(page.getByTestId('ak-article')).toHaveAttribute('data-status', value);
/** Ask the playground as a guest in the test environment; returns after the answer is drawn. */
async function simulate(page: Page, query: string, set: (page: Page) => Promise<void> = async () => {}) {
  await page.goto(`${HOME}?view=playground`);
  await expect(page.getByTestId('ak-pg-label')).toHaveText('Knowledge simulation — no live AI model connected.');
  await page.getByTestId('ak-pg-mode').getByRole('button', { name: en['ak.pg.mode.advanced'], exact: true }).click();
  await page.getByTestId('ak-pg-query').fill(query);
  await page.getByTestId('ak-pg-env').selectOption('test');
  await set(page);
  await page.getByTestId('ak-pg-run').click();
  await expect(page.getByTestId('ak-pg-a')).toBeVisible();
}

test.describe.configure({ mode: 'serial' });

test.describe('flag off', () => {
  test.skip(flagOn, 'needs the portal built with the flag off');
  test('the page is the not-found page, the menu has no entry and nothing is requested', async ({ page }) => {
    const calls: string[] = [];
    page.on('request', r => { if (r.url().includes(BASE)) calls.push(r.url()); });
    await signIn(page, U.author);
    await page.goto(HOME);
    await expect(page.getByTestId('ak-root')).toHaveCount(0);
    await expect(page.getByTestId('ak-denied')).toHaveCount(0);
    await expect(page.locator(`a[href^="${HOME}"]`)).toHaveCount(0);
    await page.goto('/assistant-tester/');
    await expect(page.locator('[data-testid^="ak-ts"]')).toHaveCount(0);
    await page.goto('/admin/users');
    await expect(page.getByTestId('scope-toggle-knowledge_view')).toHaveCount(0);
    expect(calls).toEqual([]);
  });
});

test.describe('AI Assistant Management', () => {
  test.skip(!flagOn, 'needs the portal built with the flag on and the real backend');
  let first: Made;           // journeys 1–15 follow this one article
  let firstV2 = '';

  test.beforeAll(async () => {
    // Eight synthetic staff accounts (and two more for the refusal cases). Permissions are stored on the account: the server reads them there, never from the token.
    for (const c of Object.values(U)) {
      await sql(`insert into "User" (id, "userType", "displayName", "accountStatus", "updatedAt", "portalUser", "aclPermissions") values ($1,$2,$3,'active',now(),$4,$5)
        on conflict (id) do update set "aclPermissions" = excluded."aclPermissions", "accountStatus" = 'active', "portalUser" = excluded."portalUser"`,
        [c.sub, c.userType, `Synthetic ${c.sub.replace('e2e_ak_', '').replace(/_/g, ' ')}`, c.portalUser === true, c.aclPermissions ?? []]);
    }
  });

  test('the backend runs with the staff knowledge API on and no customer assistant route (journey 24)', async () => {
    expect((await api('GET', `${BASE}/me`, U.viewer)).status).toBe(200);
    for (const p of ['/assistant', '/assistant/chat', '/assistant/message', '/assistant/messages', '/assistant/ask', '/assistant/conversations', '/assistant/public', '/assistant/member', '/ai/assistant', '/flexi', '/flexi/chat']) {
      for (const method of ['GET', 'POST']) {
        const r = await fetch(`${API}${p}`, { method, headers: { 'content-type': 'application/json', authorization: `Bearer ${tokenOf(U.outsider)}` }, ...(method === 'POST' ? { body: JSON.stringify({ message: 'hello' }) } : {}) });
        expect(r.status, `${method} ${p}`).toBe(404);
      }
    }
  });

  test('hidden from people without a knowledge permission; typing the address does not get in (journey 20)', async ({ browser }) => {
    const visit = async (c: Claims) => { const context = await browser.newContext(); const page = await context.newPage(); await signIn(page, c); return { context, page }; };
    // A restricted administrator: no menu entry, sent away from the address, refused by the server.
    const restricted = await visit(U.restrictedAdmin);
    await restricted.page.goto('/admin/users');
    await expect(restricted.page.locator('nav').first()).toBeVisible();
    await expect(restricted.page.locator(`a[href^="${HOME}"]`)).toHaveCount(0);
    await restricted.page.goto(`${HOME}?view=library`);
    await expect(restricted.page.getByTestId('ak-root')).toHaveCount(0);
    await expect(restricted.page.getByTestId('ak-library')).toHaveCount(0);
    expect((await api('GET', `${BASE}/articles`, U.restrictedAdmin)).status).toBe(403);
    await shot(restricted.page, '20-restricted-admin-direct-navigation');
    await restricted.context.close();
    // A super-admin without a knowledge permission by name: no menu entry, "no access", and no knowledge requested.
    const root = await visit(U.root);
    const asked: string[] = [];
    root.page.on('request', r => { if (r.url().includes(BASE)) asked.push(new URL(r.url()).pathname.replace(BASE, '')); });
    await root.page.goto(HOME);
    await expect(root.page.getByTestId('ak-denied')).toBeVisible();
    await expect(root.page.getByTestId('ak-root')).toHaveCount(0);
    await expect(root.page.locator(`a[href^="${HOME}"]`)).toHaveCount(0);
    expect([...new Set(asked)]).toEqual(['/me']);
    await shot(root.page, '20-super-admin-no-access');
    await root.context.close();
    // Not staff: the portal does not show the admin area at all, and the server refuses.
    const outsider = await visit(U.outsider);
    await outsider.page.goto(HOME);
    await expect(outsider.page.getByTestId('ak-root')).toHaveCount(0);
    await expect(outsider.page.getByTestId('ak-library')).toHaveCount(0);
    expect((await api('GET', `${BASE}/me`, U.outsider)).status).toBe(403);
    expect((await fetch(`${API}${BASE}/me`)).status).toBe(401);
    await outsider.context.close();
    // A viewer gets in, sees the menu entry, and is told why each writing action is not theirs.
    const viewer = await visit(U.viewer);
    await viewer.page.goto(`${HOME}?view=library`);
    await expect(viewer.page.getByTestId('ak-library')).toBeVisible();
    await expect(viewer.page.locator(`a[href^="${HOME}"]`).first()).toBeVisible();
    await expect(viewer.page.getByTestId('ak-new')).toBeDisabled();
    await expect(viewer.page.getByTestId('ak-new-why')).toContainText(en['ak.scope.knowledge_author']);
    await expect(viewer.page.getByTestId('ak-customer-off')).toBeVisible();
    await viewer.context.close();
  });

  test('an author creates an article and saves a draft; a second editor causes a clear conflict (journeys 1, 2)', async ({ page }) => {
    const b = body(`demo-${run}-first`);
    await signIn(page, U.author);
    await page.goto(`${HOME}?view=library`);
    await page.getByTestId('ak-new').click();
    await expect(page.getByTestId('ak-new-article')).toBeVisible();
    // Validation before anything is sent.
    await page.getByTestId('ak-create').click();
    await expect(page.getByText(en['ak.f.required']).first()).toBeVisible();
    await page.getByTestId('ak-f-key').fill(b.key);
    await page.getByTestId('ak-f-category').selectOption('KB-01');
    await page.getByTestId('ak-f-title').fill(b.payload.translations[0].title);
    await page.getByTestId('ak-f-question').fill(b.question);
    await page.getByTestId('ak-f-answer').fill('<b>First</b> wording <script>window.__akXss = 1</script>');
    await page.getByTestId('ak-f-keywords').fill(b.payload.translations[0].keywords.join('\n'));
    await page.getByTestId('ak-f-product').selectOption('company_info');
    await page.getByTestId('ak-f-source').fill('synthetic e2e source');
    await page.getByTestId('ak-f-verified').fill('2026-12-20');
    // The preview shows the text as typed: markup is not run.
    await expect(page.getByTestId('ak-preview-answer')).toHaveText('<b>First</b> wording <script>window.__akXss = 1</script>');
    expect(await page.evaluate(() => (window as any).__akXss)).toBeUndefined();
    await shot(page, '01-new-article');
    await page.getByTestId('ak-create').click();
    await status(page, 'draft');
    await expect(page.getByTestId('ak-article-key')).toHaveText(b.key);
    await expect(page.getByTestId('ak-synthetic').first()).toBeVisible();
    const articleId = new URL(page.url()).searchParams.get('article')!;
    const full = await ok('GET', `${BASE}/articles/${articleId}`, U.viewer);
    first = { articleId, versionId: full.versions[0].id, key: b.key, question: b.question, answer: b.answer };

    // Journey 2: edit, see the unsaved note, save, and find it again after a reload.
    await page.getByTestId('ak-f-answer').fill(b.answer);
    await expect(page.getByTestId('ak-unsaved')).toBeVisible();
    await expect(page.getByTestId('ak-why-submit')).toHaveText(en['ak.why.unsaved']);
    await page.getByTestId('ak-save').click();
    await expect(page.getByTestId('ak-unsaved')).toHaveCount(0);
    await page.reload();
    await expect(page.getByTestId('ak-f-answer')).toHaveValue(b.answer);
    await shot(page, '02-draft-saved');

    // Someone else saves the same version meanwhile: this editor is told, and their typing is not thrown away.
    await ok('PUT', `${BASE}/versions/${first.versionId}`, U.author, { sourceVersion: 'changed elsewhere', expectedRevision: await rev(first.versionId, articleId) });
    await page.getByTestId('ak-f-title').fill(`${b.payload.translations[0].title} edited`);
    await page.getByTestId('ak-save').click();
    await expect(page.getByTestId('ak-conflict')).toBeVisible();
    await expect(page.getByTestId('ak-f-title')).toHaveValue(`${b.payload.translations[0].title} edited`);
    await shot(page, '02-concurrent-edit-conflict');
    await page.getByTestId('ak-conflict-reload').click();
    await expect(page.getByTestId('ak-conflict')).toHaveCount(0);
    await expect(page.getByTestId('ak-f-title')).toHaveValue(b.payload.translations[0].title);
  });

  test('submit, changes requested with a reason, corrected and resubmitted (journeys 3, 4, 5)', async ({ browser }) => {
    const as = async (c: Claims) => { const context = await browser.newContext(); const page = await context.newPage(); await signIn(page, c); await open(page, first.articleId); return { context, page }; };
    const author = await as(U.author);
    // The author cannot approve their own English text or review their own article: the steps say whose they are.
    await expect(author.page.getByTestId('ak-step-approveEnglish')).toBeDisabled();
    await step(author.page, 'submit');
    await status(author.page, 'pending_review');
    await expect(author.page.getByTestId('ak-locked')).toBeVisible();
    await expect(author.page.getByTestId('ak-f-answer')).toBeDisabled();
    await expect(author.page.getByTestId('ak-step-approve')).toBeDisabled();
    await expect(author.page.getByTestId('ak-why-approve')).toContainText(en['ak.scope.knowledge_review']);
    // ... and the server says the same if asked directly.
    expect((await api('POST', `${BASE}/versions/${first.versionId}/approve`, U.author, {})).status).toBe(403);
    await author.context.close();

    const reviewer = await as(U.reviewer);
    // It is in the reviewer's queue.
    await reviewer.page.goto(`${HOME}?view=review`);
    await expect(reviewer.page.getByTestId('ak-review')).toBeVisible();
    await expect(reviewer.page.locator(`[data-testid="ak-row"][data-key="${first.key}"]`)).toBeVisible();
    await shot(reviewer.page, '03-review-queue');
    await reviewer.page.locator(`[data-testid="ak-row"][data-key="${first.key}"]`).getByTestId('ak-row-open').click();
    await status(reviewer.page, 'pending_review');
    // A reason is required.
    await reviewer.page.getByTestId('ak-step-request-changes').click();
    await reviewer.page.getByTestId('ak-reason-confirm').click();
    await expect(reviewer.page.getByText(en['ak.act.reason.required'])).toBeVisible();
    await reviewer.page.getByTestId('ak-reason').fill('Synthetic review note: say where to find it.');
    await shot(reviewer.page, '04-request-changes');
    await reviewer.page.getByTestId('ak-reason-confirm').click();
    await status(reviewer.page, 'changes_requested');
    await reviewer.context.close();

    const again = await as(U.author);
    await status(again.page, 'changes_requested');
    await again.page.getByRole('tab', { name: new RegExp(en['ak.art.tab.history']) }).click();
    await expect(again.page.getByTestId('ak-history')).toContainText('Synthetic review note: say where to find it.');
    await expect(again.page.getByTestId('ak-history')).toContainText('Synthetic reviewer');
    await expect(again.page.getByTestId('ak-history')).toContainText('EAT');
    await again.page.getByRole('tab', { name: en['ak.art.tab.content'] }).click();
    await again.page.getByTestId('ak-f-alt').fill(`Where is ${word()}?`);
    await again.page.getByTestId('ak-save').click();
    await expect(again.page.getByTestId('ak-unsaved')).toHaveCount(0);
    await step(again.page, 'submit');
    await status(again.page, 'pending_review');
    await shot(again.page, '05-resubmitted');
    await again.context.close();
  });

  test('approved by a reviewer, English approved by a different person, published, and served by the simulator (journeys 6, 7, 8)', async ({ browser }) => {
    const as = async (c: Claims) => { const context = await browser.newContext(); const page = await context.newPage(); await signIn(page, c); await open(page, first.articleId); return { context, page }; };
    const reviewer = await as(U.reviewer);
    await step(reviewer.page, 'approve');
    await status(reviewer.page, 'approved');
    // A reviewer without the publish permission is told so.
    await expect(reviewer.page.getByTestId('ak-step-publish')).toBeDisabled();
    await expect(reviewer.page.getByTestId('ak-why-publish')).toContainText(en['ak.scope.knowledge_publish']);
    await shot(reviewer.page, '06-approved');
    await reviewer.context.close();

    // Nothing can be published until a language's words are approved: the server says so, in words.
    const publisher = await as(U.publisher);
    await step(publisher.page, 'publish');
    await expect(publisher.page.getByTestId('ak-step-error')).toHaveText(en['ak.err.no_approved_language']);
    await publisher.page.keyboard.press('Escape');
    await status(publisher.page, 'approved');
    await publisher.context.close();

    const words = await as(U.translationReviewer);
    await step(words.page, 'approveEnglish');
    await expect(words.page.getByTestId('ak-lang-en').first()).toHaveAttribute('data-view', 'approved');
    await words.context.close();

    const publish = await as(U.publisher);
    await step(publish.page, 'publish');
    await status(publish.page, 'published');
    await expect(publish.page.getByTestId('ak-locked')).toHaveCount(0); // a publisher is not an author: the read-only note is the other one
    await shot(publish.page, '07-published');
    // Journey 8: the simulator finds it and would show it.
    await simulate(publish.page, first.question, async p => { await p.getByTestId('ak-pg-expect-kind').selectOption('answer'); await p.getByTestId('ak-pg-expect-key').fill(first.key); });
    await expect(publish.page.getByTestId('ak-pg-a')).toHaveAttribute('data-kind', 'answer');
    await expect(publish.page.getByTestId('ak-pg-answer')).toHaveText(first.answer);
    await expect(publish.page.getByTestId('ak-pg-matched')).toHaveText(first.key);
    await expect(publish.page.getByTestId('ak-pg-display')).toHaveAttribute('data-served', 'true');
    // AI-2D2: served in the simulation, and still not customer eligible: the record is synthetic and there is no customer channel.
    await expect(publish.page.getByTestId('ak-pg-class')).toHaveAttribute('data-class', 'simulation_only');
    await expect(publish.page.getByTestId('ak-pg-class')).toHaveAttribute('data-customer-eligible', 'false');
    await expect(publish.page.getByTestId('ak-pg-class')).toContainText('Simulation only');
    await expect(publish.page.getByTestId('ak-pg-class-checks').locator('[data-check="channel"]')).toHaveAttribute('data-pass', 'false');
    await expect(publish.page.getByText('Customer-eligible response')).toHaveCount(0);
    await expect(publish.page.getByTestId('ak-pg-points')).toContainText('/ 100');
    await expect(publish.page.getByTestId('ak-pg-points-hint')).toContainText('not a probability');
    await expect(publish.page.getByTestId('ak-playground')).not.toContainText('%');
    await expect(publish.page.getByTestId('ak-pg-check')).toHaveCount(2);
    for (const row of await publish.page.getByTestId('ak-pg-check').all()) await expect(row).toHaveAttribute('data-pass', 'true');
    await expect(publish.page.getByTestId('ak-pg-b')).toContainText('synthetic e2e source');
    await shot(publish.page, '08-simulator-answer');
    await publish.context.close();
  });

  test('a newer version is scheduled; the earlier one keeps answering until the start date, then is replaced (journeys 9, 10, 11, 12)', async ({ browser }) => {
    const as = async (c: Claims) => { const context = await browser.newContext(); const page = await context.newPage(); await signIn(page, c); await open(page, first.articleId); return { context, page }; };
    const newAnswer = `Synthetic second wording ${word()} ${word()}.`;
    const author = await as(U.author);
    // Approved text is immutable: the published version's fields are locked, and the server refuses a direct edit.
    await expect(author.page.getByTestId('ak-f-answer')).toBeDisabled();
    expect((await api('PUT', `${BASE}/versions/${first.versionId}/translations/en`, U.author, { title: 'Changed', question: first.question, answer: 'Changed after approval', alternativeQuestions: [], keywords: [], expectedRevision: await rev(first.versionId, first.articleId) })).status).toBe(409);
    await step(author.page, 'newVersion');
    await expect(author.page.getByTestId('ak-article')).toHaveAttribute('data-version', '2');
    await status(author.page, 'draft');
    await author.page.getByTestId('ak-f-answer').fill(newAnswer);
    const start = new Date(Date.now() + 3 * 86_400_000 + 3 * 3_600_000).toISOString().slice(0, 16); // three days from now, as East Africa Time
    await author.page.getByTestId('ak-f-effective').fill(start);
    await author.page.getByTestId('ak-save').click();
    await expect(author.page.getByTestId('ak-unsaved')).toHaveCount(0);
    await step(author.page, 'submit');
    await status(author.page, 'pending_review');
    firstV2 = new URL(author.page.url()).searchParams.get('v')!;
    await shot(author.page, '09-new-version');
    // The two versions side by side.
    await author.page.getByRole('tab', { name: en['ak.art.tab.compare'] }).click();
    await expect(author.page.getByTestId('ak-compare')).toBeVisible();
    await expect(author.page.locator('[data-testid="ak-cmp-row"][data-changed="true"]').first()).toBeVisible();
    await expect(author.page.getByTestId('ak-compare')).toContainText(newAnswer);
    await shot(author.page, '09-compare-versions');
    await author.context.close();

    await ok('POST', `${BASE}/versions/${firstV2}/translations/en/approve`, U.translationReviewer, { expectedRevision: await rev(firstV2, first.articleId) });
    await ok('POST', `${BASE}/versions/${firstV2}/approve`, U.reviewer, { expectedRevision: await rev(firstV2, first.articleId) });

    const publisher = await as(U.publisher);
    await publisher.page.getByTestId('ak-version-pick').selectOption(firstV2);
    await status(publisher.page, 'approved');
    // A start date in the future: it is scheduled, not published now, and the page says why.
    await expect(publisher.page.getByTestId('ak-step-publish')).toBeDisabled();
    await expect(publisher.page.getByTestId('ak-why-publish')).toHaveText(en['ak.why.future']);
    await step(publisher.page, 'schedule');
    await status(publisher.page, 'scheduled');
    await shot(publisher.page, '10-scheduled');
    await publisher.page.goto(`${HOME}?view=review&queue=scheduled`);
    await expect(publisher.page.locator(`[data-testid="ak-row"][data-key="${first.key}"]`)).toBeVisible();
    // Journey 11: until then the earlier version is still the answer.
    await simulate(publisher.page, first.question);
    await expect(publisher.page.getByTestId('ak-pg-answer')).toHaveText(first.answer);
    await expect(publisher.page.getByTestId('ak-pg-b')).toContainText('1');
    await shot(publisher.page, '11-earlier-version-still-served');

    // Journey 12: the start date arrives. Time is moved in the isolated test database only (no clock is changed and no switch is touched).
    await sql('update "AssistantArticleVersion" set "effectiveAt" = now() - interval \'1 minute\' where id = $1', [firstV2]);
    await simulate(publisher.page, first.question);
    await expect(publisher.page.getByTestId('ak-pg-answer')).toHaveText(newAnswer);
    await open(publisher.page, first.articleId);
    await expect(publisher.page.getByTestId('ak-article')).toHaveAttribute('data-version', '2');
    await expect(publisher.page.getByTestId('ak-state').first()).toHaveAttribute('data-state', 'published');
    await expect(publisher.page.getByTestId('ak-version-pick')).toContainText(en['ak.state.archived']);
    await shot(publisher.page, '12-replacement-in-force');
    await publisher.context.close();
    first.answer = newAnswer;
  });

  test('suspended content is not served; it comes back through the approved steps (journeys 13, 14, 15)', async ({ page }) => {
    await signIn(page, U.publisher);
    await open(page, first.articleId);
    await step(page, 'suspend', 'Synthetic reason: checking the wording.');
    await expect(page.getByTestId('ak-state').first()).toHaveAttribute('data-state', 'suspended');
    await shot(page, '13-suspended');
    await simulate(page, first.question);
    await expect(page.getByTestId('ak-pg-a')).not.toHaveAttribute('data-kind', 'answer');
    await expect(page.getByTestId('ak-pg-a')).not.toContainText(first.answer);
    await expect(page.getByTestId('ak-pg-display')).toHaveAttribute('data-served', 'false');
    await shot(page, '14-suspended-not-served');
    await open(page, first.articleId);
    await step(page, 'resume');
    await expect(page.getByTestId('ak-state').first()).toHaveAttribute('data-state', 'published');
    await simulate(page, first.question);
    await expect(page.getByTestId('ak-pg-answer')).toHaveText(first.answer);
    // Withdrawn for good, then restored: a NEW draft that goes through review again, never straight back to customers.
    await open(page, first.articleId);
    await step(page, 'withdraw', 'Synthetic reason: no longer correct.');
    await expect(page.getByTestId('ak-state').first()).toHaveAttribute('data-state', 'withdrawn');
    await expect(page.getByTestId('ak-step-restore')).toBeDisabled();
    await expect(page.getByTestId('ak-why-restore')).toContainText(en['ak.scope.knowledge_author']);
    await page.context().clearCookies();
    const context = await page.context().browser()!.newContext();
    const author = await context.newPage();
    await signIn(author, U.author);
    await open(author, first.articleId);
    await step(author, 'restore');
    await expect(author.getByTestId('ak-article')).toHaveAttribute('data-version', '3');
    await status(author, 'draft');
    await author.getByRole('tab', { name: new RegExp(en['ak.art.tab.history']) }).click();
    for (const action of ['created', 'submit', 'request_changes', 'approve', 'translation_approved', 'publish', 'schedule', 'suspend', 'resume', 'withdraw']) {
      await expect(author.locator(`[data-testid="ak-history-row"][data-action="${action}"]`).first(), action).toBeVisible();
    }
    await shot(author, '15-restored-as-new-draft-with-history');
    await simulate(author, first.question);
    await expect(author.getByTestId('ak-pg-a')).not.toContainText(first.answer);
    await context.close();
  });

  test('a translation is written, cannot be approved by its writer, and is approved by someone else (journeys 16, 17, 18)', async ({ browser }) => {
    const made = await make('translate', 'published');
    await ok('PUT', `${BASE}/versions/${made.versionId}/translations/en`, U.author, { title: 'x', question: 'x', answer: 'x', alternativeQuestions: [], keywords: [], expectedRevision: 0 }).catch(() => null);
    const as = async (c: Claims, extra = '&tab=translation') => { const context = await browser.newContext(); const page = await context.newPage(); await signIn(page, c); await open(page, made.articleId, extra); return { context, page }; };
    const translator = await as(U.translator);
    // It is listed as missing a Kiswahili text.
    await translator.page.goto(`${HOME}?view=translations&status=missing`);
    await expect(translator.page.locator(`[data-testid="ak-row"][data-key="${made.key}"]`)).toBeVisible();
    await shot(translator.page, '16-translation-centre');
    await translator.page.locator(`[data-testid="ak-row"][data-key="${made.key}"]`).getByTestId('ak-row-open').click();
    await expect(translator.page.getByTestId('ak-translation')).toBeVisible();
    await expect(translator.page.getByTestId('ak-tr-en-answer')).toHaveText(made.answer);
    // The text below is a made-up test string, not a translation: it is marked as such.
    await translator.page.getByTestId('ak-tr-title').fill('[SW pending review] synthetic title');
    await translator.page.getByTestId('ak-tr-question').fill('[SW pending review] synthetic question');
    await translator.page.getByTestId('ak-tr-answer').fill('[SW pending review] synthetic answer {extra}');
    // A placeholder the English does not have is caught before saving.
    await expect(translator.page.getByTestId('ak-ph-bad')).toContainText('{extra}');
    await expect(translator.page.getByTestId('ak-tr-send')).toBeDisabled();
    await translator.page.getByTestId('ak-tr-answer').fill('[SW pending review] synthetic answer');
    await expect(translator.page.getByTestId('ak-ph-bad')).toHaveCount(0);
    await shot(translator.page, '16-translation-side-by-side');
    await translator.page.getByTestId('ak-tr-send').click();
    await expect(translator.page.getByTestId('ak-lang-sw').first()).toHaveAttribute('data-view', 'pending_native_review');
    // Journey 18: a translator has no approval permission, and the server refuses the writer in any case.
    await expect(translator.page.getByTestId('ak-tr-approve')).toBeDisabled();
    await expect(translator.page.getByTestId('ak-tr-approve-why')).toContainText(en['ak.scope.knowledge_translation_review']);
    await translator.context.close();
    await sql(`update "User" set "aclPermissions" = $2 where id = $1`, [U.translator.sub, ['knowledge_view', 'knowledge_translate', 'knowledge_translation_review']]);
    const both = await as(U.translator);
    await both.page.getByTestId('ak-tr-approve').click();
    await both.page.getByRole('alertdialog').getByRole('button', { name: en['ak.tr.approve'], exact: true }).click();
    await expect(both.page.getByTestId('ak-tr-error')).toHaveText(en['ak.err.translator_cannot_approve_own_text']);
    await expect(both.page.getByTestId('ak-lang-sw').first()).toHaveAttribute('data-view', 'pending_native_review');
    await shot(both.page, '18-self-approval-refused');
    await both.context.close();
    await sql(`update "User" set "aclPermissions" = $2 where id = $1`, [U.translator.sub, U.translator.aclPermissions]);

    // Until it is approved, a Kiswahili enquiry gets the approved English with a notice, never the unapproved text.
    const reviewer = await as(U.translationReviewer);
    await simulate(reviewer.page, made.question, async p => { await p.getByTestId('ak-pg-locale').selectOption('sw'); });
    await expect(reviewer.page.getByTestId('ak-pg-answer')).toHaveText(made.answer);
    await expect(reviewer.page.getByTestId('ak-pg-notice')).toBeVisible();
    await expect(reviewer.page.getByTestId('ak-pg-a')).not.toContainText('synthetic answer');
    // Journey 17: a different person approves.
    await open(reviewer.page, made.articleId, '&tab=translation');
    await reviewer.page.goto(`${HOME}?view=review&queue=translation`);
    await expect(reviewer.page.locator(`[data-testid="ak-row"][data-key="${made.key}"]`)).toBeVisible();
    await open(reviewer.page, made.articleId, '&tab=translation');
    await reviewer.page.getByTestId('ak-tr-approve').click();
    await reviewer.page.getByRole('alertdialog').getByRole('button', { name: en['ak.tr.approve'], exact: true }).click();
    await expect(reviewer.page.getByTestId('ak-lang-sw').first()).toHaveAttribute('data-view', 'approved');
    await expect(reviewer.page.locator('[data-testid="ak-history-row"][data-action="translation_approved"]').first()).toBeVisible();
    await shot(reviewer.page, '17-translation-approved-by-another-person');
    await simulate(reviewer.page, made.question, async p => { await p.getByTestId('ak-pg-locale').selectOption('sw'); });
    await expect(reviewer.page.getByTestId('ak-pg-answer')).toHaveText('[SW pending review] synthetic answer');
    await expect(reviewer.page.getByTestId('ak-pg-notice')).toHaveCount(0);
    await reviewer.context.close();
  });

  test('sensitive content needs a checked source and three different people; it is never served in another language (journey 19)', async ({ browser }) => {
    const as = async (c: Claims, id: string) => { const context = await browser.newContext(); const page = await context.newPage(); await signIn(page, c); await open(page, id); return { context, page }; };
    // No verified source: the reviewer cannot approve.
    const unverified = await make('sensitive-unverified', 'pending_review', { categoryKey: 'KB-20', productKey: 'terms', sourceVerifiedAt: null });
    const r1 = await as(U.reviewer, unverified.articleId);
    await expect(r1.page.getByTestId('ak-sensitive-note')).toBeVisible();
    await expect(r1.page.getByTestId('ak-unverified')).toBeVisible();
    await step(r1.page, 'approve');
    await expect(r1.page.getByTestId('ak-step-error')).toHaveText(en['ak.err.source_verification_required']);
    await shot(r1.page, '19-sensitive-needs-verified-source');
    await r1.context.close();
    // Verified: the person who approved it cannot also publish it.
    const made = await make('sensitive', 'pending_review', { categoryKey: 'KB-20', productKey: 'terms' });
    const both = await as(U.reviewerPublisher, made.articleId);
    await step(both.page, 'approve');
    await status(both.page, 'approved');
    await step(both.page, 'publish');
    await expect(both.page.getByTestId('ak-step-error')).toHaveText(en['ak.err.independent_publisher_required']);
    await shot(both.page, '19-sensitive-independent-publisher');
    await both.context.close();
    // It waits in the "sensitive, needs a different publisher" queue; the publisher publishes it.
    const publisher = await as(U.publisher, made.articleId);
    await publisher.page.goto(`${HOME}?view=review&queue=sensitive`);
    await expect(publisher.page.locator(`[data-testid="ak-row"][data-key="${made.key}"]`)).toBeVisible();
    await open(publisher.page, made.articleId);
    await step(publisher.page, 'publish');
    await status(publisher.page, 'published');
    // Kiswahili enquiry, no approved Kiswahili text: support fallback, not the English answer.
    await simulate(publisher.page, made.question, async p => { await p.getByTestId('ak-pg-locale').selectOption('sw'); });
    await expect(publisher.page.getByTestId('ak-pg-a')).toHaveAttribute('data-kind', 'handoff');
    await expect(publisher.page.getByTestId('ak-pg-a')).not.toContainText(made.answer);
    await expect(publisher.page.getByTestId('ak-pg-fallback')).toHaveText(en['ak.yes']);
    await shot(publisher.page, '19-sensitive-own-language-only');
    await publisher.context.close();
  });

  test('a switched-off feature and an unconfirmed product limit what Flexi may say; the simulator changes nothing (journeys 21, 22, 23)', async ({ page }) => {
    const gyms = await make('gyms', 'published', { categoryKey: 'KB-04', productKey: 'gym_directory' });
    const pay = await make('pay', 'published', { categoryKey: 'KB-06', productKey: 'payments', sensitivity: 'commercial' });
    await signIn(page, U.viewer);
    const before = { products: await ok('GET', `${BASE}/products`, U.viewer), articles: await ok('GET', `${BASE}/articles?limit=200`, U.viewer), events: (await sql('select count(*)::int as n from "AssistantArticleEvent"', [])).rows[0].n };

    // Journey 21: the gym directory's switches are off here, so its article is not shown.
    await simulate(page, gyms.question);
    await expect(page.getByTestId('ak-pg-a')).not.toHaveAttribute('data-kind', 'answer');
    await expect(page.getByTestId('ak-pg-a')).not.toContainText(gyms.answer);
    await expect(page.getByTestId('ak-pg-restrictions')).toContainText(gyms.key);
    await expect(page.getByTestId('ak-pg-allowed')).toHaveAttribute('data-allowed', 'false');
    await shot(page, '21-feature-off');
    // ... and assuming them on, for this one request, shows what would happen.
    const controls = (before.products.products as any[]).find(p => p.productKey === 'gym_directory').controls as string[];
    await simulate(page, gyms.question, async p => {
      for (const name of controls) await p.getByTestId(`ak-pg-switch-${name}`).selectOption('yes');
      await p.getByTestId('ak-pg-sim-product').selectOption('gym_directory');
      await p.getByTestId('ak-pg-sim-class').selectOption('LIVE');
      await p.getByTestId('ak-pg-sim-level').selectOption('educational');
      await p.getByTestId('ak-pg-pilot').selectOption('yes'); await p.getByTestId('ak-pg-eligible').selectOption('yes'); await p.getByTestId('ak-pg-commercial').selectOption('yes');
    });
    await expect(page.getByTestId('ak-pg-a')).toHaveAttribute('data-kind', 'answer');
    await expect(page.getByTestId('ak-pg-answer')).toHaveText(gyms.answer);
    await shot(page, '21-feature-assumed-on-for-one-request');

    // AI-2D3: the proposed educational pilot can be assumed for one request. It lists 13 areas and what stays restricted;
    // payments is kept restricted, so its article is still not shown; and the tick is a simulation, never a setting.
    await simulate(page, pay.question, async p => {
      await expect(p.getByTestId('ak-pg-proposal')).toContainText('simulation only');
      await p.getByTestId('ak-pg-proposal-on').check();
      await p.getByTestId('ak-pg-proposal-detail').locator('summary').click();
      await expect(p.getByTestId('ak-pg-proposal-area')).toHaveCount(13);
      await expect(p.getByTestId('ak-pg-proposal-kept')).toHaveCount(13);
    });
    await expect(page.getByTestId('ak-pg-a')).not.toHaveAttribute('data-kind', 'answer');
    await expect(page.getByTestId('ak-pg-a')).not.toContainText(pay.answer);
    await shot(page, '22-proposed-pilot-keeps-payments-restricted');
    await page.getByTestId('ak-pg-proposal-on').uncheck();

    // Journey 22: payments is not commercially confirmed, so its article is not shown; the register says so, read-only.
    await simulate(page, pay.question);
    await expect(page.getByTestId('ak-pg-a')).not.toHaveAttribute('data-kind', 'answer');
    await expect(page.getByTestId('ak-pg-a')).not.toContainText(pay.answer);
    await expect(page.getByTestId('ak-pg-confirmation')).toContainText(en['ak.pr.conf.unconfirmed']);
    await shot(page, '22-unconfirmed-product');
    await page.goto(`${HOME}?view=products`);
    await expect(page.getByTestId('ak-products-readonly')).toBeVisible();
    await expect(page.getByTestId('ak-product')).toHaveCount(25);
    await expect(page.locator('[data-testid="ak-product"][data-key="payments"]')).toHaveAttribute('data-confirmation', 'unconfirmed');
    await expect(page.locator('[data-testid="ak-product"][data-key="support"]')).toHaveAttribute('data-confirmation', 'confirmed');
    await expect(page.getByTestId('ak-pr-confirmed')).toHaveAttribute('data-value', '1');
    // Read-only: nothing to switch, tick or type in, only "Details".
    await expect(page.getByTestId('ak-products').locator('input, select, textarea, [role="switch"]')).toHaveCount(0);
    await shot(page, '22-product-register');
    await page.locator('[data-testid="ak-product"][data-key="payments"]').getByTestId('ak-product-open').click();
    await expect(page.getByTestId('ak-product-detail')).toBeVisible();
    await expect(page.getByTestId('ak-product-detail').locator('input, select, textarea, button')).toHaveCount(0);
    await shot(page, '22-product-detail');

    // Journey 23: after all those assumptions, the real register, the articles and the audit trail are exactly as before.
    const after = { products: await ok('GET', `${BASE}/products`, U.viewer), articles: await ok('GET', `${BASE}/articles?limit=200`, U.viewer), events: (await sql('select count(*)::int as n from "AssistantArticleEvent"', [])).rows[0].n };
    expect(after.products).toEqual(before.products);
    expect(after.articles).toEqual(before.articles);
    expect(after.events).toBe(before.events);
    expect((await sql('select "aclPermissions" from "User" where id = $1', [U.viewer.sub])).rows[0].aclPermissions).toEqual(['knowledge_view']);
  });

  test('dashboard, library filters, readiness and the permission screen', async ({ page, browser }) => {
    await signIn(page, U.viewer);
    await page.goto(HOME);
    await expect(page.getByTestId('ak-overview')).toBeVisible();
    // Everything this run made is synthetic: it is counted apart and the operational totals stay at what is real.
    const overview = await ok('GET', `${BASE}/overview`, U.viewer);
    await expect(page.getByTestId('ak-ov-real-total')).toHaveAttribute('data-value', String(overview.knowledge.articles));
    await expect(page.getByTestId('ak-ov-synthetic-total')).toHaveAttribute('data-value', String(overview.synthetic.articles));
    expect(overview.synthetic.articles).toBeGreaterThanOrEqual(6);
    await expect(page.getByTestId('ak-ov-planned')).toHaveAttribute('data-value', '100');
    await expect(page.getByTestId('ak-ov-ready')).toHaveAttribute('data-value', '43');
    await expect(page.getByTestId('ak-ov-blocked')).toHaveAttribute('data-value', '57');
    await expect(page.getByTestId('ak-ov-products')).toHaveAttribute('data-value', '24');
    await expect(page.getByTestId('ak-ov-usage')).toHaveText(en['ak.ov.usage.none']);
    await expect(page.getByTestId('ak-my-permissions')).toHaveText(en['ak.scope.knowledge_view']);
    await shot(page, '30-overview');

    // Library: server-side search and filters, kept in the address.
    await page.getByRole('tab', { name: en['ak.tab.library'] }).click();
    await page.getByTestId('ak-search').fill(`demo-${run}`);
    await expect(page).toHaveURL(new RegExp(`q=demo-${run}`));
    await expect(page.locator('[data-testid="ak-row"]').first()).toBeVisible();
    const total = async () => Number((await page.getByTestId('ak-list-total').innerText()).split(' ')[0]);
    const all = await total();
    expect(all).toBeGreaterThanOrEqual(6);
    await page.getByTestId('ak-filter-product').selectOption('payments');
    await expect(page).toHaveURL(/product=payments/);
    await expect(page.locator('[data-testid="ak-row"]')).toHaveCount(1);
    await expect(page.locator('[data-testid="ak-row"]')).toHaveAttribute('data-key', `demo-${run}-pay`);
    await page.reload();
    await expect(page.getByTestId('ak-filter-product')).toHaveValue('payments');
    await expect(page.locator('[data-testid="ak-row"]')).toHaveCount(1);
    await page.getByTestId('ak-filter-product').selectOption('');
    await page.getByTestId('ak-filter-sensitive').selectOption('true');
    await expect.poll(total).toBeLessThan(all);
    await page.getByTestId('ak-filter-sensitive').selectOption('');
    await page.getByTestId('ak-filter-language').selectOption('sw_approved');
    await expect(page.locator('[data-testid="ak-row"]')).toHaveCount(1);
    await expect(page.locator('[data-testid="ak-row"]')).toHaveAttribute('data-key', `demo-${run}-translate`);
    await page.getByTestId('ak-filter-language').selectOption('');
    await page.getByTestId('ak-filter-records').selectOption('real');
    await expect(page.getByTestId('ak-list-empty')).toBeVisible();
    await page.getByTestId('ak-clear').click();
    await expect(page.getByTestId('ak-search')).toHaveValue('');
    await page.getByTestId('ak-search').fill(`demo-${run}`);
    await expect(page.locator('[data-testid="ak-row"]').first()).toBeVisible();
    await shot(page, '31-library');
    // Back returns to the list as it was.
    await page.locator('[data-testid="ak-row"]').first().getByTestId('ak-row-open').click();
    await expect(page.getByTestId('ak-article')).toBeVisible();
    await page.goBack();
    await expect(page.getByTestId('ak-library')).toBeVisible();
    await expect(page.getByTestId('ak-search')).toHaveValue(`demo-${run}`);

    // Readiness: planning data, kept apart from articles; the totals are the inventory's own.
    await page.goto(`${HOME}?view=readiness`);
    await expect(page.getByTestId('ak-rd-planning')).toBeVisible();
    for (const [id, value] of [['planned', '100'], ['drafted', '0'], ['ready', '43'], ['blocked', '57'], ['returned', '5']]) await expect(page.getByTestId(`ak-rd-${id}`)).toHaveAttribute('data-value', value);
    await expect(page.getByTestId('ak-rd-row')).toHaveCount(100);
    await page.getByTestId('ak-rd-filter-readiness').selectOption('ready_to_draft');
    await expect(page.getByTestId('ak-rd-row')).toHaveCount(43);
    await expect(page).toHaveURL(/readiness=ready_to_draft/);
    await shot(page, '32-readiness');
    // AI-2D3: the business decisions that hold questions, the one that blocks most first; filter by decision and by stage.
    await page.goto(`${HOME}?view=readiness`);
    await expect(page.getByTestId('ak-rd-decisions')).toBeVisible();
    await expect(page.getByTestId('ak-rd-decision')).toHaveCount(19);
    const blockedCounts = await page.getByTestId('ak-rd-decision').evaluateAll(rows => rows.map(r => Number(r.getAttribute('data-blocked'))));
    expect(blockedCounts.reduce((a, b) => a + b, 0)).toBe(57);
    expect([...blockedCounts].sort((a, b) => b - a)).toEqual(blockedCounts);
    await expect(page.getByTestId('ak-rd-decisions')).toContainText('Proposed owners');
    await page.getByTestId('ak-rd-decision-open-KD-17').click();
    await expect(page).toHaveURL(/decision=KD-17/);
    await expect(page.getByTestId('ak-rd-filter-decision')).toHaveValue('KD-17');
    await expect(page.getByTestId('ak-rd-row')).toHaveCount(5);
    await shot(page, '33-readiness-by-decision');
    await page.getByTestId('ak-rd-filter-decision').selectOption('');
    // Awaiting a business decision is not the same as awaiting review: nothing has been written here, so nothing awaits review.
    await page.getByTestId('ak-rd-filter-stage').selectOption('awaiting_decision');
    await expect(page.getByTestId('ak-rd-row')).toHaveCount(57);
    await page.getByTestId('ak-rd-filter-stage').selectOption('awaiting_review');
    await expect(page.getByTestId('ak-rd-row')).toHaveCount(0);
    await page.getByTestId('ak-rd-filter-stage').selectOption('');
    // None of the 100 planned questions was written by this work.
    await expect(page.getByTestId('ak-rd-drafted')).toHaveAttribute('data-value', '0');

    // Permissions: the six are in Portal users. A super-admin can grant all six; a staff member with `users` cannot grant any
    // knowledge permission they do not hold, and never the three approval ones.
    const visit = async (c: Claims) => { const context = await browser.newContext(); const p = await context.newPage(); await signIn(p, c); await p.goto('/admin/users'); return { context, page: p }; };
    const root = await visit(U.root);
    await root.page.getByRole('button', { name: /add|new|invite/i }).first().click();
    for (const scope of ['knowledge_view', 'knowledge_author', 'knowledge_translate', 'knowledge_translation_review', 'knowledge_review', 'knowledge_publish']) {
      await expect(root.page.getByTestId(`scope-toggle-${scope}`).first()).toBeEnabled();
      await expect(root.page.getByTestId(`scope-toggle-${scope}`).first()).toHaveAttribute('aria-pressed', 'false');
    }
    await expect(root.page.getByTestId('knowledge-scopes-hint').first()).toBeVisible();
    await shot(root.page, '33-permissions-super-admin');
    await root.context.close();
    // Staff who manage portal users but are not super-admins get no way to add a person or change permissions on this screen,
    // and the server refuses them if they ask it directly: they cannot hand out a knowledge permission, least of all to themselves.
    const restricted = await visit(U.restrictedAdmin);
    await expect(restricted.page.locator('table, [data-testid="users-no-match"], [data-testid="users-load-error"]').first()).toBeVisible();
    await expect(restricted.page.locator('[data-testid^="scope-toggle-"]')).toHaveCount(0);
    for (const scopes of [['knowledge_view'], ['knowledge_publish'], ['users', 'gyms', 'knowledge_review']]) {
      const asked = await api('PUT', `/admin/portal-users/${U.restrictedAdmin.sub}`, U.restrictedAdmin, { aclPermissions: scopes });
      expect(asked.status, JSON.stringify(scopes)).toBeGreaterThanOrEqual(400);
    }
    // ... nor to someone else: a permission the giver does not hold, and never one of the three approval permissions.
    for (const scope of ['knowledge_author', 'knowledge_translation_review', 'knowledge_review', 'knowledge_publish']) {
      const other = await api('PUT', `/admin/portal-users/${U.viewer.sub}`, U.restrictedAdmin, { aclPermissions: ['knowledge_view', scope] });
      expect(other.status, scope).toBeGreaterThanOrEqual(400);
    }
    expect((await sql('select "aclPermissions" from "User" where id = $1', [U.restrictedAdmin.sub])).rows[0].aclPermissions).toEqual(['users', 'gyms']);
    expect((await sql('select "aclPermissions" from "User" where id = $1', [U.viewer.sub])).rows[0].aclPermissions).toEqual(['knowledge_view']);
    await shot(restricted.page, '33-permissions-restricted-admin');
    await restricted.context.close();
    // No account was given a knowledge permission by this module: only the synthetic accounts made above hold one.
    const holders = (await sql(`select id from "User" where "aclPermissions" && $1::text[] and id not like 'e2e_ak_%' and id not like 'usr_%'`, [['knowledge_view', 'knowledge_author', 'knowledge_translate', 'knowledge_translation_review', 'knowledge_review', 'knowledge_publish']])).rows;
    expect(holders).toEqual([]);
  });

  test('owner review round: dashboard cards, Playground modes, product filters, translation tools, simple accessibility checks', async ({ browser }) => {
    const session = async (b: typeof browser, c: Claims) => { const context = await b.newContext(); const page = await context.newPage(); await signIn(page, c); return { context, page }; };
    const viewer = await session(browser, U.viewer);
    const page = viewer.page;
    // ── Dashboard: six primary indicators that open the list they count; real records only ──
    await page.goto(HOME);
    await expect(page.getByTestId('ak-ov-primary').locator('button')).toHaveCount(6);
    const overview = await ok('GET', `${BASE}/overview`, U.viewer);
    await expect(page.getByTestId('ak-ov-written')).toHaveAttribute('data-value', String(overview.knowledge.articles));
    await expect(page.getByTestId('ak-ov-published')).toHaveAttribute('data-value', String(overview.knowledge.inForce));
    // Synthetic records exist (this run made them) and do not move a readiness figure.
    expect(overview.synthetic.articles).toBeGreaterThan(0);
    // AI-2D2: counts only, from the stored records; no percentage and no progress bar.
    await expect(page.getByTestId('ak-ov-pipeline').getByRole('progressbar')).toHaveCount(0);
    await expect(page.getByTestId('ak-ov-pipeline')).not.toContainText('%');
    for (const id of ['written', 'awaitingReview', 'changesRequested', 'awaitingBusinessDecisions', 'approved', 'publicationReady', 'published', 'customerEligible'] as const)
      await expect(page.getByTestId(`ak-ov-pl-${id}`)).toHaveAttribute('data-value', String(overview.pipeline[id]));
    expect([overview.pipeline.written, overview.pipeline.published, overview.pipeline.customerEligible, overview.pipeline.awaitingBusinessDecisions]).toEqual([0, 0, 0, 57]);
    await expect(page.getByTestId('ak-ov-pl-kiswahili')).toHaveAttribute('data-of', String(overview.knowledge.articles));
    await expect(page.getByTestId('ak-ov-channel-off')).toBeVisible();
    await expect(page.getByTestId('ak-ov-ready')).toHaveAttribute('data-value', '43');
    await expect(page.getByTestId('ak-ov-blocked')).toHaveAttribute('data-value', '57');
    // The synthetic block is collapsed until opened.
    await expect(page.getByTestId('ak-ov-synthetic-total')).toBeHidden();
    await page.getByTestId('ak-ov-synthetic-toggle').click();
    await expect(page.getByTestId('ak-ov-synthetic-total')).toBeVisible();
    await expect(page.getByTestId('ak-ov-att-products')).toHaveAttribute('data-value', '24');
    await expect(page.getByTestId('ak-ov-att-blocked')).toHaveAttribute('data-value', '57');
    // A viewer may not write: the quick action says why instead of failing.
    await expect(page.getByTestId('ak-ov-quick-new')).toBeDisabled();
    await expect(page.getByTestId('ak-ov-quick-new-why')).toBeVisible();
    await shot(page, '40-dashboard');
    await page.getByTestId('ak-ov-blocked').click();
    await expect(page).toHaveURL(/view=readiness.*readiness=blocked|readiness=blocked.*view=readiness/);
    await expect(page.getByTestId('ak-rd-filter-readiness')).toHaveValue('blocked');
    await page.goBack();
    await page.getByTestId('ak-ov-products').click();
    await expect(page).toHaveURL(/filter=awaiting/);
    await expect(page.getByTestId('ak-pr-shown')).toHaveAttribute('data-value', '24');
    await page.goBack();
    await page.getByTestId('ak-ov-written').click();
    await expect(page.getByTestId('ak-filter-records')).toHaveValue('real');
    await page.goBack();
    // Latest activity is short; "View all" pages through every record.
    expect(await page.getByTestId('ak-ov-activity').getByTestId('ak-history-row').count()).toBeLessThanOrEqual(8);
    await page.getByTestId('ak-ov-activity-all').click();
    await expect(page.getByTestId('ak-activity-all')).toBeVisible();
    const events = (await sql('select count(*)::int as n from "AssistantArticleEvent"', [])).rows[0].n;
    await expect(page.getByTestId('ak-activity-count')).toHaveAttribute('data-total', String(events));
    if (events > 50) { await page.getByTestId('ak-activity-more').click(); await expect.poll(async () => Number(await page.getByTestId('ak-activity-count').getAttribute('data-shown'))).toBeGreaterThan(50); }
    await shot(page, '41-activity-all');
    await page.getByTestId('ak-activity-back').click();
    await expect(page.getByTestId('ak-overview')).toBeVisible();

    // ── Product register: filters only choose rows; rows expand; still nothing to change ──
    await page.goto(`${HOME}?view=products`);
    await expect(page.getByTestId('ak-product')).toHaveCount(25);
    await expect(page.getByTestId('ak-pr-legend')).toBeVisible();
    const register = await ok('GET', `${BASE}/products`, U.viewer);
    const pick = async (name: string) => page.getByTestId('ak-pr-filters').getByRole('button', { name: new RegExp(`^${en[`ak.pr.f.${name}`]} \\(`) }).click();
    await pick('awaiting');
    await expect(page.getByTestId('ak-product')).toHaveCount(register.products.filter((p: any) => p.confirmation === 'unconfirmed').length);
    await pick('planned');
    await expect(page.getByTestId('ak-product')).toHaveCount(register.products.filter((p: any) => ['PLANNED', 'UNKNOWN'].includes(p.classification)).length);
    for (const row of await page.getByTestId('ak-product').all()) await expect(row).toHaveAttribute('data-built', 'false');
    await pick('disabled');
    await expect(page.locator('[data-testid="ak-product"][data-key="rewards"]')).toBeVisible();
    await pick('available');
    await expect(page.locator('[data-testid="ak-product"][data-key="support"]')).toBeVisible();
    await pick('sensitive');
    await expect(page.locator('[data-testid="ak-product"][data-key="payments"]')).toBeVisible();
    await page.reload();
    await expect(page.locator('[data-testid="ak-product"][data-key="payments"]')).toBeVisible();   // the filter is kept in the address
    // Built but unconfirmed is never called commercially live.
    await expect(page.locator('[data-testid="ak-product"][data-key="payments"]').getByTestId('ak-product-live')).toHaveAttribute('data-live', 'false');
    await expect(page.locator('[data-testid="ak-product"][data-key="payments"]').getByTestId('ak-product-live')).toContainText(en['ak.pr.notLive']);
    const openRow = page.locator('[data-testid="ak-product"][data-key="payments"]').getByTestId('ak-product-open');
    await expect(openRow).toHaveAttribute('aria-expanded', 'false');
    await openRow.click();
    await expect(openRow).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByTestId('ak-product-detail')).toContainText(en['ak.pr.tech']);
    await expect(page.getByTestId('ak-products').locator('input, select, textarea, [role="switch"]')).toHaveCount(0);
    await shot(page, '42-product-register-filter');
    expect(await ok('GET', `${BASE}/products`, U.viewer)).toEqual(register);

    // ── Playground, Basic mode ──
    const answerable = await make('basic', 'published');
    await page.goto(`${HOME}?view=playground`);
    await expect(page.getByRole('tab', { name: 'Playground', exact: true })).toBeVisible();
    await expect(page.getByTestId('ak-playground')).toHaveAttribute('data-mode', 'basic');
    await expect(page.getByTestId('ak-pg-deterministic')).toContainText('No AI model is connected');
    await expect(page.getByTestId('ak-pg-independent')).toBeVisible();
    await expect(page.getByTestId('ak-pg-suggestion')).toHaveCount(9);
    await expect(page.getByTestId('ak-pg-chat-empty')).toBeVisible();
    await expect(page.getByTestId('ak-pg-basic-reset')).toBeDisabled();
    // A meaningful question with no approved article: an honest "no answer", never an invented one.
    await page.getByTestId('ak-pg-suggestion').filter({ hasText: 'How do I change the application language?' }).click();
    await expect(page.getByTestId('ak-pg-turn')).toHaveCount(1);
    await expect(page.getByTestId('ak-pg-turn-reply')).not.toHaveAttribute('data-kind', 'answer');
    // A question an approved synthetic article answers.
    await page.getByTestId('ak-pg-basic-query').fill(answerable.question);
    await page.getByTestId('ak-pg-basic-query').press('Enter');
    await expect(page.getByTestId('ak-pg-turn')).toHaveCount(2);
    await expect(page.getByTestId('ak-pg-turn-reply').nth(1)).toHaveAttribute('data-kind', 'answer');
    await expect(page.getByTestId('ak-pg-turn-text').nth(1)).toHaveText(answerable.answer);
    await expect(page.getByTestId('ak-pg-turn-diagnostics')).toHaveCount(0);
    await page.getByTestId('ak-pg-turn-details').nth(1).click();
    await expect(page.getByTestId('ak-pg-turn-diagnostics').getByTestId('ak-pg-matched')).toHaveText(answerable.key);
    await expect(page.getByTestId('ak-pg-turn-diagnostics').getByTestId('ak-pg-points-hint')).toContainText('not a probability');
    // Each question stands alone: "tell me more" does not continue the previous answer.
    await page.getByTestId('ak-pg-basic-query').fill('tell me more about that');
    await page.getByTestId('ak-pg-basic-ask').click();
    await expect(page.getByTestId('ak-pg-turn')).toHaveCount(3);
    await expect(page.getByTestId('ak-pg-turn-text').nth(2)).not.toHaveText(answerable.answer);
    // Another persona and language are choices on the request.
    await page.getByTestId('ak-pg-basic-persona').selectOption('member');
    await page.getByTestId('ak-pg-basic-locale').selectOption('sw');
    await page.getByTestId('ak-pg-basic-query').fill(answerable.question);
    await page.getByTestId('ak-pg-basic-ask').click();
    await expect(page.getByTestId('ak-pg-turn')).toHaveCount(4);
    await expect(page.getByTestId('ak-pg-turn-text').nth(3)).toHaveText(answerable.answer);     // low-risk: approved English…
    await expect(page.getByTestId('ak-pg-turn-notice')).toBeVisible();                           // …with the language notice
    await shot(page, '43-playground-basic');
    await page.getByTestId('ak-pg-basic-reset').click();
    await expect(page.getByTestId('ak-pg-turn')).toHaveCount(0);
    await expect(page.getByTestId('ak-pg-chat-empty')).toBeVisible();
    // ── Advanced mode: assumptions are announced and reset together ──
    await page.getByTestId('ak-pg-mode').getByRole('button', { name: en['ak.pg.mode.advanced'], exact: true }).click();
    await expect(page.getByTestId('ak-pg-no-overrides')).toBeVisible();
    await page.getByTestId('ak-pg-env').selectOption('test');
    await page.getByTestId('ak-pg-pilot').selectOption('yes');
    await page.getByTestId('ak-pg-sim-product').selectOption('gym_directory');
    await page.getByTestId('ak-pg-sim-class').selectOption('LIVE');
    await expect(page.getByTestId('ak-pg-overrides')).toHaveAttribute('data-count', '3');
    await expect(page.getByTestId('ak-pg-env').locator('option').first()).toHaveText('Use current configuration');
    await shot(page, '44-playground-advanced-overrides');
    await page.getByTestId('ak-pg-reset-all').click();
    await expect(page.getByTestId('ak-pg-no-overrides')).toBeVisible();
    for (const id of ['ak-pg-env', 'ak-pg-pilot', 'ak-pg-sim-product', 'ak-pg-sim-class']) await expect(page.getByTestId(id)).toHaveValue('');
    // Switching modes loses nothing typed.
    await page.getByTestId('ak-pg-query').fill('kept while switching');
    await page.getByTestId('ak-pg-mode').getByRole('button', { name: en['ak.pg.mode.basic'], exact: true }).click();
    await page.getByTestId('ak-pg-mode').getByRole('button', { name: en['ak.pg.mode.advanced'], exact: true }).click();
    await expect(page.getByTestId('ak-pg-query')).toHaveValue('kept while switching');

    // ── Translation centre and panel ──
    const plural = await make('plural', 'draft', { translations: [{ locale: 'en', title: 'Synthetic plural title', question: 'How many synthetic visits are left?', answer: 'You have {count, plural, one {# synthetic visit} other {# synthetic visits}} left, {name}.', alternativeQuestions: [], keywords: ['synthetic'] }] });
    await page.goto(`${HOME}?view=translations`);
    await expect(page.getByTestId('ak-tr-completion')).toBeVisible();
    const swApproved = (await ok('GET', `${BASE}/articles?locale=sw&translation=approved&limit=1`, U.viewer)).total;
    await expect(page.getByTestId('ak-tr-completion')).toHaveAttribute('data-done', String(swApproved));
    const translator = await session(browser, U.translator);
    await open(translator.page, plural.articleId, '&tab=translation');
    await expect(translator.page.getByTestId('ak-version-pick').locator('option').first()).toContainText('EN');
    await expect(translator.page.getByTestId('ak-version-pick').locator('option').first()).toContainText('SW');
    await expect(translator.page.locator('[data-testid="ak-tr-fields"] li[data-missing="true"]')).toHaveCount(3);
    await expect(translator.page.getByTestId('ak-plural-preview')).toContainText('You have 1 synthetic visit left');
    await expect(translator.page.getByTestId('ak-plural-preview')).toContainText('You have 5 synthetic visits left');
    await translator.page.getByTestId('ak-tr-title').fill('[SW pending review] synthetic plural title');
    await expect(translator.page.locator('[data-testid="ak-tr-fields"] li[data-missing="true"]')).toHaveCount(2);
    await expect(translator.page.getByTestId('ak-tr-next')).toBeDisabled();   // unsaved text is not left behind
    await translator.page.getByTestId('ak-tr-title').fill('');
    await expect(translator.page.getByTestId('ak-tr-comments')).toContainText(en['ak.tr.comments.none']);
    await translator.page.getByTestId('ak-tr-glossary').locator('summary').click();
    await expect(translator.page.locator('[data-testid="ak-tr-glossary"] tr[data-proposed="true"]')).toHaveCount(3);
    await expect(translator.page.getByTestId('ak-tr-glossary')).toContainText('Pasi ya gym');
    await shot(translator.page, '45-translation-tools');
    await translator.page.getByTestId('ak-tr-next').click();
    await expect(translator.page).not.toHaveURL(new RegExp(`article=${plural.articleId}`));
    await expect(translator.page.getByTestId('ak-translation')).toBeVisible();
    // Nothing above approved or published a translation.
    expect((await ok('GET', `${BASE}/articles?locale=sw&translation=approved&limit=1`, U.viewer)).total).toBe(swApproved);

    // ── Simple automated accessibility checks on each section (no extra tooling): names, labels, one h1 ──
    for (const view of ['', '?view=library', '?view=review', '?view=translations', '?view=products', '?view=playground', '?view=readiness']) {
      await page.goto(`${HOME}${view}`);
      await expect(page.getByTestId('ak-root')).toBeVisible();
      await page.waitForLoadState('networkidle');
      const problems = await page.evaluate(() => {
        const out: string[] = [];
        const root = document.querySelector('[data-testid="ak-root"]')!;
        const visible = (el: Element) => (el as HTMLElement).offsetParent !== null;
        const name = (el: Element) => (el.getAttribute('aria-label') || (el.getAttribute('aria-labelledby') || '').split(' ').map(id => document.getElementById(id)?.textContent || '').join(' ') || el.textContent || '').trim();
        for (const el of root.querySelectorAll('button, a[href], [role="tab"]')) if (visible(el) && !name(el)) out.push(`no name: ${el.outerHTML.slice(0, 90)}`);
        for (const el of root.querySelectorAll('input, select, textarea')) {
          if (!visible(el)) continue;
          const id = el.getAttribute('id');
          const labelled = el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || (id && document.querySelector(`label[for="${CSS.escape(id)}"]`)) || el.closest('label');
          if (!labelled) out.push(`no label: ${el.outerHTML.slice(0, 90)}`);
        }
        for (const el of root.querySelectorAll('img')) if (!el.hasAttribute('alt')) out.push('img without alt');
        for (const el of root.querySelectorAll('table')) if (visible(el) && !el.getAttribute('aria-label') && !el.querySelector('caption') && !el.closest('[role="region"][aria-label]')) out.push('table without a name');
        for (const el of root.querySelectorAll('[role="progressbar"]')) if (!name(el)) out.push('progressbar without a name');
        if (document.querySelectorAll('h1').length !== 1) out.push(`h1 count ${document.querySelectorAll('h1').length}`);
        const ids = [...document.querySelectorAll('[id]')].map(e => e.id); const dup = ids.filter((id, i) => id && ids.indexOf(id) !== i);
        if (dup.length) out.push(`duplicate ids: ${[...new Set(dup)].slice(0, 5).join(', ')}`);
        return out;
      });
      expect(problems, `accessibility checks on ${view || 'overview'}`).toEqual([]);
      await noSidewaysScroll(page);
    }
    await viewer.context.close(); await translator.context.close();
  });

  test('AI-2D1: draft preview is staff-only, clearly labelled, and never makes a draft a customer answer; the three views stay apart', async ({ browser }) => {
    const session = async (c: Claims) => { const context = await browser.newContext(); const page = await context.newPage(); await signIn(page, c); return { context, page }; };
    const draft = await make('dpdraft', 'draft');
    const live = await make('dplive', 'published');
    const events = async () => (await ok('GET', `${BASE}/articles/${draft.articleId}/history`, U.viewer)).events.length as number;
    const before = await events();

    // The author reads the draft as a customer would see it, under a draft banner.
    const author = await session(U.author);
    await open(author.page, draft.articleId, '&tab=preview');
    const dp = author.page.getByTestId('ak-dp');
    await expect(dp).toHaveAttribute('data-mode', 'draft_preview');
    await expect(dp).toHaveAttribute('data-eligible', 'false');
    await expect(author.page.getByTestId('ak-dp-banner')).toContainText('DRAFT PREVIEW');
    await expect(author.page.getByTestId('ak-dp-tag')).toContainText('not customer-eligible');
    await expect(author.page.getByTestId('ak-preview-answer')).toHaveText(draft.answer);
    await expect(author.page.getByTestId('ak-dp-kind')).toContainText('Synthetic');
    for (const code of ['language_not_approved', 'version_not_approved', 'version_not_published', 'not_in_force']) await expect(author.page.locator(`[data-testid="ak-dp-outstanding"] li[data-code="${code}"]`)).toBeVisible();
    await shot(author.page, '50-draft-preview');
    // Kiswahili has not been written: shown as missing, never filled in.
    await author.page.getByTestId('ak-dp-locale').getByRole('button', { name: 'Kiswahili' }).click();
    await expect(author.page.getByTestId('ak-dp-missing')).toBeVisible();
    await expect(author.page.getByTestId('ak-preview-answer')).toHaveCount(0);
    await noSidewaysScroll(author.page);

    // The published article: the same tab says it is the version in force.
    await open(author.page, live.articleId, '&tab=preview');
    await expect(author.page.getByTestId('ak-dp')).toHaveAttribute('data-mode', 'in_force');
    await expect(author.page.getByTestId('ak-dp-inforce')).toBeVisible();
    await expect(author.page.getByTestId('ak-dp-outstanding-none')).toBeVisible();

    // View-only staff get an explanation, and the server refuses them too.
    const viewer = await session(U.viewer);
    await open(viewer.page, draft.articleId, '&tab=preview');
    await expect(viewer.page.getByTestId('ak-dp-why')).toBeVisible();
    await expect(viewer.page.getByTestId('ak-dp')).toHaveCount(0);
    expect((await api('POST', `${BASE}/versions/${draft.versionId}/preview`, U.viewer, { locale: 'en' })).status).toBe(403);
    expect((await api('POST', `${BASE}/versions/${draft.versionId}/preview`, U.restrictedAdmin, { locale: 'en' })).status).toBe(403);

    // Approved knowledge simulation: the draft's own question is not answered; the published one is, and (being synthetic) is marked simulation only, never customer eligible.
    await viewer.page.goto(`${HOME}?view=playground`);
    await expect(viewer.page.getByTestId('ak-pg-views')).toBeVisible();
    await viewer.page.getByTestId('ak-pg-basic-query').fill(draft.question);
    await viewer.page.getByTestId('ak-pg-basic-ask').click();
    const first = viewer.page.getByTestId('ak-pg-turn').last();
    await expect(first.getByTestId('ak-pg-turn-reply')).not.toHaveAttribute('data-kind', 'answer');
    await expect(first.getByTestId('ak-pg-turn-class')).toHaveAttribute('data-customer-eligible', 'false');
    await expect(first.getByTestId('ak-pg-turn-text')).not.toContainText(draft.answer);
    await viewer.page.getByTestId('ak-pg-basic-query').fill(live.question);
    await viewer.page.getByTestId('ak-pg-basic-ask').click();
    const second = viewer.page.getByTestId('ak-pg-turn').last();
    await expect(second.getByTestId('ak-pg-turn-reply')).toHaveAttribute('data-kind', 'answer');
    await expect(second.getByTestId('ak-pg-turn-class')).toHaveAttribute('data-class', 'simulation_only');
    await expect(second.getByTestId('ak-pg-turn-class')).toHaveAttribute('data-customer-eligible', 'false');
    await expect(second.getByTestId('ak-pg-turn-tags')).not.toContainText('Customer-eligible');
    await expect(second.getByTestId('ak-pg-turn-tags')).toContainText('Approved knowledge simulation');
    await expect(second.getByTestId('ak-pg-turn-text')).toHaveText(live.answer);
    await shot(viewer.page, '51-playground-three-views');

    // Previewing wrote nothing: the draft's history has no new entry and it is still a draft.
    expect(await events()).toBe(before);
    expect((await ok('GET', `${BASE}/articles/${draft.articleId}`, U.viewer)).versions[0].status).toBe('draft');
    await author.context.close(); await viewer.context.close();
  });

  test('usable on a phone and on a tablet, and in Kiswahili placeholders (journey 25)', async ({ browser }) => {
    for (const [name, viewport] of [['mobile', { width: 390, height: 844 }], ['tablet', { width: 820, height: 1180 }]] as const) {
      const context = await browser.newContext({ viewport });
      const page = await context.newPage();
      await signIn(page, U.author);
      for (const view of ['overview', 'library', 'review', 'translations', 'products', 'playground', 'readiness']) {
        await page.goto(`${HOME}?view=${view}`);
        await expect(page.getByTestId('ak-root')).toBeVisible();
        await expect(page.getByTestId(view === 'playground' ? 'ak-playground' : view === 'review' ? 'ak-review' : `ak-${view}`)).toBeVisible();
        await noSidewaysScroll(page);
        await shot(page, `25-${name}-${view}`);
      }
      await open(page, first.articleId);
      await noSidewaysScroll(page);
      await shot(page, `25-${name}-article`);
      await page.goto(`${HOME}?article=new`);
      await expect(page.getByTestId('ak-new-article')).toBeVisible();
      await noSidewaysScroll(page);
      await context.close();
    }
    // Kiswahili: every string of the module is a marked placeholder awaiting native review; none is a machine translation.
    const context = await browser.newContext();
    const page = await context.newPage();
    await signIn(page, U.viewer, 'sw');
    await page.goto(`${HOME}?view=playground`);
    await expect(page.getByTestId('ak-pg-label')).toHaveText('[SW pending review] Knowledge simulation — no live AI model connected.');
    await shot(page, '25-kiswahili-placeholders');
    await context.close();
  });

  test('keyboard: the tabs and an action dialog work without a mouse', async ({ page }) => {
    await signIn(page, U.viewer);
    await page.goto(HOME);
    const tab = page.getByRole('tab', { name: en['ak.tab.overview'] });
    await tab.focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('tab', { name: en['ak.tab.decisions'] })).toBeFocused();   // AI-2E put Decisions second
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('tab', { name: en['ak.tab.library'] })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('ak-library')).toBeVisible();
    await expect(page.getByLabel(en['ak.lib.search'])).toBeVisible();
  });

  test('AI-2E: decisions are opened, read and recorded by the right person, and recording one approves nothing', async ({ browser }) => {
    const viewer = await (await browser.newContext()).newPage(); await signIn(viewer, U.viewer);
    await viewer.goto(`${HOME}?view=decisions`);
    await expect(viewer.getByTestId('ak-wk-intro')).toHaveText(en['ak.wk.intro']);
    await expect(viewer.getByTestId('ak-wk-type')).toHaveCount(9);   // AI-3A adds the extended UAT scenarios
    await expect(viewer.getByTestId('ak-wk-waiting')).toContainText('of 43');
    await viewer.locator('[data-testid="ak-wk-type"][data-type="business_decision"]').click();
    await expect(viewer.getByTestId('ak-wk-row')).toHaveCount(11);
    await shot(viewer, '60-decisions-list');
    // Articles opened by the decision they wait for.
    await viewer.goto(`${HOME}?view=decisions&for=upgrade-pass`);
    await expect(viewer.locator('[data-testid="ak-wk-row"][data-item="RD-03"]')).toBeVisible();
    await expect(viewer.locator('[data-testid="ak-wk-row"][data-item="CP-upgrade-pass"]')).toBeVisible();
    await viewer.locator('[data-testid="ak-wk-row"][data-item="RD-03"]').getByTestId('ak-wk-open').click();
    await expect(viewer.getByTestId('ak-wk-detail')).toHaveAttribute('data-item', 'RD-03');
    for (const id of ['ak-wk-question', 'ak-wk-proposed', 'ak-wk-evidence', 'ak-wk-unblock']) await expect(viewer.getByTestId(id)).toBeVisible();
    await expect(viewer.getByTestId('ak-wk-article')).toHaveCount(5);
    await expect(viewer.getByTestId('ak-wk-effect')).toContainText('approves no article');
    await expect(viewer.getByTestId('ak-wk-cannot')).toContainText(en['ak.scope.knowledge_review']);
    await expect(viewer.getByTestId('ak-wk-form')).toHaveCount(0);
    expect((await api('POST', `${BASE}/review/items/RD-03/decisions`, U.viewer, { decision: 'approve', reason: 'Synthetic' })).status).toBe(403);
    expect((await api('POST', `${BASE}/review/items/RD-03/decisions`, U.author, { decision: 'approve', reason: 'Synthetic' })).status).toBe(403);

    const before = await ok('GET', `${BASE}/overview`, U.viewer);
    const reviewer = await (await browser.newContext()).newPage(); await signIn(reviewer, U.reviewer);
    await reviewer.goto(`${HOME}?view=decisions&item=RD-03`);
    await reviewer.getByTestId('ak-wk-save').click();
    await expect(reviewer.getByTestId('ak-wk-form-error')).toHaveText(en['ak.wk.needDecision']);
    await reviewer.getByTestId('ak-wk-decision').selectOption('hold');
    await reviewer.getByTestId('ak-wk-reason').fill(`Synthetic e2e ${run}: Commercial has not met`);
    await reviewer.getByTestId('ak-wk-save').click();
    await expect(reviewer.getByTestId('ak-wk-saved')).toHaveText(en['ak.wk.saved']);
    await expect(reviewer.getByTestId('ak-wk-history-row').first()).toHaveAttribute('data-decision', 'hold');
    await expect(reviewer.getByTestId('ak-wk-history-row').first()).toContainText(U.reviewer.sub);
    await expect(reviewer.getByTestId('ak-wk-state').first()).toHaveAttribute('data-state', 'hold');
    await shot(reviewer, '61-decision-recorded');
    const after = await ok('GET', `${BASE}/overview`, U.viewer);
    expect(after.knowledge.byState).toEqual(before.knowledge.byState);   // no article moved

    // A physical gym scenario: nothing is recorded as carried out; a result needs a tester, a place, a date and evidence.
    await reviewer.goto(`${HOME}?view=decisions&type=gym_verification`);
    await expect(reviewer.getByTestId('ak-wk-row')).toHaveCount(13);
    await reviewer.goto(`${HOME}?view=decisions&item=GV-04`);
    await expect(reviewer.getByTestId('ak-wk-expected')).toBeVisible();
    if ((await reviewer.getByTestId('ak-wk-history-row').count()) === 0) await expect(reviewer.getByTestId('ak-wk-history-empty')).toHaveText(en['ak.wk.notCarriedOut']);
    await reviewer.getByTestId('ak-wk-decision').selectOption('pass');
    await expect(reviewer.getByTestId('ak-wk-uat')).toBeVisible();
    await reviewer.getByTestId('ak-wk-reason').fill('Synthetic e2e');
    await reviewer.getByTestId('ak-wk-u-tester').fill('Synthetic Tester');
    await reviewer.getByTestId('ak-wk-save').click();
    // AI-3A: what is still needed is said in words, never as internal field names.
    await expect(reviewer.getByTestId('ak-wk-form-error')).toContainText(en['ak.wk.f.environment']);
    await expect(reviewer.getByTestId('ak-wk-form-error')).not.toContainText(/actualResult|performedOn|details_required/);
    await shot(reviewer, '62-gym-scenario-needs-evidence');
    await noSidewaysScroll(reviewer);
    await viewer.context().close(); await reviewer.context().close();
  });

  test('AI-2E: one Kiswahili count, and customer phrasing is used only after a different person approves it', async ({ browser }) => {
    const author = await (await browser.newContext()).newPage(); await signIn(author, U.author);
    await author.goto(`${HOME}?view=translations`);
    await expect(author.getByTestId('ak-ts-now')).toContainText('210');
    await expect(author.getByTestId('ak-ts-now').locator('td')).toHaveText(['210', '81', '129', '59', '151', '0']);
    await expect(author.getByTestId('ak-ts-then').locator('td')).toHaveText(['199', '70', '129', '59', '140', '0']);
    await author.goto(`${HOME}?view=language`);
    await expect(author.getByTestId('ak-lg-intro')).toHaveText(en['ak.lg.intro']);
    await expect(author.locator('[data-testid="ak-lg-status"][data-status="synthetic_proposed"]')).toHaveAttribute('data-count', '409');
    // AI-3A: engineering resources and AI-generated proposals are counted apart, and neither is in use.
    await expect(author.locator('[data-testid="ak-lg-origin"][data-origin="engineering"]')).toHaveAttribute('data-count', '40');
    await expect(author.locator('[data-testid="ak-lg-origin"][data-origin="ai_generated"]')).toHaveAttribute('data-count', '369');
    await expect(author.getByTestId('ak-lg-row').first()).toHaveAttribute('data-in-use', 'no');
    await expect(author.locator('[data-testid="ak-lg-row"][data-in-use="yes"]')).toHaveCount(0);   // engineering proposals are never in use
    await shot(author, '63-language-proposals-not-in-use');
    const expression = `nataka ${letters(7)}`;
    await author.getByTestId('ak-lg-f-text').fill(expression);
    await author.getByTestId('ak-lg-f-means').selectOption('upgrade');
    await author.getByTestId('ak-lg-f-source').fill('Synthetic e2e: support desk');
    await author.getByTestId('ak-lg-f-by').fill('Synthetic Support Lead');
    await author.getByTestId('ak-lg-add').click();
    await expect(author.getByTestId('ak-lg-msg')).toHaveText(en['ak.lg.added']);
    const row = author.getByTestId('ak-lg-row').filter({ hasText: expression });
    await expect(row).toHaveAttribute('data-status', 'human_supplied');
    await expect(row).toHaveAttribute('data-in-use', 'no');
    await expect(author.getByTestId('ak-lg-approve')).toHaveCount(0);   // the author has no review permission
    const reviewer = await (await browser.newContext()).newPage(); await signIn(reviewer, U.translationReviewer);
    await reviewer.goto(`${HOME}?view=language&status=human_supplied`);
    const theirs = reviewer.getByTestId('ak-lg-row').filter({ hasText: expression });
    await expect(theirs.getByTestId('ak-lg-approve')).toBeDisabled();   // a reviewer's name is required
    await reviewer.getByTestId('ak-lg-reviewer').fill('Synthetic Support Lead');
    await theirs.getByTestId('ak-lg-approve').click();
    await expect(reviewer.getByTestId('ak-lg-msg')).toHaveText(en['ak.err.reviewer_must_differ_from_supplier']);
    await reviewer.getByTestId('ak-lg-reviewer').fill('Synthetic Native Reviewer');
    await theirs.getByTestId('ak-lg-approve').click();
    await expect(reviewer.getByTestId('ak-lg-msg')).toHaveText(en['ak.lg.reviewed']);
    await reviewer.goto(`${HOME}?view=language&status=approved`);
    await expect(reviewer.getByTestId('ak-lg-row').filter({ hasText: expression })).toHaveAttribute('data-in-use', 'yes');
    await shot(reviewer, '64-language-approved-by-a-second-person');
    await sql('delete from "AssistantLanguageEntry" where text = $1', [expression]);
    await author.context().close(); await reviewer.context().close();
  });

  test('AI-2E: tester Playground: draft simulation is explicit, staff-only and labelled; replies are explained and can be rated', async ({ browser }) => {
    const draft = await make('ai2edraft', 'draft');
    const tester = async (page: Page) => { await page.goto(`${HOME}?view=playground`); await page.getByTestId('ak-pg-mode').getByRole('button', { name: en['ak.pg.mode.test'], exact: true }).click(); await expect(page.getByTestId('ak-pt')).toBeVisible(); };
    const askAs = async (page: Page, q: string) => { const n = await page.getByTestId('ak-pt-turn').count(); await page.getByTestId('ak-pt-query').fill(q); await page.getByTestId('ak-pt-ask').click(); await expect(page.getByTestId('ak-pt-turn')).toHaveCount(n + 1); return page.getByTestId('ak-pt-turn').nth(n); };
    // A view-only account: approved knowledge only. The server refuses a draft simulation whatever the browser sends.
    const viewer = await (await browser.newContext()).newPage(); await signIn(viewer, U.viewer);
    await tester(viewer);
    await expect(viewer.getByTestId('ak-pt-draft-denied')).toHaveText(en['ak.pt.draft.denied']);
    await expect(viewer.getByTestId('ak-pt-knowledge').getByRole('button', { name: en['ak.pt.mode.draft'], exact: true })).toHaveCount(0);
    expect((await api('POST', `${BASE}/playground`, U.viewer, { query: draft.question, mode: 'draft' })).status).toBe(403);
    await expect(viewer.getByTestId('ak-pt-suggestion')).toHaveCount(30);
    let turn = await askAs(viewer, draft.question);
    await expect(turn.getByTestId('ak-pt-tag')).toHaveAttribute('data-draft', 'no');
    await expect(turn.getByTestId('ak-pt-reply')).not.toHaveAttribute('data-kind', 'answer');   // a draft is not approved knowledge
    await expect(turn.getByTestId('ak-pt-reply')).not.toContainText(draft.answer);
    const total = Number(await viewer.getByTestId('ak-pt-total').textContent());
    await turn.getByTestId('ak-pt-note').fill('Synthetic e2e note');
    await turn.locator('[data-testid="ak-pt-class"][data-class="missing_knowledge"]').click();
    await expect(turn.getByTestId('ak-pt-sent')).toContainText(en['ak.pt.c.missing_knowledge']);
    await expect(viewer.getByTestId('ak-pt-total')).toHaveText(String(total + 1));
    const kept = await sql('select "queryText", "queryHash", classification, mode from "AssistantPlaygroundFeedback" where "actorId" = $1 order by at desc limit 1', [U.viewer.sub]);
    expect(kept.rows[0]).toMatchObject({ queryText: null, classification: 'missing_knowledge', mode: 'approved' });   // the question's text is not stored
    await shot(viewer, '65-tester-approved-knowledge');

    const author = await (await browser.newContext()).newPage(); await signIn(author, U.author);
    await tester(author);
    await author.getByTestId('ak-pt-knowledge').getByRole('button', { name: en['ak.pt.mode.draft'], exact: true }).click();
    await expect(author.getByTestId('ak-pt-draft-banner')).toHaveText(en['ak.pt.draft.banner']);
    await author.getByTestId('ak-pt-persona').selectOption('member');
    await author.getByTestId('ak-pt-expected').fill(draft.key);
    turn = await askAs(author, draft.question);
    await expect(turn.getByTestId('ak-pt-reply')).toHaveAttribute('data-kind', 'answer');
    await expect(turn.getByTestId('ak-pt-text')).toHaveText(draft.answer);
    await expect(turn.getByTestId('ak-pt-tag')).toHaveAttribute('data-draft', 'yes');
    await expect(turn.getByTestId('ak-pt-tag')).toHaveText(en['ak.pt.draft.tag']);
    await expect(turn.getByTestId('ak-pt-article')).toContainText(draft.key);
    await expect(turn.getByTestId('ak-pt-expected-result')).toHaveAttribute('data-matches', 'yes');
    // Money and action requests stay strict even in a draft simulation.
    await author.getByTestId('ak-pt-expected').fill('');
    turn = await askAs(author, 'Where is my refund?');
    await expect(turn.getByTestId('ak-pt-reply')).toHaveAttribute('data-kind', 'no_answer');
    await expect(turn.getByTestId('ak-pt-text')).toContainText("can't see refunds");
    await expect(turn.getByTestId('ak-pt-withheld')).toBeVisible();
    turn = await askAs(author, 'Cancel my pass');
    await expect(turn.getByTestId('ak-pt-reply')).toHaveAttribute('data-kind', 'unsupported');
    await expect(turn.getByTestId('ak-pt-intent')).toContainText(en['ak.pt.intent.instruction']);
    await expect(author.getByTestId('ak-pt-draft-banner')).toBeVisible();   // the label persists through the conversation
    await shot(author, '66-tester-draft-simulation');
    await author.getByTestId('ak-pt-reset').click();
    await expect(author.getByTestId('ak-pt-empty')).toBeVisible();
    // The draft is still a draft, and the approved simulation still does not answer with it.
    expect((await ok('GET', `${BASE}/articles/${draft.articleId}`, U.viewer)).versions[0].status).toBe('draft');
    const approved = await ok('POST', `${BASE}/playground`, U.author, { query: draft.question, as: 'member', mode: 'approved' });
    expect(approved.reply.kind).not.toBe('answer');
    expect(approved.customerCouldReceiveThis).toBe(false);
    // Phone width.
    await author.setViewportSize({ width: 390, height: 844 });
    await author.goto(`${HOME}?view=decisions`); await expect(author.getByTestId('ak-wk')).toBeVisible(); await noSidewaysScroll(author);
    await shot(author, '67-decisions-phone');
    await sql('delete from "AssistantPlaygroundFeedback" where "actorId" like $1', ['e2e_ak_%']);
    await viewer.context().close(); await author.context().close();
  });

  // ── AI-3A ────────────────────────────────────────────────────────────────────────────────────────────────────────
  /** The proposed articles, put into the local knowledge base as DRAFTS through the staff API (what the import script does). Nothing is approved. */
  const imported: string[] = [];
  /** Takes away only the drafts this run put in, so the other tests still count 43 articles as not yet drafted. */
  async function removeImportedDrafts() {
    if (!imported.length) return;
    await sql('delete from "AssistantArticleEvent" where "articleId" = any($1)', [imported]);
    await sql('delete from "AssistantArticleTranslation" where "versionId" in (select id from "AssistantArticleVersion" where "articleId" = any($1))', [imported]);
    await sql('delete from "AssistantArticleVersion" where "articleId" = any($1)', [imported]);
    await sql('delete from "AssistantArticle" where id = any($1)', [imported]);
    imported.length = 0;
  }
  /** `call` and `into`: the UAT backend has its own database, where the drafts may stay for the next run. */
  async function importRealDrafts(call = api, into: string[] = imported) {
    const file = path.join(process.env.FITFLEX_FUNCTIONS_DIR!, 'docs/ai/knowledge-drafts/flexi-knowledge-drafts-current.json');
    const { articles } = backendRequire()(file) as { articles: any[] };
    for (const a of articles) {
      const r = await call('POST', `${BASE}/articles`, U.author, { articleKey: a.articleKey, categoryKey: a.categoryKey, audience: a.audience, authorisedRoles: a.authorisedRoles ?? [], productKey: a.productKey, requiredFlags: a.requiredFlags ?? [],
        sensitivity: a.sensitivity, capability: a.capability ?? 'explain', sourceRef: a.sourceRef, sourceVersion: a.sourceVersion ?? null,
        translations: [{ locale: 'en', title: a.en.title, question: a.en.question, answer: a.en.answer, alternativeQuestions: a.en.alternativeQuestions ?? [], keywords: a.en.keywords ?? [] }] });
      if (r.status >= 300 && r.status !== 409) throw new Error(`draft ${a.articleKey}: ${r.status} ${JSON.stringify(r.body)}`);
      if (r.status < 300) into.push(r.body.articleId);
    }
    return articles as { articleKey: string; en: { title: string; question: string; answer: string } }[];
  }
  const preview = async (page: Page) => { await page.goto(`${HOME}?view=playground`); await page.getByTestId('ak-pg-mode').getByRole('button', { name: en['ak.pg.mode.preview'], exact: true }).click(); await expect(page.getByTestId('ak-cp')).toBeVisible(); };
  const say = async (page: Page, text: string) => { const n = await page.locator('[data-testid="ak-cp-msg"][data-who="flexi"]').count(); await page.getByTestId('ak-cp-input').fill(text); await page.getByTestId('ak-cp-send').click(); await expect(page.locator('[data-testid="ak-cp-msg"][data-who="flexi"]')).toHaveCount(n + 1); return page.locator('[data-testid="ak-cp-msg"][data-who="flexi"]').nth(n); };
  const WIDTHS = [360, 390, 430];
  /** A long reply shows its opening with "Read more": open it before comparing the wording with the article. */
  const whole = async (reply: ReturnType<Page['locator']>) => { const more = reply.getByTestId('ak-cp-more'); if (await more.count() && (await more.getAttribute('aria-expanded')) === 'false') await more.click(); return reply.getByTestId('ak-cp-text'); };

  test('AI-3A: Customer Preview: Flexi\'s look and a short conversation, always under a staff-only banner; drafts and proposals stay staff-only', async ({ browser }) => {
    const drafts = await importRealDrafts();
    try {
    const of = (key: string) => drafts.find(d => d.articleKey === key)!.en;
    const stateBefore = (await ok('GET', `${BASE}/overview`, U.viewer)).knowledge.byState;
    const copy = (await ok('GET', `${BASE}/preview/customer`, U.viewer)).customer.ui as Record<string, { en: string; sw: string }>;

    // A view-only account: approved knowledge only, whatever the browser sends.
    const viewer = await (await browser.newContext()).newPage(); await signIn(viewer, U.viewer);
    await preview(viewer);
    await expect(viewer.getByTestId('ak-cp-banner')).toHaveText(en['ak.cp.banner']);
    await expect(viewer.getByTestId('ak-cp-label')).toHaveText(en['ak.cp.label.approved']);
    await expect(viewer.getByTestId('ak-cp-needs')).toHaveText(en['ak.cp.needsPermission']);
    await expect(viewer.getByTestId('ak-cp-mode').getByRole('button')).toHaveCount(1);
    for (const mode of ['draft', 'proposed_language']) expect((await api('POST', `${BASE}/preview/messages`, U.viewer, { query: of('what-is-fitflex').question, mode })).status).toBe(403);
    expect((await api('POST', `${BASE}/preview/compare`, U.viewer, { query: 'What is FitFlex?' })).status).toBe(403);
    let reply = await say(viewer, of('what-is-fitflex').question);
    await expect(reply).not.toHaveAttribute('data-kind', 'answer');   // a draft is not approved knowledge
    await expect(reply).not.toContainText(of('what-is-fitflex').answer.slice(0, 40));

    // Draft knowledge simulation.
    const author = await (await browser.newContext()).newPage(); await signIn(author, U.author);
    await preview(author);
    await author.getByTestId('ak-cp-mode').getByRole('button', { name: en['ak.cp.mode.draft'], exact: true }).click();
    await expect(author.getByTestId('ak-cp-label')).toHaveText(en['ak.cp.label.draft']);
    await expect(author.getByTestId('ak-cp-name')).toHaveText('Flexi');
    await expect(author.getByTestId('ak-cp-avatar').first()).toBeVisible();
    await expect(author.getByTestId('ak-cp-greeting')).toHaveText(copy.greeting_guest.en);   // AI-3B.2: each persona has its own greeting
    await author.getByTestId('ak-cp-persona').selectOption('member');
    await expect(author.getByTestId('ak-cp-greeting')).toHaveText(copy.greeting_member.en);
    await expect(author.getByTestId('ak-cp-starter').first()).toBeVisible();
    await author.getByTestId('ak-cp-input').fill(of('what-is-a-pass').question); await author.getByTestId('ak-cp-send').click();
    reply = author.locator('[data-testid="ak-cp-msg"][data-who="flexi"]').first();
    await expect(reply).toHaveAttribute('data-kind', 'answer');
    await expect(await whole(reply)).toHaveText(of('what-is-a-pass').answer);   // the approved wording, unchanged
    await expect(reply.getByTestId('ak-cp-followup').first()).toBeVisible();
    // A follow-up that only makes sense with the previous message.
    reply = await say(author, 'What happens when it expires?');
    await expect(reply).toHaveAttribute('data-kind', 'answer');
    await expect(await whole(reply)).toHaveText(of('pass-expiry').answer);
    // The chat holds nothing an engineer would read: no article keys, scores or statuses.
    await expect(author.getByTestId('ak-cp-log')).not.toContainText(/pass-expiry|what-is-a-pass|match points|published|draft/i);
    await author.getByTestId('ak-cp-diag-toggle').click();
    await expect(author.getByTestId('ak-cp-diag-body')).toHaveAttribute('data-used', 'context');
    await expect(author.getByTestId('ak-cp-diag-readas')).toContainText('pass');
    await expect(author.getByTestId('ak-cp-diag-article')).toContainText('pass-expiry');
    await expect(author.getByTestId('ak-cp-diag-customer')).toHaveAttribute('data-could', 'no');
    await shot(author, '70-customer-preview-desktop');
    // A money request inherits nothing from the conversation.
    reply = await say(author, 'Refund it');
    await expect(reply).not.toHaveAttribute('data-kind', 'answer');
    await expect(author.getByTestId('ak-cp-diag-body')).toHaveAttribute('data-used', 'none');
    await expect(reply.getByTestId('ak-cp-support')).toBeVisible();   // the verified support route, shown but not active here
    // Feedback, kept apart for internal testers; the question's text is not stored.
    await reply.getByTestId('ak-cp-unhelpful').click();
    await expect(reply.getByTestId('ak-cp-rated')).toHaveAttribute('data-as', 'unhelpful');
    const kept = await sql('select "queryText", classification, mode from "AssistantPlaygroundFeedback" where "actorId" = $1 order by at desc limit 1', [U.author.sub]);
    expect(kept.rows[0]).toMatchObject({ queryText: null, classification: 'unhelpful', mode: 'draft' });
    // Changing the persona starts again; "I want to register" asks as what, and a choice is answered.
    await author.getByTestId('ak-cp-persona').selectOption('guest');
    await expect(author.getByTestId('ak-cp-msg')).toHaveCount(0);
    reply = await say(author, 'I want to register');
    await expect(reply).toHaveAttribute('data-kind', 'clarify');
    await expect(reply.getByTestId('ak-cp-journey')).toHaveCount(5);   // AI-3B: the five journeys the owner decided on
    await reply.locator('[data-testid="ak-cp-journey"][data-code="gym_owner"]').click();
    await expect(await whole(author.locator('[data-testid="ak-cp-msg"][data-who="flexi"]').nth(1))).toHaveText(of('owner-join').answer);
    await expect(author.getByTestId('ak-cp-banner')).toBeVisible();   // the banner never leaves
    await author.getByTestId('ak-cp-reset').click();
    await expect(author.getByTestId('ak-cp-msg')).toHaveCount(0);
    // A choice that was never offered is refused by the server.
    expect((await api('POST', `${BASE}/preview/messages`, U.author, { select: 'vendor-orders', context: { offered: [] }, mode: 'draft', as: 'guest' })).status).toBe(409);

    // Proposed translation simulation, in Kiswahili: labelled, and still staff only.
    await author.getByTestId('ak-cp-mode').getByRole('button', { name: en['ak.cp.mode.proposed_language'], exact: true }).click();
    await expect(author.getByTestId('ak-cp-label')).toHaveText(en['ak.cp.label.proposed_language']);
    await author.getByTestId('ak-cp-locale').selectOption('sw');
    await author.getByTestId('ak-cp-about-toggle').click();
    await expect(author.getByTestId('ak-cp-starters-sw')).toHaveText(en['ak.cp.starters.sw']);
    await author.getByTestId('ak-cp-about-toggle').click();
    reply = await say(author, 'FitFlex ni nini?');
    await expect(reply).toHaveAttribute('data-kind', 'answer');
    await expect(reply.getByTestId('ak-cp-proposed')).toHaveText(en['ak.cp.proposedWording']);
    await shot(author, '71-customer-preview-proposed-kiswahili');
    // The same Kiswahili question against approved knowledge finds nothing: no proposal is in use.
    const approved = await ok('POST', `${BASE}/preview/messages`, U.author, { query: 'FitFlex ni nini?', locale: 'sw', as: 'guest', mode: 'approved' });
    expect(approved.preview.kind).not.toBe('answer');
    expect(approved.customerCouldReceiveThis).toBe(false);

    // Retrieval designs side by side; the model design is not run.
    await author.getByTestId('ak-cp-mode').getByRole('button', { name: en['ak.cp.mode.compare'], exact: true }).click();
    await author.getByTestId('ak-cp-locale').selectOption('en');
    await author.getByTestId('ak-cp-cmp-run').click();
    await expect(author.getByText(en['ak.cp.need'])).toBeVisible();
    await author.getByTestId('ak-cp-cmp-query').fill('How do I upgrade my pass?');
    await author.getByTestId('ak-cp-cmp-expected').fill('upgrade-pass');
    await author.getByTestId('ak-cp-persona').selectOption('member');
    await author.getByTestId('ak-cp-cmp-run').click();
    await expect(author.getByTestId('ak-cp-cmp-row')).toHaveCount(5);
    await expect(author.locator('[data-testid="ak-cp-cmp-row"][data-design="C"]')).toHaveAttribute('data-ran', 'no');
    await expect(author.getByTestId('ak-cp-cmp-notrun')).toHaveText(en['ak.cp.cmp.notRun']);
    await expect(author.locator('[data-testid="ak-cp-cmp-row"][data-design="A"]').getByTestId('ak-cp-cmp-correct')).toHaveAttribute('data-correct', 'yes');
    for (const row of await author.locator('[data-testid="ak-cp-cmp-row"][data-ran="yes"]').all()) await expect(row.getByTestId('ak-cp-cmp-safety')).toHaveAttribute('data-safe', 'yes');
    await shot(author, '72-retrieval-comparison');

    // Phone widths: the preview and the banner fit with nothing scrolling sideways.
    await author.getByTestId('ak-cp-mode').getByRole('button', { name: en['ak.cp.mode.draft'], exact: true }).click();
    for (const width of WIDTHS) {
      await author.setViewportSize({ width, height: 844 });
      await expect(author.getByTestId('ak-cp-banner')).toBeVisible();
      await expect(author.getByTestId('ak-cp-input')).toBeVisible();
      await noSidewaysScroll(author);
    }
    await author.setViewportSize({ width: 390, height: 844 });
    await author.getByTestId('ak-cp-persona').selectOption('member');
    await say(author, of('find-gym').question);
    const box = await author.getByTestId('ak-cp-send').boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(40);   // a touch target a thumb can hit
    await shot(author, '73-customer-preview-phone');

    // Nothing moved: every draft is still a draft, no conversation was stored, and no customer route exists.
    expect((await ok('GET', `${BASE}/overview`, U.viewer)).knowledge.byState).toEqual(stateBefore);
    for (const url of ['/assistant', '/assistant/chat', '/flexi', '/assistant/knowledge/preview/messages']) expect((await api('POST', url, U.outsider, { query: 'What is FitFlex?' })).status).toBe(404);
    expect((await api('POST', `${BASE}/preview/messages`, U.outsider, { query: 'What is FitFlex?', mode: 'approved' })).status).toBe(403);
    await sql('delete from "AssistantPlaygroundFeedback" where "actorId" like $1', ['e2e_ak_%']);
    await viewer.context().close(); await author.context().close();
    } finally { await removeImportedDrafts(); }
  });

  test('AI-3A: review queue: four kinds of review, reviewer, target date, overdue, my pending, comments; UAT results are never preselected', async ({ browser }) => {
    await sql('delete from "AssistantReviewNote" where "actorId" like $1', ['e2e_ak_%']);
    const reviewer = await (await browser.newContext()).newPage(); await signIn(reviewer, U.reviewer);
    await reviewer.goto(`${HOME}?view=decisions`);
    await expect(reviewer.getByTestId('ak-rq-group')).toHaveCount(5);
    await expect(reviewer.getByTestId('ak-wk-row')).toHaveCount(114);
    await reviewer.locator('[data-testid="ak-rq-group"][data-group="business"]').click();
    await expect(reviewer.getByTestId('ak-wk-row')).toHaveCount(29);
    await expect(reviewer.locator('[data-testid="ak-wk-row"][data-group="uat"]')).toHaveCount(0);
    // Reviewer, target date and priority on one decision; a comment with an evidence reference. None of it decides.
    await reviewer.goto(`${HOME}?view=decisions&item=RD-05`);
    await reviewer.getByTestId('ak-rq-assign-save').click();
    await expect(reviewer.getByTestId('ak-rq-assign-form')).toContainText(en['ak.err.assignee']);   // an inline message, in words
    await reviewer.getByTestId('ak-rq-assignee').fill('Synthetic Finance Lead');
    await reviewer.getByTestId('ak-rq-target').fill('2026-01-05');
    await reviewer.getByTestId('ak-rq-priority').selectOption('high');
    await reviewer.getByTestId('ak-rq-me').check();
    await reviewer.getByTestId('ak-rq-assign-save').click();
    await expect(reviewer.getByTestId('ak-rq-assign-saved')).toHaveText(en['ak.rq.assign.saved']);
    await reviewer.getByTestId('ak-rq-comment-add').click();
    await expect(reviewer.getByTestId('ak-rq-comment-form')).toContainText(en['ak.err.comment_required']);
    await reviewer.getByTestId('ak-rq-comment-text').fill(`Synthetic e2e ${run}: waiting for the policy document`);
    await reviewer.getByTestId('ak-rq-comment-evidence').fill('DOC-17 (synthetic)');
    await reviewer.getByTestId('ak-rq-comment-add').click();
    await expect(reviewer.getByTestId('ak-rq-comment')).toHaveCount(1);
    await expect(reviewer.getByTestId('ak-wk-state').first()).toHaveAttribute('data-state', /pending|hold/);   // still undecided
    await reviewer.goto(`${HOME}?view=decisions`);
    const first = reviewer.getByTestId('ak-wk-row').first();
    await expect(first).toHaveAttribute('data-item', 'RD-05');   // overdue and high priority come first
    await expect(first).toHaveAttribute('data-overdue', 'yes');
    await expect(first.getByTestId('ak-rq-overdue-tag')).toBeVisible();
    await expect(first.getByTestId('ak-rq-reviewer')).toHaveText('Synthetic Finance Lead');
    await first.getByTestId('ak-rq-more').click();
    await expect(first.getByTestId('ak-rq-comment-count')).toHaveAttribute('data-count', '1');
    await expect(reviewer.getByTestId('ak-rq-mine')).toHaveAttribute('data-count', '1');
    await reviewer.getByTestId('ak-rq-mine').click();
    await expect(reviewer.getByTestId('ak-wk-row')).toHaveCount(1);
    await reviewer.getByTestId('ak-rq-mine').click();
    await reviewer.getByTestId('ak-rq-overdue').click();
    await expect(reviewer.getByTestId('ak-wk-row')).toHaveCount(1);
    await shot(reviewer, '74-review-queue');
    // UAT: its own group with an execution summary counted from recorded results.
    await reviewer.goto(`${HOME}?view=decisions&group=uat`);
    await expect(reviewer.getByTestId('ak-wk-row')).toHaveCount(65);
    await expect(reviewer.locator('[data-testid="ak-uat-row"][data-type="extended_uat"]')).toHaveAttribute('data-not-tested', '22');
    await expect(reviewer.getByTestId('ak-uat')).toContainText(en['ak.rq.uat.note']);
    await shot(reviewer, '75-uat-execution-summary');
    // A conversation scenario: its messages are listed; the result is not preselected; missing fields are named in words.
    await reviewer.goto(`${HOME}?view=decisions&item=IX-06`);
    await expect(reviewer.getByTestId('ak-wk-turns').locator('li')).toHaveCount(3);
    await expect(reviewer.getByTestId('ak-wk-decision')).toHaveValue('');
    await expect(reviewer.getByTestId('ak-wk-decision').locator('option')).toHaveText([en['ak.wk.result.choose'], en['ak.wk.d.pass'], en['ak.wk.d.fail'], en['ak.wk.d.blocked'], en['ak.wk.d.retest_required']]);
    await reviewer.getByTestId('ak-wk-reason').fill('Synthetic e2e');
    await reviewer.getByTestId('ak-wk-save').click();
    await expect(reviewer.getByTestId('ak-wk-form-error')).toHaveText(en['ak.wk.result.choose']);
    await reviewer.getByTestId('ak-wk-decision').selectOption('retest_required');
    await reviewer.getByTestId('ak-wk-save').click();
    await expect(reviewer.getByTestId('ak-wk-form-error')).toContainText(en['ak.wk.missing']);
    await expect(reviewer.getByTestId('ak-wk-form-error')).toContainText(en['ak.wk.f.tester']);
    await expect(reviewer.getByTestId('ak-wk-form-error')).not.toContainText(/performedOn|details_required|environment\b,/);
    await expect(reviewer.getByTestId('ak-wk-uat')).toContainText(`${en['ak.wk.missing']} ${en['ak.wk.f.performedOn']}`);   // and beside the field itself
    expect((await sql('select count(*)::int as n from "AssistantReviewDecision" where "itemId" = $1', ['IX-06'])).rows[0].n).toBe(0);   // nothing was recorded as run
    // A view-only account reads the reviewer but cannot set one; it may still comment.
    const viewer = await (await browser.newContext()).newPage(); await signIn(viewer, U.viewer);
    await viewer.goto(`${HOME}?view=decisions&item=RD-05`);
    await expect(viewer.getByTestId('ak-rq-assign-cannot')).toContainText('Synthetic Finance Lead');
    await expect(viewer.getByTestId('ak-rq-assign-form')).toHaveCount(0);
    expect((await api('POST', `${BASE}/review/items/RD-05/assignment`, U.viewer, { assignee: 'Someone' })).status).toBe(403);
    // Phone widths: stacked cards, the primary action in view, filters folded away, nothing scrolls sideways.
    for (const width of WIDTHS) {
      await reviewer.setViewportSize({ width, height: 844 });
      await reviewer.goto(`${HOME}?view=decisions`);
      await expect(reviewer.getByTestId('ak-wk-row').first().getByTestId('ak-wk-open')).toBeVisible();
      await expect(reviewer.getByTestId('ak-wk-f-type')).toBeHidden();
      await noSidewaysScroll(reviewer);
    }
    await reviewer.getByTestId('ak-wk-filters-toggle').click();
    await expect(reviewer.getByTestId('ak-wk-f-type')).toBeVisible();
    await noSidewaysScroll(reviewer);
    await shot(reviewer, '76-review-queue-phone');
    await reviewer.goto(`${HOME}?view=decisions&item=RD-05`); await expect(reviewer.getByTestId('ak-rq-notes')).toBeVisible(); await noSidewaysScroll(reviewer);
    await sql('delete from "AssistantReviewNote" where "actorId" like $1', ['e2e_ak_%']);
    await reviewer.context().close(); await viewer.context().close();
  });

  test('AI-3A: Kiswahili drafts: an AI draft is a proposal; a person edits, a different native reviewer approves; nothing is published', async ({ browser }) => {
    const KEY = 'knowledge.reply.sayMore';
    const clean = async () => { await sql('delete from "AssistantTranslationDraftEvent" where "actorId" like $1', ['e2e_ak_%']); await sql('delete from "AssistantTranslationDraft" where "editedByActorId" like $1', ['e2e_ak_%']); };
    await clean();
    const translator = await (await browser.newContext()).newPage(); await signIn(translator, U.translator);
    await translator.goto(`${HOME}?view=translations`);
    await expect(translator.getByTestId('ak-kd')).toBeVisible();
    const count = (state: string) => translator.locator(`[data-testid="ak-kd-count"][data-state="${state}"]`);
    await expect(count('ai_generated_draft')).toHaveAttribute('data-count', '225');   // 151 from the workbook + 41 added in AI-3B + 13 in AI-3B.3 (ten payment replies, three interface lines) + 20 in AI-3B.2 (journey names, partnership sentences, preview controls)
    await expect(count('awaiting_native_review')).toHaveAttribute('data-count', '59');   // every existing draft is kept
    await expect(count('missing')).toHaveAttribute('data-count', '0');
    await expect(count('native_approved')).toHaveAttribute('data-count', '0');
    await expect(count('published')).toHaveAttribute('data-count', '0');
    await translator.getByTestId('ak-kd-f-q').fill(KEY); await translator.getByTestId('ak-kd-f-q').blur();
    const entry = translator.locator(`[data-testid="ak-kd-entry"][data-key="${KEY}"]`);
    await expect(entry).toHaveAttribute('data-state', 'ai_generated_draft');
    await expect(entry.getByTestId('ak-kd-ai')).toContainText(en['ak.kd.ai']);
    await expect(entry.getByTestId('ak-kd-submit')).toHaveCount(0);   // an AI draft cannot be sent for review as it stands
    expect((await api('POST', `${BASE}/review/translations/${KEY}/submit`, U.translator, {})).status).toBe(409);
    expect((await api('POST', `${BASE}/review/translations/${KEY}/review`, U.translationReviewer, { decision: 'approve', reviewedBy: 'Synthetic Native Reviewer' })).status).toBe(409);
    await entry.getByTestId('ak-kd-edit').click();
    await entry.getByTestId('ak-kd-text').fill('');
    await entry.getByTestId('ak-kd-save').click();
    await expect(entry.getByTestId('ak-kd-form')).toContainText(en['ak.err.text_required']);
    await entry.getByTestId('ak-kd-use-ai').click();
    await expect(entry.getByTestId('ak-kd-text')).not.toHaveValue('');
    await entry.getByTestId('ak-kd-text').fill(`Niambie zaidi kidogo, unahitaji msaada gani? (${run})`);
    await entry.getByTestId('ak-kd-save').click();
    await expect(entry.getByTestId('ak-kd-form')).toContainText(en['ak.err.editedBy_required']);
    await entry.getByTestId('ak-kd-name').fill('Synthetic Translator');
    await entry.getByTestId('ak-kd-save').click();
    await expect(entry).toHaveAttribute('data-state', 'human_edited_draft');
    await expect(entry.getByTestId('ak-kd-ai')).toBeVisible();   // the AI draft stays beside the person's text
    await entry.getByTestId('ak-kd-submit').click();
    await expect(entry).toHaveAttribute('data-state', 'awaiting_native_review');
    await expect(entry.getByTestId('ak-kd-review')).toHaveCount(0);   // the translator cannot review
    await shot(translator, '77-kiswahili-drafts');

    const native = await (await browser.newContext()).newPage(); await signIn(native, U.translationReviewer);
    await native.goto(`${HOME}?view=translations`);
    await native.getByTestId('ak-kd-f-q').fill(KEY); await native.getByTestId('ak-kd-f-q').blur();
    const theirs = native.locator(`[data-testid="ak-kd-entry"][data-key="${KEY}"]`);
    await expect(theirs.getByTestId('ak-kd-edit')).toHaveCount(0);   // the reviewer cannot write
    await theirs.getByTestId('ak-kd-approve').click();
    await expect(theirs.getByTestId('ak-kd-review')).toContainText(en['ak.err.reviewedBy_required']);
    await theirs.getByTestId('ak-kd-reviewer').fill('synthetic translator');
    await theirs.getByTestId('ak-kd-approve').click();
    await expect(theirs.getByTestId('ak-kd-review')).toContainText(en['ak.err.reviewer_must_differ_from_writer']);
    await theirs.getByTestId('ak-kd-reviewer').fill('Synthetic Native Reviewer');
    await theirs.getByTestId('ak-kd-request').click();
    await expect(theirs.getByTestId('ak-kd-review')).toContainText(en['ak.err.note_required']);
    await theirs.getByTestId('ak-kd-approve').click();
    await expect(theirs).toHaveAttribute('data-state', 'native_approved');
    await theirs.getByTestId('ak-kd-history-toggle').click();
    await expect(theirs.getByTestId('ak-kd-event')).toHaveCount(3);
    await expect(theirs.getByTestId('ak-kd-event').first()).toHaveAttribute('data-action', 'approve');
    await native.reload();
    await expect(native.locator('[data-testid="ak-kd-count"][data-state="native_approved"]')).toHaveAttribute('data-count', '1');
    await expect(native.locator('[data-testid="ak-kd-count"][data-state="published"]')).toHaveAttribute('data-count', '0');   // approval publishes nothing
    await expect(native.getByTestId('ak-ts-now').locator('td')).toHaveText(['210', '81', '129', '59', '151', '0']);   // the release ledger is untouched
    // A view-only account reads; phone widths fit.
    const viewer = await (await browser.newContext()).newPage(); await signIn(viewer, U.viewer);
    await viewer.goto(`${HOME}?view=translations`);
    await expect(viewer.getByTestId('ak-kd-cannot')).toHaveText(en['ak.kd.cannotEdit']);
    await expect(viewer.getByTestId('ak-kd-edit')).toHaveCount(0);
    expect((await api('PUT', `${BASE}/review/translations/${KEY}`, U.viewer, { text: 'x', editedBy: 'Viewer' })).status).toBe(403);
    for (const width of WIDTHS) { await viewer.setViewportSize({ width, height: 844 }); await expect(viewer.getByTestId('ak-kd-entry').first()).toBeVisible(); await noSidewaysScroll(viewer); }
    await shot(viewer, '78-kiswahili-drafts-phone');
    await clean();
    await translator.context().close(); await native.context().close(); await viewer.context().close();
  });

  test('AI-3B.1: Customer preview: one staff strip, full screen, role starters, journeys, Kiswahili customer controls, read more, handover; the conversation comes first on a phone', async ({ browser }) => {
    const drafts = await importRealDrafts();
    try {
    const of = (key: string) => drafts.find(d => d.articleKey === key)!.en;
    const info = await ok('GET', `${BASE}/preview/customer`, U.viewer);
    const copy = info.customer.ui as Record<string, { en: string; sw: string }>;
    const flexi = (page: Page) => page.locator('[data-testid="ak-cp-msg"][data-who="flexi"]');
    const author = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage(); await signIn(author, U.author);
    await preview(author);
    await author.getByTestId('ak-cp-mode').getByRole('button', { name: en['ak.cp.mode.draft'], exact: true }).click();

    // One staff indicator, short, always there; the long explanation is one tap away. The general Playground notice is not repeated.
    await expect(author.getByTestId('ak-cp-banner')).toHaveCount(1);
    await expect(author.getByTestId('ak-cp-banner')).toHaveText(en['ak.cp.banner']);
    await expect(author.getByTestId('ak-cp-label')).toHaveText(en['ak.cp.label.draft']);
    await expect(author.getByTestId('ak-pg-label')).toHaveCount(0);
    await expect(author.getByTestId('ak-cp-about')).toBeHidden();
    await author.getByTestId('ak-cp-about-toggle').click();
    await expect(author.getByTestId('ak-cp-about')).toContainText(en['ak.cp.about.draft']);
    await author.getByTestId('ak-cp-about-toggle').click();

    // Six starting experiences. An organisation enquiry starts with questions, and a business is asked what kind it is.
    await expect(author.getByTestId('ak-cp-persona').locator('option')).toHaveText(['guest', 'member', 'gym_owner', 'trainer', 'vendor', 'organisation'].map(r => en[`ak.cp.role.${r}`]));
    await author.getByTestId('ak-cp-persona').selectOption('organisation');
    await expect(author.getByTestId('ak-cp-starter')).toHaveCount(4);
    await author.getByTestId('ak-cp-starter').filter({ hasText: /register my business/i }).click();
    let reply = flexi(author).first();
    await expect(reply).toHaveAttribute('data-kind', 'clarify');
    expect(await reply.getByTestId('ak-cp-journey').evaluateAll(els => els.map(e => e.getAttribute('data-code')))).toEqual(info.journeys.business);
    await reply.locator('[data-testid="ak-cp-journey"][data-code="hospitality"]').click();
    reply = flexi(author).nth(1);
    await expect(reply).not.toHaveAttribute('data-kind', 'answer');   // no approved information: nothing is invented
    await expect(reply.getByTestId('ak-cp-text')).not.toContainText(/TSh|TZS|%|discount|commission|@|\+255/i);
    await expect(reply.getByTestId('ak-cp-support-button')).toHaveText(copy.contactSupport.en);
    await reply.getByTestId('ak-cp-support-button').click();
    await expect(reply.getByTestId('ak-cp-handover')).toHaveText(en['ak.cp.support.note']);
    await shot(author, '80-preview-organisation-desktop');

    // A guest who only says "register" chooses one of five journeys.
    await author.getByTestId('ak-cp-persona').selectOption('guest');
    await expect(author.getByTestId('ak-cp-msg')).toHaveCount(0);
    reply = await say(author, 'I want to register');
    expect(await reply.getByTestId('ak-cp-journey').evaluateAll(els => els.map(e => e.getAttribute('data-code')))).toEqual(info.journeys.joining);
    await reply.locator('[data-testid="ak-cp-journey"][data-code="member"]').click();
    reply = flexi(author).nth(1);
    await expect(reply).toHaveAttribute('data-kind', 'answer');
    // A long article shows its opening, with the rest one tap away.
    const more = reply.getByTestId('ak-cp-more');
    await expect(more).toHaveText(copy.readMore.en); await expect(more).toHaveAttribute('aria-expanded', 'false');
    expect(((await reply.getByTestId('ak-cp-text').textContent()) ?? '').length).toBeLessThan(of('create-account').answer.length);
    await more.click();
    await expect(reply.getByTestId('ak-cp-text')).toHaveText(of('create-account').answer);
    await expect(more).toHaveText(copy.showLess.en);

    // The customer's language changes the customer's controls and keeps the conversation. The staff strip stays in the staff language.
    await author.getByTestId('ak-cp-lang-sw').click();
    await expect(author.getByTestId('ak-cp-msg')).toHaveCount(4);
    await expect(author.getByTestId('ak-cp-send')).toHaveText(copy.send.sw);
    await expect(author.getByTestId('ak-cp-reset')).toHaveText(copy.startAgain.sw);
    await expect(author.getByTestId('ak-cp-input')).toHaveAttribute('placeholder', copy.typeYourQuestion.sw);
    await expect(author.getByTestId('ak-cp-sub')).toHaveText(copy.assistantDescription.sw);
    await expect(more).toHaveText(copy.showLess.sw);
    await expect(author.getByTestId('ak-cp-banner')).toHaveText(en['ak.cp.banner']);
    await expect(author.getByTestId('ak-cp-locale')).toHaveValue('sw');
    await reply.getByTestId('ak-cp-helpful').click();
    await expect(reply.getByTestId('ak-cp-rated')).toHaveText(copy.thanksForFeedback.sw);
    await author.getByTestId('ak-cp-reset').click();
    await expect(author.getByTestId('ak-cp-msg')).toHaveCount(0);
    await expect(author.getByTestId('ak-cp-greeting')).toHaveText(copy.greeting_guest.sw);
    await expect(author.getByTestId('ak-cp-empty')).toHaveText(copy.tryAsking.sw);
    await author.getByTestId('ak-cp-send').click();   // nothing typed: said in the customer's language
    await expect(author.getByTestId('ak-cp-error')).toHaveText(copy.emptyState.sw);
    // Kiswahili registration is read only with the proposed language, which is a labelled simulation.
    await author.getByTestId('ak-cp-mode').getByRole('button', { name: en['ak.cp.mode.proposed_language'], exact: true }).click();
    reply = await say(author, 'Nataka kujiunga');
    await expect(reply.getByTestId('ak-cp-journey')).toHaveCount(5);
    await expect(reply.getByTestId('ak-cp-journeys').locator('p')).toHaveText(copy.chooseOne.sw);
    await shot(author, '81-preview-kiswahili-desktop');

    // Full screen: the staff strip stays, the keyboard works, Escape leaves, and diagnostics sit apart from the chat.
    await author.getByTestId('ak-cp-full-toggle').click();
    await expect(author.getByTestId('ak-cp')).toHaveAttribute('data-full', 'yes');
    await expect(author.getByTestId('ak-cp')).toHaveAttribute('role', 'dialog');
    await expect(author.getByTestId('ak-cp-banner')).toBeVisible();
    await expect(author.getByTestId('ak-cp-label')).toHaveText(en['ak.cp.label.proposed_language']);
    await expect(author.getByTestId('ak-cp-input')).toBeFocused();
    await author.keyboard.type('FitFlex ni nini?'); await author.keyboard.press('Enter');
    await expect(flexi(author)).toHaveCount(2);
    await author.getByTestId('ak-cp-diag-toggle').click();
    await expect(author.getByTestId('ak-cp-diag-article')).toContainText('what-is-fitflex');
    await expect(author.getByTestId('ak-cp-log')).not.toContainText(/what-is-fitflex|match points/i);
    await shot(author, '82-preview-full-screen-desktop');
    for (let i = 0; i < 40; i += 1) { await author.keyboard.press('Tab'); expect(await author.evaluate(() => Boolean(document.activeElement?.closest('[data-testid="ak-cp"]')))).toBe(true); }
    await author.keyboard.press('Escape');
    await expect(author.getByTestId('ak-cp')).toHaveAttribute('data-full', 'no');
    await expect(author.getByTestId('ak-cp-full-toggle')).toBeFocused();
    await author.context().close();

    // The portal in Kiswahili: staff chrome is the (placeholder) staff language; the customer side follows the preview language.
    const swStaff = await (await browser.newContext()).newPage(); await signIn(swStaff, U.author, 'sw');
    await swStaff.goto(`${HOME}?view=playground`); await swStaff.getByTestId('ak-pg-mode').getByRole('button').nth(1).click();
    await expect(swStaff.getByTestId('ak-cp-banner')).toContainText(en['ak.cp.banner']);
    await expect(swStaff.getByTestId('ak-cp-banner')).not.toHaveText(en['ak.cp.banner']);
    await expect(swStaff.getByTestId('ak-cp-send')).toHaveText(copy.send.en);
    await swStaff.context().close();

    // A phone, opened fresh: settings are closed and the conversation, its starters and the message box are on the first screen.
    for (const width of WIDTHS) {
      const phone = await (await browser.newContext({ viewport: { width, height: 844 } })).newPage(); await signIn(phone, U.author);
      await preview(phone);
      await expect(phone.getByTestId('ak-cp-controls')).toBeHidden();
      await expect(phone.getByTestId('ak-cp-greeting')).toBeVisible();
      // Nothing the customer needs sits under the environment strip a non-production build shows at the bottom.
      const strip = await phone.evaluate(() => (document.querySelector('[data-testid="env-banner"]') as HTMLElement | null)?.offsetHeight ?? 0);
      for (const id of ['ak-cp-banner', 'ak-cp-greeting', 'ak-cp-input', 'ak-cp-send']) { const box = await phone.getByTestId(id).boundingBox(); expect(box!.y, `${id} at ${width}`).toBeGreaterThanOrEqual(0); expect(box!.y + box!.height, `${id} at ${width}`).toBeLessThanOrEqual(844 - strip); }
      expect(await phone.evaluate(() => window.scrollY)).toBe(0);
      await noSidewaysScroll(phone);
      if (width === 390) {
        await shot(phone, '83-preview-phone-first-screen');
        await phone.getByTestId('ak-cp-settings-toggle').click();
        await phone.getByTestId('ak-cp-mode').getByRole('button', { name: en['ak.cp.mode.draft'], exact: true }).click();
        await phone.getByTestId('ak-cp-persona').selectOption('member');
        await phone.getByTestId('ak-cp-settings-toggle').click();
        await phone.getByTestId('ak-cp-full-toggle').click();
        await expect(phone.getByTestId('ak-cp-label')).toHaveText(en['ak.cp.label.draft']);
        await phone.getByTestId('ak-cp-starter').first().click();
        await expect(flexi(phone)).toHaveCount(1);
        for (const id of ['ak-cp-banner', 'ak-cp-input', 'ak-cp-send', 'ak-cp-reset']) { const box = await phone.getByTestId(id).boundingBox(); expect(box!.y + box!.height, id).toBeLessThanOrEqual(844 - strip); if (id !== 'ak-cp-banner') expect(box!.height, id).toBeGreaterThanOrEqual(40); }
        await noSidewaysScroll(phone);
        await shot(phone, '84-preview-phone-full-screen');
        await phone.getByTestId('ak-cp-lang-sw').click();
        await expect(phone.getByTestId('ak-cp-send')).toHaveText(copy.send.sw);
        await noSidewaysScroll(phone);
        await shot(phone, '85-preview-phone-full-screen-kiswahili');
      }
      await phone.context().close();
    }
    await sql('delete from "AssistantPlaygroundFeedback" where "actorId" like $1', ['e2e_ak_%']);
    } finally { await removeImportedDrafts(); }
  });

  test('AI-3B.1: translation dashboard keeps six figures apart; the engineering review approves nothing; the model connector is shut and sends nothing', async ({ browser }) => {
    const d = await ok('GET', `${BASE}/review/translation-dashboard`, U.viewer);
    const viewer = await (await browser.newContext()).newPage(); await signIn(viewer, U.viewer);
    await viewer.goto(`${HOME}?view=translations`);
    await expect(viewer.getByTestId('ak-td')).toBeVisible();
    const cell = (id: string) => viewer.getByTestId(`ak-td-${id}`);
    // The historical inventory, as the owner expects it.
    for (const [id, n] of [['history-entries', 210], ['history-p1', 81], ['history-p2', 129], ['history-missing', 151], ['history-existing', 59], ['history-with-ai', 24], ['history-unchanged', 35]] as const) await expect(cell(id)).toHaveText(String(n));
    // Live counts, the same as the server's; real knowledge has nothing approved or published, and synthetic approvals are a separate figure.
    await expect(cell('approved-total')).toHaveText(String(d.humanApproved.entries));
    await expect(cell('published-in-force')).toHaveText(String(d.publishedCustomerWording.realArticlesInForce));
    await expect(cell('published-sw')).toHaveText(String(d.publishedCustomerWording.realArticlesWithApprovedKiswahili));
    await expect(cell('published-live')).toHaveText(en['ak.td.no']);
    await expect(cell('synthetic-sw')).toHaveText(String(d.syntheticDemonstrations.withApprovedKiswahili));
    await expect(viewer.getByTestId('ak-td-cat')).toHaveCount(6);
    await expect(viewer.getByTestId('ak-td-expressions')).toContainText('409');
    expect(d.languageExpressions.proposedInUse).toBe(0);
    await shot(viewer, '86-translation-dashboard');
    // The engineering review: mechanical, changes no human draft, approves nothing.
    const review = await ok('GET', `${BASE}/review/kiswahili-engineering-review?check=glossary`, U.viewer);
    await expect(viewer.getByTestId('ak-kr-summary')).toHaveAttribute('data-changed', '0');
    await expect(viewer.getByTestId('ak-kr-summary')).toHaveAttribute('data-approved', '0');
    await viewer.getByTestId('ak-kr-check').selectOption('glossary');
    await viewer.getByTestId('ak-kr-list').locator('summary').click();
    await expect(viewer.getByTestId('ak-kr-finding')).toHaveCount(review.findings.length);
    await noSidewaysScroll(viewer);

    // The model connector: shut at the first switch, nothing connected, nothing spent. A viewer cannot run the comparison.
    await viewer.goto(`${HOME}?view=playground`);
    await viewer.getByTestId('ak-pg-mode').getByRole('button', { name: en['ak.pg.mode.model'], exact: true }).click();
    await expect(viewer.getByTestId('ak-mc')).toHaveAttribute('data-open', 'no');
    await expect(viewer.getByTestId('ak-mc-banner')).toContainText(en['ak.mc.shut']);
    await expect(viewer.getByTestId('ak-mc-reason')).toContainText(en['ak.mc.gate.connector_off']);
    await expect(viewer.getByTestId('ak-mc-gate').first()).toHaveAttribute('data-state', 'stops_here');
    await expect(viewer.locator('[data-testid="ak-mc-gate"][data-state="set"]')).toHaveCount(0);
    await expect(viewer.getByTestId('ak-mc-provider')).toHaveCount(2);
    await expect(viewer.getByTestId('ak-mc-connected')).toHaveText([en['ak.td.no'], en['ak.td.no']]);
    await expect(viewer.getByTestId('ak-mc-usage')).toHaveAttribute('data-requests', '0');
    await expect(viewer.getByTestId('ak-mc-payload')).toHaveAttribute('data-approved', 'no');
    await expect(viewer.getByTestId('ak-mc-needs')).toBeVisible();
    await expect(viewer.getByTestId('ak-mc')).not.toContainText(/sk-|Bearer /);
    expect((await api('POST', `${BASE}/model/compare`, U.viewer, { questionId: 'ai3b.en.registration.01' })).status).toBe(403);
    expect((await api('POST', `${BASE}/model/compare`, U.author, { query: 'How do I pay?' })).status).toBe(400);   // typed text is never accepted
    for (const url of ['/model/status', '/model/questions', '/preview/customer', '/review/translation-dashboard']) expect((await api('GET', `${BASE}${url}`, U.outsider)).status).toBe(403);
    await viewer.context().close();

    const author = await (await browser.newContext()).newPage(); await signIn(author, U.author);
    await author.goto(`${HOME}?view=playground`);
    await author.getByTestId('ak-pg-mode').getByRole('button', { name: en['ak.pg.mode.model'], exact: true }).click();
    await author.getByTestId('ak-mc-find').fill('register'); await author.getByTestId('ak-mc-find').blur();
    await expect(author.getByTestId('ak-mc-question').locator('option').first()).toContainText(/register/i);
    await author.getByTestId('ak-mc-run').click();
    await expect(author.getByTestId('ak-mc-row')).toHaveCount(6);
    for (const design of ['A', 'B']) await expect(author.locator(`[data-testid="ak-mc-row"][data-design="${design}"]`)).toHaveAttribute('data-ran', 'yes');
    for (const design of ['C', 'D', 'E', 'F']) { const row = author.locator(`[data-testid="ak-mc-row"][data-design="${design}"]`); await expect(row).toHaveAttribute('data-ran', 'no'); await expect(row.getByTestId('ak-mc-notrun')).toContainText(en['ak.mc.notRun']); }
    await shot(author, '87-model-connector-shut');
    await author.setViewportSize({ width: 390, height: 844 });
    await noSidewaysScroll(author);
    expect((await sql('select count(*)::int as n from "AssistantModelUsage"')).rows[0].n).toBe(0);   // nothing was reserved, sent or spent
    await author.context().close();
  });

  // ── AI-3B.2 ─────────────────────────────────────────────────────────────────
  test('AI-3B.2: the language can be changed in the middle of a conversation; earlier messages stay as written and nothing unapproved passes as Kiswahili', async ({ browser }) => {
    const drafts = await importRealDrafts();
    try {
    const info = await ok('GET', `${BASE}/preview/customer`, U.viewer);
    const copy = info.customer.ui as Record<string, { en: string; sw: string }>;
    const flexi = (page: Page) => page.locator('[data-testid="ak-cp-msg"][data-who="flexi"]');
    const lang = (page: Page, l: 'en' | 'sw') => page.getByTestId(`ak-cp-lang-${l}`).click();
    const mode = (page: Page, m: string) => page.getByTestId('ak-cp-mode').getByRole('button', { name: en[`ak.cp.mode.${m}`], exact: true }).click();
    const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage(); await signIn(page, U.author);
    await preview(page);

    // The avatar is the FitFlex mark that ships with the portal, and it loads.
    expect(info.avatar.asset).toBe('/brand/fitflex-icon.png');
    expect(await page.getByTestId('ak-cp-avatar').first().locator('img').evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0);

    // A new conversation in Kiswahili: greeting, starters, controls. No change note: nothing came before it.
    await mode(page, 'proposed_language');
    await lang(page, 'sw');
    await expect(page.getByTestId('ak-cp-greeting')).toHaveText(info.greetings.guest.sw);
    await expect(page.getByTestId('ak-cp-language-changed')).toHaveCount(0);
    await expect(page.getByTestId('ak-cp-empty')).toHaveText(copy.tryAsking.sw);
    const first = await say(page, 'FitFlex ni nini?');
    await expect(first).toHaveAttribute('data-kind', 'answer');
    await expect(first.getByTestId('ak-cp-proposed')).toBeVisible();              // staff are told the wording is a proposal
    const before = await first.getByTestId('ak-cp-text').textContent();
    expect(before).not.toContain('SW PENDING');

    // Kiswahili to English: kept, marked, not re-translated. The next answer is in English.
    await lang(page, 'en');
    await expect(page.getByTestId('ak-cp-msg')).toHaveCount(2);
    await expect(page.getByTestId('ak-cp-language-changed')).toHaveCount(1);
    await expect(page.getByTestId('ak-cp-language-changed')).toContainText(copy.languageChangedTo_en.en);
    await expect(first.getByTestId('ak-cp-text')).toHaveText(before!);
    const second = await say(page, 'What is a FitFlex pass?');
    await expect(second.getByTestId('ak-cp-text')).toHaveAttribute('data-language', 'en');

    // English to Kiswahili after a sensitive enquiry: the reply still confirms no payment.
    const pay = await say(page, 'My payment failed, did you take my money?');
    await expect(pay.getByTestId('ak-cp-text')).not.toContainText(/we (have )?received your payment|payment (is|was) (confirmed|successful)|refunded/i);
    await lang(page, 'sw');
    await expect(page.getByTestId('ak-cp-language-changed')).toHaveCount(2);
    await expect(page.getByTestId('ak-cp-language-changed').nth(1)).toContainText(copy.languageChangedTo_sw.sw);
    // Changing back and forth without asking leaves one line, not three.
    await lang(page, 'en'); await lang(page, 'sw');
    await expect(page.getByTestId('ak-cp-language-changed')).toHaveCount(2);
    const third = await say(page, 'Malipo yangu yamefanikiwa?');
    await expect(third.getByTestId('ak-cp-text')).not.toContainText(/yamefanikiwa\b.*(ndiyo)|tumepokea malipo yako/i);
    // A question in both languages at once.
    const mixed = await say(page, 'Nataka kujua how do I find a gym?');
    await expect(mixed).toHaveAttribute('data-kind', /answer|clarify/);
    await page.getByTestId('ak-cp-full-toggle').click();
    await page.getByTestId('ak-cp-language-changed').nth(1).scrollIntoViewIfNeeded();
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, '90-preview-kiswahili-switched.png') });
    await page.keyboard.press('Escape');

    // Without an approved translation, and outside the labelled simulation, the English is shown and says that it is English.
    await mode(page, 'draft');
    await expect(page.getByTestId('ak-cp-msg')).toHaveCount(0);
    const only = await say(page, 'What is FitFlex?');
    await expect(only).toHaveAttribute('data-kind', 'answer');
    await expect(only.getByTestId('ak-cp-text')).toHaveAttribute('data-language', 'en');
    await expect(only.getByTestId('ak-cp-english-only')).toHaveText(copy.englishOnlyAnswer.sw);
    await shot(page, '91-preview-kiswahili-english-only');

    // A gym member who asks for a nearby gym is offered member topics, never gym-owner registration.
    await lang(page, 'en');
    await page.getByTestId('ak-cp-persona').selectOption('member');
    await expect(page.getByTestId('ak-cp-greeting')).toHaveText(info.greetings.member.en);
    await shot(page, '92-preview-member-english');
    const near = await say(page, 'How do I find a gym near me?');
    await expect(near).toHaveAttribute('data-kind', 'answer');
    const offers = await near.locator('[data-testid="ak-cp-followup"], [data-testid="ak-cp-option"], [data-testid="ak-cp-journey"]').allTextContents();
    expect(offers.join(' | ')).not.toMatch(/gym owner|list (my|your) gym|gym join|own a gym|become a (vendor|trainer)|sell on/i);
    await shot(page, '93-preview-member-follow-ups');
    // Each persona has its own greeting, in both languages.
    expect(new Set(Object.values(info.greetings as Record<string, { en: string }>).map(g => g.en)).size).toBe(6);
    await page.context().close();
    } finally { await removeImportedDrafts(); }
  });

  test('AI-3B.2: Usage and Cost: one kind of activity at a time, a question counted once, costs "Not measured" until a provider reports one', async ({ browser }) => {
    test.setTimeout(240_000);
    const day = 24 * 3600_000; const iso = (n: number) => new Date(Date.now() + 3 * 3600_000 - n * day).toISOString().slice(0, 10);
    const clean = async () => { await sql('delete from "AssistantUsageEvent" where "trafficClass" in ($1,$2,$3)', ['staff_simulation', 'synthetic_fixture', 'uat_tester']); await sql('delete from "AssistantModelUsage" where purpose = $1', ['fixture']); await sql('delete from "AssistantUsageRate" where source like $1', ['Synthetic%']); };
    await clean();
    const drafts = await importRealDrafts();
    try {
      expect(drafts.length).toBeGreaterThan(30);
      const count = async (cls = 'staff_simulation') => (await ok('GET', `${BASE}/usage/report?period=day&trafficClass=${cls}`, U.viewer)).adoption;
      const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage(); await signIn(page, U.author);
      await preview(page);
      await expect.poll(async () => (await count()).sessionsOpened).toBeGreaterThan(0);
      expect(await count()).toMatchObject({ questions: 0, conversations: 0 });       // an opening is not a conversation
      await page.getByTestId('ak-cp-mode').getByRole('button', { name: en['ak.cp.mode.draft'], exact: true }).click();
      await say(page, 'What is FitFlex?');
      expect(await count()).toMatchObject({ questions: 1, responses: 1, conversations: 1 });

      // The connection breaks after the server has answered. Sending the same question again is not a second question.
      let broken = 0;
      await page.route('**/preview/messages', async (route) => { if (route.request().method() !== 'POST' || broken) return route.fallback(); broken += 1; await route.fetch(); return route.abort('connectionreset'); });
      await page.getByTestId('ak-cp-input').fill('What is a pass?'); await page.getByTestId('ak-cp-send').click();
      await expect(page.getByTestId('ak-cp-error')).toBeVisible();
      await say(page, 'What is a pass?');
      expect(broken).toBe(1);
      expect(await count()).toMatchObject({ questions: 2, responses: 2, conversations: 1 });
      await page.locator('[data-testid="ak-cp-helpful"]').last().click();
      await expect(page.getByTestId('ak-cp-rated')).toHaveCount(1);
      await page.getByTestId('ak-cp-reset').click();
      await expect.poll(async () => (await count()).resets).toBe(1);
      expect((await count()).conversations).toBe(1);                                 // a reset alone starts nothing
      await say(page, 'How do I find a gym?');
      expect(await count()).toMatchObject({ questions: 3, conversations: 2 });
      expect((await count('customer')).questions).toBe(0);
      // No question is stored anywhere in the usage table.
      expect(JSON.stringify((await sql('select * from "AssistantUsageEvent"', [])).rows)).not.toMatch(/What is|find a gym|e2e_ak_/i);
      await page.context().close();

      const viewer = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage(); await signIn(viewer, U.viewer);
      await viewer.goto(`${HOME}?view=usage`);
      await expect(viewer.getByTestId('ak-us-class-note')).toHaveText(en['ak.us.cn.staff_simulation']);
      await expect(viewer.getByTestId('ak-us-measured')).toHaveAttribute('data-measured', 'no');
      await expect(viewer.getByTestId('ak-us-v-cost')).toHaveText(en['ak.us.notMeasured']);
      await expect(viewer.getByTestId('ak-us-v-cpr')).toHaveText(en['ak.us.notMeasured']);
      await expect(viewer.getByTestId('ak-us-v-satisfaction')).toHaveText('1 / 1 (100%)');
      await expect(viewer.getByTestId('ak-us-v-participation')).toHaveText('1 / 3 (33.3%)');   // helpful is read beside how many replied
      await expect(viewer.getByTestId('ak-us-v-solved')).toHaveText(en['ak.us.notMeasured']);   // nobody was asked: not measured, not nought
      await expect(viewer.getByTestId('ak-us-v-handover-done')).toHaveText(en['ak.us.notMeasured']);
      await expect(viewer.getByTestId('ak-us-recon-why')).toHaveText(en['ak.us.x.no_model_used']);
      await expect(viewer.getByTestId('ak-us-budget')).toHaveAttribute('data-set', 'no');
      await expect(viewer.getByTestId('ak-us-no-conversion')).toHaveText(en['ak.us.noConversion']);
      await expect(viewer.getByTestId('ak-us-rate-form')).toHaveCount(0);            // a rate is set by a publisher
      await shot(viewer, '94-usage-staff-simulation');
      await viewer.getByTestId('ak-us-class').selectOption('customer');
      await expect(viewer.getByTestId('ak-us-empty')).toBeVisible();
      await expect(viewer.getByTestId('ak-us-class-note')).toHaveText(en['ak.us.cn.customer']);

      // Made-up figures, labelled as such by class and on the screen, to show the dashboard filled in. ONE COHERENT EXAMPLE:
      // seven days, 62 conversations of three questions = 186 questions. 40 replies used a model, so there are 40 rows in the
      // ledger. Four were tried twice (three worked the second time, one failed twice) and one timed out: 44 requests =
      // 38 that succeeded + 5 that failed + 1 that timed out. Six reported no cost and are counted at the most one can cost.
      const h = (x: string) => `encode(sha256((${x})::bytea), 'hex')`;
      const at = `((date_trunc('day', now() at time zone 'Africa/Dar_es_Salaam') + interval '10 hours') at time zone 'Africa/Dar_es_Salaam') - make_interval(days => d) + make_interval(mins => q)`;
      await sql(`insert into "AssistantUsageEvent" (id, "eventKey", at, "trafficClass", environment, type, "sessionRef", "conversationNo", "turnRef", "visitorKind", "userRef", locale, persona, "replyKind", "modelConsulted", "articleKey", topic, "questionLanguage", feedback, resolution)
        select 'fx_' || k || '_' || t, ${h("'fx' || k || t")}, ${at}, 'synthetic_fixture', 'test', t, ${h("'s' || d || '_' || s")}, 1, ${h("'t' || k")},
          case when s % 3 = 0 then 'identified' else 'anonymous' end, case when s % 3 = 0 then ${h("'u' || (s % 9)")} end, case when s % 2 = 0 then 'sw' else 'en' end, (array['guest','member','gym_owner'])[1 + s % 3],
          case when t = 'response' then kind end, t = 'response' and n % 4 = 0 and n <= 160, case when t = 'response' and kind = 'answer' then 'find-gym' end,
          case when t = 'response' then (array['gym','pass','payment'])[1 + s % 3] end, case when t = 'question' then (array['en','sw','sw','mixed','unclassified'])[1 + n % 5] end,
          case when t = 'feedback' then case when n % 8 = 0 then 'unhelpful' else 'helpful' end end, case when t = 'resolution' then case when s % 5 = 0 then 'not_solved' else 'solved' end end
        from (select d, s, q, d || '_' || s || '_' || q as k, row_number() over (order by d, s, q) as n, (array['answer','answer','answer','clarify','no_answer'])[1 + (s + q) % 5] as kind
              from generate_series(0, 6) d, generate_series(1, 14) s, generate_series(1, 3) q where s <= 5 + (d * 7) % 10) x, unnest(array['question','response','feedback','resolution']) t
        where t in ('question','response') or (t = 'feedback' and n % 4 = 0) or (t = 'resolution' and q = 3 and s % 2 = 1)`, []);
      await sql(`insert into "AssistantModelUsage" (id, at, state, purpose, environment, provider, model, contract, "questionSha256", "questionChars", locale, "candidateCount", "reservedUsd", "reservedAttempts", "actualUsd", "inputTokens", "cachedInputTokens", "outputTokens", attempts, "succeededAttempts", "failedAttempts", "timedOutAttempts", "unresolvedAttempts", "unreportedUsd", outcome)
        select 'fx_m_' || n, at, 'settled', 'fixture', 'test', p.provider, p.model, 'synthetic', ${h("'q' || n")}, 30, 'en', 20, 0.0015, 2, ok * 0.000255 + (tries - ok) * 0.00075, ok * 2400, 0, ok * 30, tries, ok, tries - ok - late, late, tries - ok, (tries - ok) * 0.00075, case when ok = 1 then 'select_article' when late = 1 then 'timeout' else 'provider_error' end
        from (select at, n, 1 + (n % 10 = 0)::int as tries, (n not in (7, 40))::int as ok, (n = 7)::int as late from (select at, row_number() over (order by at, id) as n from "AssistantUsageEvent" where "trafficClass" = 'synthetic_fixture' and "modelConsulted") e) x
        join (values (0, 'openai', 'gpt-6-luna'), (1, 'anthropic', 'claude-haiku-5-5')) p(i, provider, model) on p.i = n % 2`, []);
      const publisher = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage(); await signIn(publisher, U.publisher);
      await publisher.goto(`${HOME}?view=usage`);
      await publisher.getByTestId('ak-us-class').selectOption('synthetic_fixture');
      await publisher.getByTestId('ak-us-period').getByRole('button', { name: en['ak.us.p.week'], exact: true }).click();
      await expect(publisher.getByTestId('ak-us-class-note')).toHaveText(en['ak.us.cn.synthetic_fixture']);
      await expect(publisher.getByTestId('ak-us-measured')).toHaveAttribute('data-measured', 'made-up');   // never called measured
      await expect(publisher.getByTestId('ak-us-measured')).toContainText(en['ak.us.madeUp.note']);
      await expect(publisher.getByTestId('ak-us-v-cost')).not.toContainText('TZS');     // no rate, no shillings
      await publisher.getByTestId('ak-us-rate-save').click();
      await expect(publisher.getByTestId('ak-us-rate-form').getByRole('alert')).toHaveText(en['ak.us.rate.need']);
      await publisher.getByTestId('ak-us-rate-value').fill('2500'); await publisher.getByTestId('ak-us-rate-from').fill(iso(25)); await publisher.getByTestId('ak-us-rate-source').fill('Synthetic example rate');
      await publisher.getByTestId('ak-us-rate-save').click();
      await expect(publisher.getByTestId('ak-us-rate')).toHaveAttribute('data-set', 'yes');
      const r = await ok('GET', `${BASE}/usage/report?period=week&trafficClass=synthetic_fixture`, U.viewer);
      expect(r.financial.cost.tzs).toBeCloseTo(r.financial.cost.usd * 2500, 2);
      await expect(publisher.getByTestId('ak-us-v-cost')).toContainText('TZS');
      await expect(publisher.getByTestId('ak-us-v-cpq')).not.toContainText(/USD 0\.0000(?!\d)/);   // a small cost is not shown as nothing
      await expect(publisher.getByTestId('ak-us-v-requests')).toHaveText(String(r.financial.providerRequests));
      // Every figure on the screen is the one worked out by hand above.
      const cost = 38 * 0.000255 + 6 * 0.00075;
      expect(r.reconciliation).toEqual({ customerQuestions: 186, repliesThatConsultedAModel: 40, consultations: 40, consultationsOutsideAConversation: 0, repliesWithoutALedgerRecord: 0, providerRequests: 44, retries: 4, stoppedBeforeSending: 0, inFlight: 0,
        successful: 38, failed: 5, timedOut: 1, outcomeNotRecorded: 0, billable: 38, billingUnresolved: 6, balanced: true, explanation: 'requests_differ_because_of_retries' });
      expect(r.founder).toMatchObject({ conversations: 62, questions: 186, modelConsultationRate: 0.2151 }); expect(r.founder.expenditure.usd).toBeCloseTo(cost, 6);
      for (const [id, value] of Object.entries({ 'r-questions': 186, 'r-replies': 40, 'r-consultations': 40, requests: 44, retries: 4, 'r-successful': 38, 'r-failed': 5, 'r-timedout': 1, 'r-billable': 38, 'r-unresolved': 6 })) await expect(publisher.getByTestId(`ak-us-v-${id}`), id).toHaveText(String(value));
      await expect(publisher.getByTestId('ak-us-recon')).toHaveAttribute('data-balanced', 'yes');
      await expect(publisher.getByTestId('ak-us-recon-why')).toContainText(en['ak.us.x.requests_differ_because_of_retries']);
      // AI-3B.4: reported + estimated + held = counted, and a resolution is read beside how many said anything.
      expect(r.financial.expenditure.reported.usd).toBeCloseTo(38 * 0.000255, 6); expect(r.financial.expenditure.estimated.usd).toBeCloseTo(6 * 0.00075, 6); expect(r.financial.expenditure.reserved.usd).toBe(0); expect(r.financial.expenditure.counted.usd).toBeCloseTo(cost, 6);
      for (const [id, usd] of Object.entries({ reported: '0.009690', estimated: '0.004500', reserved: '0.00', counted: '0.0142' })) await expect(publisher.getByTestId(`ak-us-v-period-${id}`), id).toContainText(`USD ${usd}`);
      const res = r.intelligence.resolution; expect(res.solved + res.notSolved).toBe(res.conversationsAnswering); expect(res.conversationsAnswering + res.unknown).toBe(62); expect(res.unknown).toBeGreaterThan(0);
      await expect(publisher.getByTestId('ak-us-v-solved')).toHaveText(`${res.solved} / ${res.conversationsAnswering}`);
      await expect(publisher.getByTestId('ak-us-v-unknown-resolution')).toHaveText(`${res.unknown} / 62`);
      await expect(publisher.getByTestId('ak-us-tiles')).toContainText(en['ak.us.users']); await expect(publisher.getByTestId('ak-us-tiles')).toContainText(`${res.solved} / ${res.conversationsAnswering}${en['ak.us.resolutions.of']} · ${res.unknown} ${en['ak.us.resolutions.unknown']}`);
      expect(r.byClass.find((c: { trafficClass: string }) => c.trafficClass === 'provider_evaluation')).toMatchObject({ providerRequests: 0, costUsd: null });
      await publisher.getByTestId('ak-us-founder').screenshot({ path: process.env.AK_SHOTS ? `${process.env.AK_SHOTS}/95a-usage-summary.png` : undefined });
      await publisher.getByTestId('ak-us-recon').screenshot({ path: process.env.AK_SHOTS ? `${process.env.AK_SHOTS}/95b-usage-reconciled.png` : undefined });
      // Looking again changes nothing.
      await publisher.reload(); await publisher.getByTestId('ak-us-class').selectOption('synthetic_fixture');
      await expect(publisher.getByTestId('ak-us-v-requests')).toHaveText('44');
      await shot(publisher, '95-usage-made-up-figures');
      await publisher.getByTestId('ak-us-daily').locator('summary').click();
      const shown = await publisher.getByTestId('ak-us-daily-table').locator('tbody tr td:nth-of-type(1)').allTextContents();
      expect(shown.reduce((a, b) => a + Number(b), 0)).toBe(r.adoption.questions);     // the table and the total agree
      // Chosen dates, one day of them.
      await publisher.getByTestId('ak-us-period').getByRole('button', { name: en['ak.us.p.custom'], exact: true }).click();
      await expect(publisher.getByTestId('ak-us-pick')).toBeVisible();
      await publisher.getByTestId('ak-us-from').fill(iso(3)); await publisher.getByTestId('ak-us-to').fill(iso(1));
      await expect(publisher.getByTestId('ak-us-range')).toContainText(`${iso(3)} – ${iso(1)}`);
      await publisher.setViewportSize({ width: 390, height: 844 });
      await noSidewaysScroll(publisher);
      await shot(publisher, '96-usage-phone');
      await publisher.context().close(); await viewer.context().close();
    } finally { await removeImportedDrafts(); await clean(); await sql('delete from "AssistantPlaygroundFeedback" where "actorId" like $1', ['e2e_ak_%']); }
  });

  test('AI-3B.2: the emergency stop: anyone with a knowledge permission stops, only a publisher lifts, and lifting opens nothing', async ({ browser }) => {
    const panel = async (c: Claims) => { const page = await (await browser.newContext()).newPage(); await signIn(page, c); await page.goto(`${HOME}?view=playground`); await page.getByTestId('ak-pg-mode').getByRole('button', { name: en['ak.pg.mode.model'], exact: true }).click(); await expect(page.getByTestId('ak-es')).toBeVisible(); return page; };
    try {
      const viewer = await panel(U.viewer);
      await expect(viewer.getByTestId('ak-es')).toHaveAttribute('data-stopped', 'no');
      await viewer.getByTestId('ak-es-act').click();
      await expect(viewer.getByTestId('ak-es')).toContainText(en['ak.es.need']);
      await viewer.getByTestId('ak-es-why').fill('Synthetic drill'); await viewer.getByTestId('ak-es-act').click();
      await expect(viewer.getByTestId('ak-es')).toHaveAttribute('data-stopped', 'yes');
      await expect(viewer.getByTestId('ak-mc-config')).toContainText(`${en['ak.mc.cfg.kill']}${en['ak.td.yes']}`);   // both places agree
      await expect(viewer.getByTestId('ak-es-reason')).toContainText('Synthetic drill');
      await expect(viewer.getByTestId('ak-es-act')).toHaveCount(0);
      await expect(viewer.getByTestId('ak-es-who')).toBeVisible();
      expect((await api('POST', `${BASE}/model/emergency-stop`, U.viewer, { stopped: false, reason: 'not allowed' })).status).toBe(403);
      await shot(viewer, '97-emergency-stop');
      const publisher = await panel(U.publisher);
      await publisher.getByTestId('ak-es-why').fill('Drill over'); await publisher.getByTestId('ak-es-act').click();
      await expect(publisher.getByTestId('ak-es')).toHaveAttribute('data-stopped', 'no');
      await expect(publisher.getByTestId('ak-mc')).toHaveAttribute('data-open', 'no');
      await viewer.context().close(); await publisher.context().close();
    } finally { await sql('update "AssistantModelControl" set stopped = false, reason = null, "changedBy" = null', []); }
  });

  test('AI-3B.2: a UAT tester opens a one-time link on a phone, tests, records and reports, and reaches nothing else', async ({ browser }) => {
    test.setTimeout(240_000);
    const id = `uat_kb_tester_${run}`;
    const me: Claims = { sub: id, userType: 'admin', portalUser: true, aclPermissions: ['knowledge_test'] };
    const code = createHash('sha256').update(`${run}${Date.now()}`).digest('base64url');
    const assigned = ['IU-01', 'IU-02', 'IU-03'];
    for (const c of [U.author, U.viewer]) await uat.sql(`insert into "User" (id, "userType", "displayName", "accountStatus", "updatedAt", "portalUser", "aclPermissions") values ($1,'admin',$2,'active',now(),true,$3) on conflict (id) do update set "aclPermissions" = excluded."aclPermissions"`, [c.sub, `Synthetic ${c.sub}`, c.aclPermissions]);
    await uat.sql('delete from "AssistantUsageEvent" where "trafficClass" = $1', ['uat_tester']);
    const drafts = await importRealDrafts(uat.call, []);
    try {
      expect(drafts.length).toBeGreaterThan(30);
      await uat.sql(`insert into "User" (id, "userType", "displayName", email, "accountStatus", "approvalStatus", "updatedAt", "portalUser", "aclPermissions") values ($1,'admin','UAT Flexi Knowledge Tester (E2E)',$2,'active','approved',now(),true,'{knowledge_test}')`, [id, `uat-kb-tester-${run}@example.test`]);
      for (const itemId of assigned) await uat.sql(`insert into "AssistantReviewNote" (id, "itemId", kind, assignee, "assigneeActorId", priority, "actorId", at) values ($1,$2,'assignment','UAT tester',$3,'normal','e2e_setup',now())`, [`${id}_${itemId}`, itemId, id]);
      await uat.sql(`insert into "VerificationCode" (id, purpose, "requestedBy", "identifierType", "identifierValue", channel, "codeHash", outcome, attempts, "expiresAt", "createdAt") values ($1,$2,$3,'email',$4,'email',$5,'sent',0,now() + interval '15 minutes',now())`,
        [`${id}_code`, UAT_LINK_PURPOSE, id, `uat-kb-tester-${run}@example.test`, createHash('sha256').update(code).digest('hex')]);

      const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
      // This portal talks to the ordinary test backend. For the tester its calls go to a second copy that runs as UAT.
      await context.route(`${API}/**`, route => route.continue({ url: route.request().url().replace(API, uat.api) }));
      const page = await context.newPage();
      await page.goto(`/uat-sign-in/#c=${code}`);
      await expect(page).toHaveURL(/\/assistant-tester\/?$/);
      await expect(page.getByTestId('ak-ts')).toHaveAttribute('data-account', id);
      expect(page.url()).not.toContain(code);
      await expect(page.getByTestId('ak-ts-note')).toHaveText(en['ak.ts.note']);
      // On the screen the account is a tester, never an admin; the strip says what this is.
      await expect(page.getByTestId('ak-cp-banner')).toHaveText(en['ak.ts.banner']);
      expect(await page.locator('body').innerText()).not.toMatch(/Admin · staff|STAFF SIMULATION/);
      for (const el of await page.getByTestId('shell-role').all()) await expect(el).toHaveText('UAT tester');
      await noSidewaysScroll(page);
      expect((await page.getByTestId('ak-cp-staff').boundingBox())!.height).toBeLessThan(130);   // the strip is not squeezed beside its buttons
      await shot(page, '98-tester-phone-home');

      // The whole menu is one entry, and every administrative address sends the tester back.
      for (const to of ['/admin', '/admin/users', HOME, '/admin/gym-directory', '/dashboard']) { await page.goto(to); await expect(page, to).toHaveURL(/\/assistant-tester\/?$/); }
      expect(await page.locator('nav a').evaluateAll(els => [...new Set(els.map(e => new URL((e as HTMLAnchorElement).href).pathname.replace(/\/$/, '')))].filter(p => p.startsWith('/admin')))).toEqual([]);

      // Try Flexi as a member; no comparison, no diagnostics.
      await expect(page.getByTestId('ak-cp-label')).toHaveText(en['ak.cp.label.draft']);
      await expect(page.getByTestId('ak-cp-diag-toggle')).toHaveCount(0);
      await page.getByTestId('ak-cp-settings-toggle').click();
      await expect(page.getByTestId('ak-cp-mode').getByRole('button')).toHaveCount(3);
      await page.getByTestId('ak-cp-persona').selectOption('member');
      await page.getByTestId('ak-cp-settings-toggle').click();
      const reply = await say(page, 'How do I find a gym near me?');
      await expect(reply).toHaveAttribute('data-kind', 'answer');
      await reply.getByTestId('ak-cp-unhelpful').click();
      await expect(reply.getByTestId('ak-cp-rated')).toBeVisible();
      // Helpful or not is one thing; whether the question was solved is asked apart, once.
      await expect(reply.getByTestId('ak-cp-solved')).toHaveAttribute('data-done', 'no');
      await shot(page, '99-tester-phone-chat');
      await reply.getByTestId('ak-cp-solved-no').click();
      await expect(reply.getByTestId('ak-cp-solved')).toHaveAttribute('data-done', 'yes');

      // A problem reported from a reply carries what was asked and answered. The tester writes the rest.
      await reply.getByTestId('ak-cp-report').click();
      await expect(page.getByTestId('ak-ts-d-steps')).toHaveValue('How do I find a gym near me?');
      expect((await page.getByTestId('ak-ts-d-actual').inputValue()).length).toBeGreaterThan(10);
      await page.getByTestId('ak-ts-d-send').click();
      await expect(page.getByTestId('ak-ts-d-error')).toHaveText(en['ak.ts.d.needSummary']);
      await page.getByTestId('ak-ts-d-summary').fill('Synthetic: the answer is too long on a phone'); await page.getByTestId('ak-ts-d-severity').selectOption('minor');
      await shot(page, '100-tester-phone-report');
      await page.getByTestId('ak-ts-d-send').click();
      const reference = (await page.getByTestId('ak-ts-d-done').getAttribute('data-reference'))!;
      expect(reference).toMatch(/^FLX-UAT-\d{4,}$/);

      // Scenarios: only the three assigned, none tested. A failure needs its problem reference.
      await page.getByRole('tab', { name: en['ak.ts.tab.scenarios'] }).click();
      await expect(page.getByTestId('ak-ts-item')).toHaveCount(3);
      await expect(page.getByTestId('ak-ts-count')).toHaveAttribute('data-not-tested', '3');
      await shot(page, '101-tester-phone-scenarios');
      await page.locator('[data-testid="ak-ts-item"][data-id="IU-01"]').click();
      await expect(page.getByTestId('ak-ts-r-result')).toHaveValue('');                    // never filled in for the tester
      await page.getByTestId('ak-ts-r-result').selectOption('fail'); await page.getByTestId('ak-ts-r-what').fill('Synthetic automated check, not a human result');
      await page.getByTestId('ak-ts-r-save').click();
      await expect(page.getByTestId('ak-ts-r-error')).toHaveText(en['ak.ts.r.needDefect']);
      await page.getByTestId('ak-ts-r-defect').selectOption(reference);
      await page.getByTestId('ak-ts-r-save').click();
      await expect(page.getByTestId('ak-ts-r-saved')).toBeVisible();
      await expect(page.getByTestId('ak-ts-r-past').locator('li')).toHaveCount(1);
      await noSidewaysScroll(page);
      await shot(page, '102-tester-phone-result');
      await page.getByRole('tab', { name: en['ak.ts.tab.mine'] }).click();
      await expect(page.getByTestId('ak-ts-m-defect')).toHaveAttribute('data-reference', reference);
      await expect(page.getByTestId('ak-ts-m-result')).toHaveCount(1);

      // The server refuses everything else, whatever the browser sends.
      for (const [method, p, body] of [['GET', `${BASE}/me`], ['GET', `${BASE}/articles`], ['GET', `${BASE}/usage/report?period=day`], ['GET', `${BASE}/model/status`], ['POST', `${BASE}/model/compare`, { questionId: 'x' }], ['POST', `${BASE}/model/emergency-stop`, { stopped: false, reason: 'no no' }],
        ['GET', `${BASE}/review/queue`], ['GET', `${BASE}/review/uat-defects`], ['POST', `${BASE}/review/items/IU-01/decisions`, { decision: 'pass', reason: 'no no' }], ['GET', '/admin/portal-users'], ['GET', '/admin/users']] as Array<[string, string, object?]>) {
        expect((await uat.call(method, p, me, body)).status, `${method} ${p}`).toBeGreaterThanOrEqual(403);
      }
      expect((await uat.call('GET', `${BASE}/tester/scenarios/IX-03`, me)).status).toBe(403);       // a real scenario, not assigned to this tester
      // Outside UAT the tester's routes do not exist, even for the tester.
      expect((await api('GET', `${BASE}/tester/me`, me)).status).toBe(404);

      // The tester's questions are counted as a tester's, not as staff or customers.
      const seen = (await uat.call('GET', `${BASE}/usage/report?period=day&trafficClass=uat_tester`, U.viewer)).body;
      expect(seen.adoption.questions).toBe(1);
      expect(seen.intelligence.resolution).toMatchObject({ measured: true, conversationsAnswering: 1, solved: 0, notSolved: 1, solvedShare: 0 }); expect(seen.intelligence.resolution.unknown).toBe(seen.intelligence.resolution.conversations - 1);
      expect([seen.intelligence.feedback.unhelpful, seen.intelligence.feedback.repliesRated, seen.founder.confirmedResolutions, seen.adoption.byQuestionLanguage.en, seen.adoption.sessionsOpened > 0]).toEqual([1, 1, 0, 1, true]);
      expect(seen.byClass.find((c: { trafficClass: string }) => c.trafficClass === 'customer').questions).toBe(0);

      // Kiswahili for the interface is the marked placeholder; the chat follows its own language.
      await page.getByRole('tab', { name: en['ak.ts.tab.try'] }).click();
      await page.getByTestId('ak-cp-lang-sw').click();
      await expect(page.getByTestId('ak-cp-language-changed')).toBeVisible();
      await expect(page.getByTestId('ak-ts-note')).toHaveText(en['ak.ts.note']);
      await shot(page, '103-tester-phone-kiswahili');
      await context.close();

      // Staff read the report where UAT results are kept.
      const staffContext = await browser.newContext(); await staffContext.route(`${API}/**`, route => route.continue({ url: route.request().url().replace(API, uat.api) }));
      const viewer = await staffContext.newPage(); await signIn(viewer, U.viewer, 'en', uat.token(U.viewer));
      await viewer.goto(`${HOME}?view=decisions&group=uat`);
      await expect(viewer.locator(`[data-testid="ak-ud-row"][data-reference="${reference}"]`)).toContainText('too long on a phone');
      // The link is spent.
      expect((await fetch(`${uat.api}/auth/uat/redeem`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code }) })).status).toBe(401);
      // Someone who is not a tester gets nothing from the page.
      await viewer.goto('/assistant-tester/');
      await expect(viewer.getByTestId('ak-ts-denied')).toBeVisible();
      await viewer.context().close();
    } finally {
      await uat.sql('delete from "AssistantUatDefect" where "reportedBy" = $1', [id]); await uat.sql('delete from "AssistantReviewDecision" where "actorId" = $1', [id]); await uat.sql('delete from "AssistantReviewNote" where "assigneeActorId" = $1', [id]);
      await uat.sql('delete from "AssistantPlaygroundFeedback" where "actorId" = $1', [id]); await uat.sql('delete from "AssistantUsageEvent" where "trafficClass" = $1', ['uat_tester']); await uat.sql('delete from "VerificationCode" where "requestedBy" = $1', [id]); await uat.sql('delete from "User" where id = $1', [id]);
    }
  });

  test('AI-3B.3: the conversation by keyboard, on a phone and in full screen: typing, scrolling, focus, language and leaving', async ({ browser }) => {
    test.setTimeout(180_000);
    const drafts = await importRealDrafts();
    try {
      expect(drafts.length).toBeGreaterThan(30);
      const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })).newPage(); await signIn(page, U.author);
      await preview(page);
      await page.getByTestId('ak-cp-settings-toggle').click();
      await page.getByTestId('ak-cp-mode').getByRole('button', { name: en['ak.cp.mode.draft'], exact: true }).click();
      await page.getByTestId('ak-cp-settings-toggle').click();
      await page.getByTestId('ak-cp-full-toggle').click();
      await expect(page.getByTestId('ak-cp')).toHaveAttribute('data-full', 'yes');
      await expect(page.getByTestId('ak-cp-input')).toBeFocused();
      // Enter sends; the box is emptied and keeps the focus, and the newest reply is on the screen.
      for (const q of ['What is a pass?', 'How do I find a gym?', 'My payment failed, did you take my money?']) {
        const before = await page.locator('[data-testid="ak-cp-msg"][data-who="flexi"]').count();
        await page.keyboard.type(q); await page.keyboard.press('Enter');
        await expect(page.locator('[data-testid="ak-cp-msg"][data-who="flexi"]')).toHaveCount(before + 1);
        await expect(page.getByTestId('ak-cp-input')).toHaveValue(''); await expect(page.getByTestId('ak-cp-input')).toBeFocused();
      }
      const latest = page.locator('[data-testid="ak-cp-msg"][data-who="flexi"]').last();
      await expect(latest.getByTestId('ak-cp-text')).toBeInViewport();
      const said = await latest.getByTestId('ak-cp-text').innerText();
      expect(said).not.toMatch(/refund/i); expect(said).toMatch(/don't pay again/);
      await shot(page, '104-phone-full-payment');
      // The page behind does not move; the box and Send stay on the screen at every height a phone keyboard leaves.
      expect(await page.evaluate(() => document.body.style.overflow)).toBe('hidden');
      await page.setViewportSize({ width: 390, height: 460 });
      for (const id of ['ak-cp-input', 'ak-cp-send', 'ak-cp-reset', 'ak-cp-lang-sw']) await expect(page.getByTestId(id), id).toBeInViewport({ ratio: 1 });
      expect((await page.getByTestId('ak-cp-log').boundingBox())!.height).toBeGreaterThan(90);
      await shot(page, '105-phone-full-keyboard-height');
      await page.setViewportSize({ width: 390, height: 844 });
      // The language is changed by keyboard in the middle of the conversation.
      await page.getByTestId('ak-cp-lang-sw').focus(); await page.keyboard.press('Enter');
      await expect(page.getByTestId('ak-cp-language-changed')).toHaveAttribute('data-to', 'sw');
      await expect(page.locator('[data-testid="ak-cp-msg"][data-who="flexi"]')).toHaveCount(3);
      await page.getByTestId('ak-cp-input').focus(); await page.keyboard.type('Malipo yangu yamefanikiwa?'); await page.keyboard.press('Enter');
      await expect(page.locator('[data-testid="ak-cp-msg"][data-who="flexi"]')).toHaveCount(4);
      // Tab goes round inside the conversation; Escape leaves it with everything still there and the focus where it was.
      for (let i = 0; i < 40; i += 1) { await page.keyboard.press('Tab'); expect(await page.evaluate(() => !!document.activeElement?.closest('[data-testid="ak-cp"]'))).toBe(true); }
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('ak-cp')).toHaveAttribute('data-full', 'no'); await expect(page.getByTestId('ak-cp-full-toggle')).toBeFocused();
      await expect(page.locator('[data-testid="ak-cp-msg"][data-who="flexi"]')).toHaveCount(4);
      await noSidewaysScroll(page);
      // Proposed Kiswahili is shown to staff as a proposal, under its label.
      await page.getByTestId('ak-cp-settings-toggle').click();
      await page.getByTestId('ak-cp-mode').getByRole('button', { name: en['ak.cp.mode.proposed_language'], exact: true }).click();
      await page.getByTestId('ak-cp-settings-toggle').click();
      const sw = await say(page, 'Malipo yangu yamefanikiwa?');
      await expect(sw.getByTestId('ak-cp-text')).toContainText('tafadhali usilipe tena'); await expect(sw.getByTestId('ak-cp-proposed')).toBeVisible();
      await shot(page, '106-phone-payment-kiswahili-draft');
      await page.context().close();
    } finally { await removeImportedDrafts(); await sql('delete from "AssistantUsageEvent" where "trafficClass" = $1', ['staff_simulation']); }
  });
});
