// R8-B: the admin report queue shows and resolves reported reviews (gym, trainer, product) and reported enquiry
// threads (member ↔ trainer, buyer ↔ vendor). The server sends these types only with UGC_REPORTS_EXTENDED on
// (fitflex-functions UGC_REPORTS.md); the portal has no flag of its own. Mock-driven.
import { expect, test, Page } from '@playwright/test';
import { socialReportMessages } from '../../src/lib/i18n-social-reports';

const API = process.env.FITFLEX_API_URL || 'http://localhost:3000';
const ADMIN = { id: 'admin-1', userType: 'admin', email: 'admin@example.com' };

type Json = Record<string, unknown>;
type Report = {
  id: string; targetType: string; targetId: string; reason: string | null; status: string; createdAt: string; reporter: string | null; target: Json | null;
  reporterRole?: string | null; reporterIsSubjectOwner?: boolean | null; reporterParty?: string | null;
};
type Call = { path: string; body: Json | null };
/** `pageSize`: the fake server's page (the real one: at most 200). `gets`: the query string of every list request. `moderate`: what the product-review route answers. */
type Options = { pageSize?: number; gets?: string[]; moderate?: { status: number; json: Json } };

/** An admin signed in, and a tiny fake social-reports API whose state the test can read. */
async function setup(page: Page, reports: Report[], calls: Call[], locale: 'en' | 'sw' = 'en', options: Options = {}) {
  await page.addInitScript(([u, l]) => {
    localStorage.setItem('token', 'admin-e2e-token');
    localStorage.setItem('user', JSON.stringify(u));
    localStorage.setItem('locale', l as string);
  }, [ADMIN, locale] as const);
  await page.route(`${API}/**`, async route => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    const method = route.request().method();
    if (method === 'GET' && path === '/admin/social/reports') {
      const status = url.searchParams.get('status') ?? 'open';
      options.gets?.push(url.search);
      // As the server: a page of `limit` rows after `cursor` (here simply the last id of the page before), and nextCursor.
      const all = reports.filter(r => r.status === status);
      const cursor = url.searchParams.get('cursor');
      const from = cursor ? all.findIndex(r => r.id === cursor) + 1 : 0;
      const size = Math.min(Number(url.searchParams.get('limit')) || 200, options.pageSize ?? 200);
      const rows = all.slice(from, from + size);
      return route.fulfill({ json: { reports: rows, nextCursor: from + size < all.length ? rows[rows.length - 1].id : null } });
    }
    const pr = path.match(/^\/admin\/product-reviews\/([^/]+)\/moderate$/);
    if (method === 'POST' && pr) {
      const body = route.request().postDataJSON() as Json;
      calls.push({ path, body });
      if (options.moderate) return route.fulfill(options.moderate);
      const status = body.action === 'restore' ? 'published' : 'hidden';
      for (const r of reports) if (r.targetType === 'product_review' && r.targetId === pr[1] && r.target) r.target.status = status;
      return route.fulfill({ json: { ok: true, reviewId: pr[1], status } });
    }
    const m = path.match(/^\/admin\/social\/reports\/([^/]+)\/resolve$/);
    if (method === 'POST' && m) {
      const body = route.request().postDataJSON() as Json;
      calls.push({ path, body });
      const r = reports.find(x => x.id === m[1])!;
      r.status = body.action === 'dismiss' ? 'dismissed' : 'actioned';
      return route.fulfill({ json: { resolved: true } });
    }
    return route.fulfill({ json: {} });
  });
}

const base = (id: string, targetType: string, target: Json | null, over: Partial<Report> = {}): Report => ({
  id, targetType, targetId: `tgt_${id}`, reason: 'abusive', status: 'open', createdAt: '2026-12-20T08:00:00.000Z', reporter: 'Neema K.', target, ...over,
});

