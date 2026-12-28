// R8-B: the admin report queue shows and resolves reported reviews (gym, trainer, product) and reported enquiry
// threads (member ↔ trainer, buyer ↔ vendor). The server sends these types only with UGC_REPORTS_EXTENDED on
// (fitflex-functions UGC_REPORTS.md); the portal has no flag of its own. Mock-driven.
import { expect, test, Page } from '@playwright/test';

const API = process.env.FITFLEX_API_URL || 'http://localhost:3000';
const ADMIN = { id: 'admin-1', userType: 'admin', email: 'admin@example.com' };

type Json = Record<string, unknown>;
type Report = { id: string; targetType: string; targetId: string; reason: string | null; status: string; createdAt: string; reporter: string | null; target: Json | null };
type Call = { path: string; body: Json | null };

/** An admin signed in, and a tiny fake social-reports API whose state the test can read. */
async function setup(page: Page, reports: Report[], calls: Call[], locale: 'en' | 'sw' = 'en') {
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
      return route.fulfill({ json: { reports: reports.filter(r => r.status === status) } });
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
