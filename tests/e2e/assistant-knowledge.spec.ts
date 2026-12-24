// Flexi · AI Assistant Management (AI-2C): the staff knowledge portal against a REAL local backend on an isolated test database
// (playwright.assistant-knowledge.config.ts). Every person and every article here is made up: accounts are "e2e_ak_*" and
// article keys start "demo-", which the product itself labels "Synthetic". No AI model is connected and none is called; the
// customer assistant's switches stay off for the whole run.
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
async function signIn(page: Page, c: Claims, locale = 'en') {
  await page.addInitScript(([token, user, l]) => { localStorage.setItem('token', token); localStorage.setItem('user', user); localStorage.setItem('locale', l); },
    [flagOn ? tokenOf(c) : 'x', JSON.stringify({ id: c.sub, displayName: `Synthetic ${c.sub}`, email: `${c.sub}@e2e.test`, ...c }), locale] as const);
}
async function api(method: string, p: string, c: Claims, body?: object) {
  const r = await fetch(`${API}${p}`, { method, headers: { 'content-type': 'application/json', authorization: `Bearer ${tokenOf(c)}` }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => ({})) as Record<string, any> };
}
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
    await expect(publish.page.getByTestId('ak-pg-display')).toHaveAttribute('data-eligible', 'true');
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
    await expect(page.getByTestId('ak-pg-display')).toHaveAttribute('data-eligible', 'false');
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
    await expect(page.getByTestId('ak-ov-ready')).toHaveAttribute('data-value', '36');
    await expect(page.getByTestId('ak-ov-blocked')).toHaveAttribute('data-value', '64');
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
    for (const [id, value] of [['planned', '100'], ['ready', '36'], ['blocked', '64']]) await expect(page.getByTestId(`ak-rd-${id}`)).toHaveAttribute('data-value', value);
    await expect(page.getByTestId('ak-rd-row')).toHaveCount(100);
    await page.getByTestId('ak-rd-filter-readiness').selectOption('ready_to_draft');
    await expect(page.getByTestId('ak-rd-row')).toHaveCount(36);
    await expect(page).toHaveURL(/readiness=ready_to_draft/);
    await shot(page, '32-readiness');
    // None of the 100 planned questions was written by this work.
    await expect(page.getByTestId('ak-rd-written')).toHaveAttribute('data-value', '0');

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
    await expect(page.getByRole('tab', { name: en['ak.tab.library'] })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('ak-library')).toBeVisible();
    await expect(page.getByLabel(en['ak.lib.search'])).toBeVisible();
  });
});