const gymReview = () => base('rpt_gym', 'gym_review', { text: 'Dirty showers and a rude word here.', rating: 1, author: 'Aisha M.', subjectId: 'gym_1', subjectName: 'Sample Gym Mikocheni', status: 'published' });
const trainerReview = () => base('rpt_trn', 'trainer_review', { text: 'Never showed up.', rating: 2, author: 'Juma P.', subjectId: 'trn_1', subjectName: 'Coach Sample', status: 'flagged' });
const productReview = () => base('rpt_prd', 'product_review', { text: null, rating: 5, author: 'Deleted member', subjectId: 'prd_1', subjectName: 'Sample Protein 1kg', status: 'hidden' });
const trainerEnquiry = () => base('rpt_te', 'trainer_enquiry', {
  status: 'replied',
  parties: [{ role: 'member', name: 'Aisha M.' }, { role: 'trainer', name: 'Coach Sample' }],
  messages: [
    { from: 'member', text: 'Do you train beginners?', at: '2026-12-19T06:00:00.000Z' },
    { from: 'trainer', text: 'An unkind reply.', at: '2026-12-19T06:30:00.000Z' },
  ],
});
const shopEnquiry = (messages?: Json[]) => base('rpt_se', 'shop_enquiry', {
  status: 'open', subject: 'Delivery to Mbezi',
  parties: [{ role: 'customer', name: 'Juma P.' }, { role: 'vendor', name: 'Sample Store' }],
  messages: messages ?? [
    { from: 'customer', text: 'Can you deliver tomorrow?', at: '2026-12-19T09:15:00.000Z' },
    { from: 'vendor', text: 'A rude answer.', at: '2026-12-19T09:45:00.000Z' },
  ],
});

const row = (page: Page, id: string) => page.getByTestId(`report-${id}`);

test('reported reviews show the subject, rating, text, author and status; none offers Clear username', async ({ page }) => {
  await setup(page, [gymReview(), trainerReview(), productReview()], []);
  await page.goto('/admin/social');

  const gym = row(page, 'rpt_gym');
  await expect(gym).toContainText('Gym review');
  await expect(gym).toContainText('Review of the gym: Sample Gym Mikocheni');
  await expect(gym).toContainText('Rating: 1 out of 5');
  await expect(gym).toContainText('Written by Aisha M.');
  await expect(gym).toContainText('Dirty showers and a rude word here.');
  await expect(gym).toContainText('Published');
  await expect(gym).toContainText('Reported by Neema K.');
  await expect(gym.getByRole('button', { name: 'Hide review' })).toBeVisible();
  await expect(gym.getByRole('button', { name: 'Dismiss' })).toBeVisible();

  const trainer = row(page, 'rpt_trn');
  await expect(trainer).toContainText('Trainer review');
  await expect(trainer).toContainText('Review of the trainer: Coach Sample');
  await expect(trainer).toContainText('Rating: 2 out of 5');
  await expect(trainer).toContainText('Flagged');

  const product = row(page, 'rpt_prd');
  await expect(product).toContainText('Product review');
  await expect(product).toContainText('Review of the product: Sample Protein 1kg');
  await expect(product).toContainText('Rating: 5 out of 5');
  await expect(product).toContainText('The reviewer gave a rating with no text.');
  await expect(product).toContainText('Hidden');

  // Nothing here is a person: the old default ("Member …") and the user-only action stay away.
  await expect(page.getByTestId('report-list')).not.toContainText('Member');
  await expect(page.getByTestId('clear-username')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Clear username' })).toHaveCount(0);
  // A review is public: the private-conversation notice is for threads only.
  await expect(page.getByText('This is a private conversation.')).toHaveCount(0);
});

test('Hide review asks in the portal dialog and sends { action: "remove" }', async ({ page }) => {
  const calls: Call[] = [];
  await setup(page, [gymReview()], calls);
  let nativeDialogs = 0;
  page.on('dialog', d => { nativeDialogs += 1; void d.dismiss(); });
  await page.goto('/admin/social');

  await row(page, 'rpt_gym').getByRole('button', { name: 'Hide review' }).click();
  const confirm = page.getByRole('alertdialog');
  await expect(confirm).toContainText('Hide this review?');
  await expect(confirm).toContainText('the rating and review count are worked out again without it. This is logged.');
  await confirm.getByRole('button', { name: 'Cancel' }).click();
  await expect(confirm).toHaveCount(0);
  expect(calls).toHaveLength(0);

  await row(page, 'rpt_gym').getByRole('button', { name: 'Hide review' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Hide review' }).click();
  await expect.poll(() => calls).toEqual([{ path: '/admin/social/reports/rpt_gym/resolve', body: { action: 'remove' } }]);
  expect(nativeDialogs).toBe(0);
  await expect(page.getByText('Nothing here.')).toBeVisible();
});

test('a reported trainer conversation shows both people, each message with sender and time, and the privacy notice', async ({ page }) => {
  await setup(page, [trainerEnquiry()], []);
  await page.goto('/admin/social');

  const thread = row(page, 'rpt_te');
  await expect(thread).toContainText('Trainer conversation');
  await expect(page.getByTestId('report-private-notice-rpt_te')).toHaveText('This is a private conversation. You can read it only because one of the two people in it reported it.');
  await expect(page.getByTestId('report-parties-rpt_te')).toHaveText('Member: Aisha M. · Trainer: Coach Sample');
  await expect(thread).toContainText('Replied');

  const messages = page.getByTestId('report-messages-rpt_te').locator('li');
  await expect(messages).toHaveCount(2);
  // Times as shown in Tanzania (UTC+3).
  await expect(messages.nth(0)).toContainText('Member · Aisha M.');
  await expect(messages.nth(0)).toContainText('19 Dec 2026, 09:00');
  await expect(messages.nth(0)).toContainText('Do you train beginners?');
  await expect(messages.nth(1)).toContainText('Trainer · Coach Sample');
  await expect(messages.nth(1)).toContainText('19 Dec 2026, 09:30');
  await expect(messages.nth(1)).toContainText('An unkind reply.');

  await expect(thread.getByRole('button', { name: 'Close conversation' })).toBeVisible();
  await expect(page.getByTestId('clear-username')).toHaveCount(0);
  await expect(page.getByTestId('report-list')).not.toContainText('Member Aisha');
});

test('a reported shop conversation: subject, a scrollable list of the last 50 messages, Close conversation sends remove', async ({ page }) => {
  const calls: Call[] = [];
  const many = Array.from({ length: 50 }, (_, i) => ({ from: i % 2 ? 'vendor' : 'customer', text: `Message number ${i + 1}`, at: new Date(Date.UTC(2026, 11, 19, 6, i)).toISOString() }));
  await setup(page, [shopEnquiry(many)], calls);
  await page.goto('/admin/social');

  const thread = row(page, 'rpt_se');
  await expect(thread).toContainText('Shop conversation');
  await expect(thread).toContainText('Delivery to Mbezi');
  await expect(page.getByTestId('report-parties-rpt_se')).toHaveText('Customer: Juma P. · Vendor: Sample Store');
  await expect(page.getByTestId('report-private-notice-rpt_se')).toBeVisible();
  await expect(thread).toContainText('Only the last 50 messages are shown.');

  const list = page.getByTestId('report-messages-rpt_se');
  await expect(list.locator('li')).toHaveCount(50);
  await expect(list.locator('li').nth(1)).toContainText('Vendor · Sample Store');
  // The list scrolls inside the row instead of stretching the page.
  expect(await list.evaluate(el => el.scrollHeight > el.clientHeight)).toBe(true);
  await list.locator('li').last().scrollIntoViewIfNeeded();
  await expect(list.getByText('Message number 50')).toBeVisible();

  await thread.getByRole('button', { name: 'Close conversation' }).click();
  const confirm = page.getByRole('alertdialog');
  await expect(confirm).toContainText('Close this conversation?');
  await expect(confirm).toContainText('Its messages are not deleted, and it opens again if one of the two people writes again. This is logged.');
  await confirm.getByRole('button', { name: 'Close conversation' }).click();
  await expect.poll(() => calls).toEqual([{ path: '/admin/social/reports/rpt_se/resolve', body: { action: 'remove' } }]);
});

test('Dismiss on a new type needs no confirmation and sends { action: "dismiss" }', async ({ page }) => {
  const calls: Call[] = [];
  await setup(page, [trainerEnquiry(), productReview()], calls);
  await page.goto('/admin/social');

  await row(page, 'rpt_te').getByRole('button', { name: 'Dismiss' }).click();
  await expect.poll(() => calls).toEqual([{ path: '/admin/social/reports/rpt_te/resolve', body: { action: 'dismiss' } }]);
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await expect(row(page, 'rpt_te')).toHaveCount(0);

  await row(page, 'rpt_prd').getByRole('button', { name: 'Dismiss' }).click();
  await expect.poll(() => calls.length).toBe(2);
  expect(calls[1]).toEqual({ path: '/admin/social/reports/rpt_prd/resolve', body: { action: 'dismiss' } });
  // Every request the page sent carried an action the server accepts for these types.
  expect(calls.every(c => c.body?.action === 'remove' || c.body?.action === 'dismiss')).toBe(true);
});

test('a target that is gone says so, for a review and for a conversation, and can still be resolved', async ({ page }) => {
  const calls: Call[] = [];
  await setup(page, [base('rpt_gone_review', 'trainer_review', null), base('rpt_gone_thread', 'shop_enquiry', null)], calls);
  await page.goto('/admin/social');

  for (const id of ['rpt_gone_review', 'rpt_gone_thread']) {
    await expect(row(page, id)).toContainText('What was reported no longer exists.');
    await expect(row(page, id)).not.toContainText('Member');
  }
  await expect(row(page, 'rpt_gone_review')).toContainText('Trainer review');
  await expect(row(page, 'rpt_gone_thread')).toContainText('Shop conversation');
  // No conversation is shown, so there is no private conversation to explain.
  await expect(page.getByTestId('report-private-notice-rpt_gone_thread')).toHaveCount(0);
  await expect(page.getByTestId('clear-username')).toHaveCount(0);

  await row(page, 'rpt_gone_review').getByRole('button', { name: 'Dismiss' }).click();
  await expect.poll(() => calls).toEqual([{ path: '/admin/social/reports/rpt_gone_review/resolve', body: { action: 'dismiss' } }]);
});

test('a report type this portal does not know is a neutral row with Dismiss only, never "Member …"', async ({ page }) => {
  const calls: Call[] = [];
  await setup(page, [base('rpt_new', 'event_photo', { displayName: 'Should Not Show', username: 'nor_this', caption: 'x' })], calls);
  await page.goto('/admin/social');

  const unknown = row(page, 'rpt_new');
  await expect(unknown).toContainText('Other');
  await expect(unknown).toContainText('This kind of report cannot be shown here yet.');
  await expect(unknown).not.toContainText('Member');
  await expect(unknown).not.toContainText('Should Not Show');
  await expect(unknown.getByRole('button')).toHaveCount(1);
  await expect(page.getByTestId('clear-username')).toHaveCount(0);

  await unknown.getByRole('button', { name: 'Dismiss' }).click();
  await expect.poll(() => calls).toEqual([{ path: '/admin/social/reports/rpt_new/resolve', body: { action: 'dismiss' } }]);
});

test('the original types are unchanged next to the new ones', async ({ page }) => {
  await setup(page, [
    base('rpt_user', 'user', { displayName: 'Amina Said', username: 'rude_name' }),
    base('rpt_comment', 'comment', { text: 'a comment', author: 'Someone', authorUsername: null, removed: false }),
    gymReview(),
  ], []);
  await page.goto('/admin/social');

  await expect(row(page, 'rpt_user')).toContainText('Member Amina Said (@rude_name)');
  await expect(row(page, 'rpt_user').getByTestId('clear-username')).toBeVisible();
  await expect(row(page, 'rpt_comment').getByRole('button', { name: 'Remove comment' })).toBeVisible();
  await expect(row(page, 'rpt_gym').getByTestId('clear-username')).toHaveCount(0);
  await expect(page.getByTestId('clear-username')).toHaveCount(1);
});

test('Swahili: the new types, the privacy notice and the actions are translated', async ({ page }) => {
  await setup(page, [gymReview(), trainerEnquiry()], [], 'sw');
  await page.goto('/admin/social');

  const gym = row(page, 'rpt_gym');
  await expect(gym).toContainText('Maoni ya gym');
  await expect(gym).toContainText('Maoni kuhusu gym: Sample Gym Mikocheni');
  await expect(gym).toContainText('Alama: 1 kati ya 5');
  await expect(gym).toContainText('Imeandikwa na Aisha M.');
  await expect(gym.getByRole('button', { name: 'Ficha maoni' })).toBeVisible();

  const thread = row(page, 'rpt_te');
  await expect(thread).toContainText('Mazungumzo na mkufunzi');
  await expect(page.getByTestId('report-private-notice-rpt_te')).toHaveText('Haya ni mazungumzo ya faragha. Unaweza kuyasoma kwa sababu tu mmoja wa watu wawili waliomo ameyaripoti.');
  await expect(page.getByTestId('report-parties-rpt_te')).toHaveText('Mwanachama: Aisha M. · Mkufunzi: Coach Sample');

  await thread.getByRole('button', { name: 'Funga mazungumzo' }).click();
  const confirm = page.getByRole('alertdialog');
  await expect(confirm).toContainText('Ufunge mazungumzo haya?');
  await expect(confirm.getByRole('button', { name: 'Ghairi' })).toBeVisible();
});

// ── After the backend's security review (UGC_REPORTS.md): closed threads, who reported, paging, restore ──

test('a conversation whose report is closed shows the two people and the status, and says why nothing else is shown', async ({ page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', e => pageErrors.push(String(e)));
  await setup(page, [
    // What the server sends once the report is resolved: no `messages` key and no `subject` key.
    base('rpt_closed', 'shop_enquiry', { status: 'resolved', parties: [{ role: 'customer', name: 'Juma P.' }, { role: 'vendor', name: 'Sample Store' }] }, { status: 'actioned', reporterRole: 'vendor', reporterIsSubjectOwner: null, reporterParty: 'vendor' }),
    // Even if words arrived for a closed report, they are not drawn.
    { ...trainerEnquiry(), id: 'rpt_leak', status: 'actioned' },
  ], []);
  await page.goto('/admin/social');
  await page.getByRole('tab', { name: 'Removed' }).click();

  const closed = row(page, 'rpt_closed');
  await expect(closed).toContainText('Shop conversation');
  await expect(page.getByTestId('report-parties-rpt_closed')).toHaveText('Customer: Juma P. · Vendor: Sample Store');
  await expect(closed).toContainText('Resolved');
  await expect(page.getByTestId('report-thread-closed-rpt_closed')).toHaveText('The conversation is no longer shown because this report is closed. Only the two people and the conversation status remain.');
  await expect(page.getByTestId('report-messages-rpt_closed')).toHaveCount(0);
  await expect(page.getByTestId('report-private-notice-rpt_closed')).toHaveCount(0);
  await expect(closed).not.toContainText('There are no messages in this conversation.');
  await expect(closed).not.toContainText('Subject');
  await expect(closed.getByRole('button')).toHaveCount(0);

  await expect(page.getByTestId('report-thread-closed-rpt_leak')).toBeVisible();
  await expect(page.getByTestId('report-messages-rpt_leak')).toHaveCount(0);
  await expect(row(page, 'rpt_leak')).not.toContainText('An unkind reply.');
  // Decided reports are newest first, and the label says so.
  await expect(page.getByTestId('reports-order-note')).toHaveText('Newest first');
  expect(pageErrors).toEqual([]);
});

test('who reported: the role, the side of a conversation, and a caution when the reviewed business reported its own review', async ({ page }) => {
  await setup(page, [
    { ...productReview(), target: { ...productReview().target, status: 'published' }, reporterRole: 'vendor_staff', reporterIsSubjectOwner: true, reporterParty: null },
    { ...gymReview(), reporterRole: 'member', reporterIsSubjectOwner: false, reporterParty: null },
    { ...trainerReview(), reporterRole: null, reporterIsSubjectOwner: true, reporterParty: null },
    { ...trainerEnquiry(), reporterRole: 'trainer', reporterIsSubjectOwner: null, reporterParty: 'trainer' },
    { ...shopEnquiry(), reporterRole: 'corporate_hr', reporterIsSubjectOwner: null, reporterParty: 'customer' },
    base('rpt_comment', 'comment', { text: 'a comment', author: 'Someone', authorUsername: null, removed: false }),
  ], []);
  await page.goto('/admin/social');

  const caution = page.getByTestId('report-owner-caution-rpt_prd');
  await expect(caution).toBeVisible();
  await expect(caution).toContainText('Reported by the business this review is about.');
  await expect(caution).toContainText('That alone is no reason to dismiss the report or to hide the review');
  await expect(page.getByTestId('report-reporter-rpt_prd')).toHaveText('Reporter’s role: Vendor staff');
  await expect(page.getByTestId('report-owner-caution-rpt_trn')).toContainText('Reported by the trainer this review is about.');
  await expect(page.getByTestId('report-reporter-rpt_trn')).toHaveText('Reporter’s role: the account no longer exists');

  await expect(page.getByTestId('report-reporter-rpt_gym')).toHaveText('Reporter’s role: Member');
  await expect(page.getByTestId('report-owner-caution-rpt_gym')).toHaveCount(0);

  await expect(page.getByTestId('report-reporter-rpt_te')).toHaveText('Reporter’s role: Trainer · Reported by the trainer in this conversation.');
  await expect(page.getByTestId('report-reporter-rpt_se')).toHaveText('Reporter’s role: Company HR · Reported by the customer in this conversation.');
  await expect(page.getByTestId('report-owner-caution-rpt_te')).toHaveCount(0);
  // The four original types carry none of this.
  await expect(page.getByTestId('report-reporter-rpt_comment')).toHaveCount(0);
});

test('Load more asks for the next page with the cursor and adds it under the rows already shown', async ({ page }) => {
  const gets: string[] = [];
  const calls: Call[] = [];
  const five = [1, 2, 3, 4, 5].map(i => ({ ...gymReview(), id: `rpt_${i}`, targetId: `rev_${i}`, createdAt: `2026-12-2${i}T08:00:00.000Z` }));
  await setup(page, five, calls, 'en', { pageSize: 2, gets });
  await page.goto('/admin/social');

  const items = page.getByTestId('report-list').locator('> li');
  await expect(items).toHaveCount(2);
  await expect(page.getByTestId('reports-order-note')).toHaveText('Longest waiting first');
  // The first page only (`next dev` runs a mount effect twice, so the same request may be seen twice).
  expect([...new Set(gets)]).toEqual(['?status=open&limit=50']);
  const first = gets.length;

  await page.getByTestId('reports-load-more').click();
  await expect(items).toHaveCount(4);
  expect(gets.slice(first)).toEqual(['?status=open&limit=50&cursor=rpt_2']);
  await expect(items.nth(0)).toHaveAttribute('data-testid', 'report-rpt_1');
  await expect(items.nth(3)).toHaveAttribute('data-testid', 'report-rpt_4');

  // Resolving a row keeps the pages already loaded.
  await row(page, 'rpt_1').getByRole('button', { name: 'Dismiss' }).click();
  await expect(items).toHaveCount(3);
  expect(gets).toHaveLength(first + 1);

  await page.getByTestId('reports-load-more').click();
  await expect(items).toHaveCount(4);
  expect(gets.slice(first + 1)).toEqual(['?status=open&limit=50&cursor=rpt_4']);
  await expect(items.nth(3)).toHaveAttribute('data-testid', 'report-rpt_5');
  // The last page: nothing more to load.
  await expect(page.getByTestId('reports-load-more')).toHaveCount(0);
});

test('a failed "Load more" says so and keeps the rows; the button can be used again', async ({ page }) => {
  const three = [1, 2, 3].map(i => ({ ...gymReview(), id: `rpt_${i}`, targetId: `rev_${i}` }));
  await setup(page, three, [], 'en', { pageSize: 2 });
  let fail = true;
  await page.route(`${API}/admin/social/reports?*cursor=*`, route => (fail ? route.fulfill({ status: 500, json: { error: 'boom' } }) : route.fallback()));
  await page.goto('/admin/social');
  const items = page.getByTestId('report-list').locator('> li');
  await expect(items).toHaveCount(2);
  await page.getByTestId('reports-load-more').click();
  await expect(page.getByTestId('reports-error')).toHaveText('Could not load more reports. Try again.');
  await expect(items).toHaveCount(2);
  fail = false;
  await page.getByTestId('reports-load-more').click();
  await expect(items).toHaveCount(3);
  await expect(page.getByTestId('reports-error')).toHaveCount(0);
});

test('Restore review on a hidden product review: asks first, then POST /admin/product-reviews/:id/moderate { action: "restore" }', async ({ page }) => {
  const calls: Call[] = [];
  await setup(page, [
    { ...productReview(), status: 'actioned' },
    // A hidden gym review is restored on the Reviews page, not here.
    { ...gymReview(), status: 'actioned', target: { ...gymReview().target, status: 'hidden' } },
  ], calls);
  let nativeDialogs = 0;
  page.on('dialog', d => { nativeDialogs += 1; void d.dismiss(); });
  await page.goto('/admin/social');
  await page.getByRole('tab', { name: 'Removed' }).click();

  const product = row(page, 'rpt_prd');
  await expect(product).toContainText('Hidden');
  await expect(row(page, 'rpt_gym').getByRole('button')).toHaveCount(0);
  await product.getByRole('button', { name: 'Restore review' }).click();
  const confirm = page.getByRole('alertdialog');
  await expect(confirm).toContainText('Restore this review?');
  await expect(confirm).toContainText('The review is shown again on the product page and the store page');
  await confirm.getByRole('button', { name: 'Cancel' }).click();
  expect(calls).toHaveLength(0);

  await product.getByRole('button', { name: 'Restore review' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Restore review' }).click();
  await expect.poll(() => calls).toEqual([{ path: '/admin/product-reviews/tgt_rpt_prd/moderate', body: { action: 'restore' } }]);
  expect(nativeDialogs).toBe(0);
  // The review is published again; the report stays where it is and there is nothing left to restore.
  await expect(product).toContainText('Published');
  await expect(product.getByRole('button', { name: 'Restore review' })).toHaveCount(0);
  await expect(page.getByText('The review has been restored.')).toBeVisible();
});

test('Restore review is not offered while the report is open, and a review that is gone (404) says so', async ({ page }) => {
  const calls: Call[] = [];
  const reports = [productReview(), { ...productReview(), id: 'rpt_prd2', targetId: 'rev_gone', status: 'dismissed' }];
  await setup(page, reports, calls, 'en', { moderate: { status: 404, json: { error: 'review_not_found' } } });
  await page.goto('/admin/social');
  await expect(row(page, 'rpt_prd').getByRole('button', { name: 'Hide review' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Restore review' })).toHaveCount(0);

  await page.getByRole('tab', { name: 'Dismissed' }).click();
  await row(page, 'rpt_prd2').getByRole('button', { name: 'Restore review' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Restore review' }).click();
  await expect(page.getByTestId('reports-error')).toHaveText('This review no longer exists, so it cannot be restored.');
  expect(calls).toEqual([{ path: '/admin/product-reviews/rev_gone/moderate', body: { action: 'restore' } }]);
  await expect(row(page, 'rpt_prd2')).toContainText('Hidden');
});

test('the page says who can report and what, and the original types have translated labels', async ({ page }) => {
  await setup(page, [base('rpt_user', 'user', { displayName: 'Amina Said', username: null }), base('rpt_group', 'group', { name: 'Runners', archived: true })], []);
  await page.goto('/admin/social');
  await expect(page.getByRole('heading', { level: 1, name: 'Moderation' })).toBeVisible();
  await expect(page.getByText('trainers, vendors and gym accounts can also report a review or a conversation they are part of')).toBeVisible();
  await expect(row(page, 'rpt_user')).toContainText('Person');
  await expect(row(page, 'rpt_group')).toContainText('Group “Runners” (closed)');
  await expect(row(page, 'rpt_group').getByRole('button', { name: 'Close group' })).toBeVisible();
});

test('Swahili: the page chrome, the original types, who reported, the closed conversation and Restore', async ({ page }) => {
  await setup(page, [
    base('rpt_comment', 'comment', { text: 'neno', author: null, authorUsername: null, removed: true }),
    { ...gymReview(), reporterRole: 'gym_operator', reporterIsSubjectOwner: true, reporterParty: null },
    base('rpt_closed', 'trainer_enquiry', { status: 'closed', parties: [{ role: 'member', name: 'Aisha M.' }, { role: 'trainer', name: 'Coach Sample' }] }, { status: 'actioned', reporterRole: 'member', reporterParty: 'member' }),
    { ...productReview(), status: 'actioned' },
  ], [], 'sw');
  await page.goto('/admin/social');
  await expect(page.getByRole('heading', { level: 1, name: 'Usimamizi wa maudhui' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Zilizo wazi' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Onyesha upya' })).toBeVisible();
  const comment = row(page, 'rpt_comment');
  await expect(comment).toContainText('“neno” na mwanachama (yameondolewa)');
  await expect(comment).toContainText('Imeripotiwa na Neema K.');
  await expect(comment.getByRole('button', { name: 'Ondoa maoni mafupi' })).toBeVisible();
  await expect(comment.getByRole('button', { name: 'Tupilia mbali' })).toBeVisible();
  await expect(page.getByTestId('report-owner-caution-rpt_gym')).toContainText('Yameripotiwa na gym inayohusika na maoni haya.');
  await expect(page.getByTestId('report-reporter-rpt_gym')).toHaveText('Nafasi ya aliyeripoti: Mmiliki wa gym');

  await page.getByRole('tab', { name: 'Zilizoondolewa' }).click();
  await expect(page.getByTestId('reports-order-note')).toHaveText('Mpya kwanza');
  await expect(page.getByTestId('report-thread-closed-rpt_closed')).toContainText('Mazungumzo hayaonyeshwi tena kwa sababu ripoti hii imefungwa.');
  await expect(page.getByTestId('report-reporter-rpt_closed')).toHaveText('Nafasi ya aliyeripoti: Mwanachama · Yameripotiwa na mwanachama aliye kwenye mazungumzo haya.');
  await row(page, 'rpt_prd').getByRole('button', { name: 'Rudisha maoni' }).click();
  await expect(page.getByRole('alertdialog')).toContainText('Urudishe maoni haya?');
});

test('every string of the report queue has English and Swahili, and no Swahili sentence is a copy of the English', async () => {
  const en = socialReportMessages.en as Record<string, string>; const sw = socialReportMessages.sw as Record<string, string>;
  expect(Object.keys(sw).sort()).toEqual(Object.keys(en).sort());
  const words = (v: string) => v.replace(/\{\w+\}/g, '').split(/\s+/).filter(w => /[a-z]/i.test(w)).length;
  expect(Object.keys(en).filter(k => en[k] === sw[k] && words(en[k]) >= 2)).toEqual([]);
  for (const k of Object.keys(en)) expect((sw[k].match(/\{\w+\}/g) ?? []).sort(), k).toEqual((en[k].match(/\{\w+\}/g) ?? []).sort());
});
