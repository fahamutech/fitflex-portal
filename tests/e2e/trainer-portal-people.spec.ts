import { expect, test, type Page, type Route } from '@playwright/test';

// Trainer workspace, slice 4B part 1 (/trainer/enquiries, /trainer/clients; flag NEXT_PUBLIC_TRAINER_PORTAL):
// enquiries (read, reply, close), connection requests, a client's shared data, goals, ending a connection.
// Mocked API; run with playwright.trainer-portal.config.ts (TRAINER_PORTAL_FLAG=true | false).

const API = process.env.FITFLEX_API_URL || 'http://localhost:3000';
const FLAG_ON = (process.env.TRAINER_PORTAL_FLAG ?? 'true') === 'true';
const TRAINER = { id: 'usr_tr', userType: 'trainer', displayName: 'Coach Baraka', email: 'baraka@example.com' };
const TODAY = new Date(Date.now() + 3 * 3_600_000).toISOString().slice(0, 10);

type Seen = { method: string; path: string; body: any };
const who = (name: string) => ({ id: `usr_${name}`, displayName: name, photoUrl: null });

function world() {
  const enquiries: any[] = [
    { id: 'eng_1', type: 'enquiry', status: 'new', unread: true, lastMessageAt: '2026-12-02T10:00:00Z', member: who('Asha'), messages: [{ id: 'm1', from: 'member', text: 'Do you train at 6am?', at: '2026-12-02T10:00:00Z' }] },
    { id: 'eng_2', type: 'interest', status: 'read', unread: false, lastMessageAt: '2026-12-01T10:00:00Z', member: who('Juma'), messages: [] },
    { id: 'eng_3', type: 'enquiry', status: 'closed', unread: false, lastMessageAt: '2026-11-20T10:00:00Z', member: who('Neema'), messages: [{ id: 'm2', from: 'trainer', text: 'See you then.', at: '2026-11-20T10:00:00Z' }] },
  ];
  const summary = { weekStart: TODAY, week: { workouts: 2, steps: 15200 }, attention: [{ kind: 'attention', code: 'nothing_planned' }, { kind: 'attention', code: 'inactive', value: 6 }], goal: { type: 'workouts', period: 'week', current: 2, target: 3, completed: false }, streak: { current: 4, best: 9 }, plannedNext7Days: 0 };
  const clients: any[] = [
    { id: 'rel_new', status: 'pending', requestedAt: '2026-12-02T08:00:00Z', permissions: { workoutHistory: true, goals: true }, member: who('Zawadi') },
    { id: 'rel_1', status: 'active', requestedAt: '2026-11-01T08:00:00Z', permissions: { steps: true, workoutHistory: true, goals: true, streaks: true, challenges: true }, member: who('Asha'), summary },
  ];
  const goals: any[] = [{ id: 'goal_1', type: 'workouts', period: 'week', target: 3, startDate: TODAY, endDate: null, title: null, challengeId: null, status: 'active', progress: { current: 2, target: 3, completed: false } }];
  return { enquiries, clients, goals, summary };
}

async function signIn(page: Page) {
  await page.addInitScript(u => { localStorage.setItem('token', 'tok'); localStorage.setItem('user', JSON.stringify(u)); }, TRAINER);
}

async function mockApi(page: Page, w = world(), override?: (seen: Seen, route: Route) => Promise<unknown> | undefined) {
  const seen: Seen[] = [];
  await page.route(/^https?:\/\/(?!localhost[:/])/, route => route.abort());
  await page.route(`${API}/**`, async route => {
    const req = route.request();
    const url = new URL(req.url());
    let body: any = null;
    try { body = req.postDataJSON(); } catch { body = null; }
    const hit: Seen = { method: req.method(), path: url.pathname, body };
    seen.push(hit);
    const custom = override?.(hit, route);
    if (custom) return custom;
    const { method, path } = hit;
    if (path === '/trainer/plans' && method === 'GET') return route.fulfill({ json: { plans: [] } });
    if (path === '/trainer/engagements') return route.fulfill({ json: w.enquiries });
    const eng = path.match(/^\/trainer\/engagements\/([^/]+)\/(reply|read|close)$/);
    if (eng && method === 'POST') {
      const e = w.enquiries.find(x => x.id === eng[1]);
      if (!e) return route.fulfill({ status: 404, json: { error: 'not_found' } });
      if (eng[2] === 'read') { e.unread = false; if (e.status === 'new') e.status = 'read'; }
      if (eng[2] === 'close') { e.status = 'closed'; e.unread = false; }
      if (eng[2] === 'reply') { e.messages = [...e.messages, { id: `m${Date.now()}`, from: 'trainer', text: body.message, at: new Date().toISOString() }]; e.status = 'replied'; e.unread = false; }
      return route.fulfill({ json: { engagement: e } });
    }
    if (/^\/trainer\/clients\/[^/]+\/training-plans$/.test(path) && method === 'GET') return route.fulfill({ json: { plans: [] } });
    if (path === '/trainer/clients' && method === 'GET') return route.fulfill({ json: { clients: w.clients.filter(c => ['pending', 'active'].includes(c.status)) } });
    const rel = path.match(/^\/trainer\/clients\/([^/]+)(?:\/(accept|decline|end|goals)(?:\/([^/]+))?)?$/);
    if (rel) {
      const c = w.clients.find(x => x.id === rel[1]);
      if (!c) return route.fulfill({ status: 404, json: { error: 'not_found' } });
      if (!rel[2] && method === 'GET') {
        if (c.status !== 'active') return route.fulfill({ status: 409, json: { error: 'not_active' } });
        return route.fulfill({ json: {
          client: c, summary: w.summary,
          activity: { days: [{ date: '2026-12-01', steps: 7000 }, { date: '2026-12-02', steps: 8200 }] },
          workouts: [{ id: 'wk_1', name: 'Leg day', scheduledDate: '2026-12-01', assignedByYou: true, source: 'trainer', status: 'completed', setsCompleted: 9, setsTotal: 12 }],
          goals: [{ id: 'goal_own', type: 'steps', period: 'day', target: 8000, source: 'member', title: null, current: 8200, completed: true }],
          streaks: { activity: { current: 4, best: 9 } },
          challenges: [{ id: 'ch_1', name: 'December 20', type: 'workouts', target: 20, endDate: '2026-12-31', phase: 'active', progress: 5, completed: false }],
          assignedGoals: w.goals.filter(g => g.status !== 'archived'),
          goalChallenges: [{ id: 'ch_1', name: 'December 20', type: 'workouts', target: 20, startDate: '2026-12-01', endDate: '2026-12-31' }],
        } });
      }
      if ((rel[2] === 'accept' || rel[2] === 'decline') && method === 'POST') {
        if (c.status !== 'pending') return route.fulfill({ status: 409, json: { error: 'not_pending' } });
        c.status = rel[2] === 'accept' ? 'active' : 'declined';
        if (c.status === 'active') c.summary = { ...w.summary, attention: [] };
        return route.fulfill({ json: { client: c } });
      }
      if (rel[2] === 'end' && method === 'POST') { c.status = 'ended'; return route.fulfill({ json: { client: c } }); }
      if (rel[2] === 'goals' && !rel[3] && method === 'POST') {
        const g = { id: `goal_${w.goals.length + 1}`, title: null, challengeId: null, status: 'active', startDate: TODAY, endDate: null, period: 'custom', type: 'workouts', target: 20, ...body };
        w.goals.push(g);
        return route.fulfill({ json: { goal: g } });
      }
      if (rel[2] === 'goals' && rel[3] && method === 'PATCH') {
        const g = w.goals.find(x => x.id === rel[3]);
        if (!g) return route.fulfill({ status: 404, json: { error: 'not_found' } });
        Object.assign(g, body);
        return route.fulfill({ json: { goal: g } });
      }
    }
    return route.fulfill({ status: 404, json: { error: 'not_found' } });
  });
  return { seen, w, calls: (method: string, path: string | RegExp) => seen.filter(s => s.method === method && (typeof path === 'string' ? s.path === path : path.test(s.path))) };
}
const confirm = (page: Page, name: string) => page.getByRole('alertdialog').getByRole('button', { name, exact: true });

test.describe('flag on', () => {
  test.skip(!FLAG_ON, 'needs NEXT_PUBLIC_TRAINER_PORTAL=true');

  test('enquiries: opening one marks it read, a reply is sent once, closing moves it', async ({ page }) => {
    await signIn(page);
    const api = await mockApi(page);
    await page.goto('/trainer/enquiries/');
    await expect(page.getByTestId('tr-enq-eng_1')).toContainText('Do you train at 6am?');
    await expect(page.getByTestId('tr-enq-eng_1')).toContainText('New');
    await expect(page.getByTestId('tr-enq-eng_2')).toContainText('Is interested in training with you');
    await expect(page.getByTestId('tr-enq-eng_3')).toHaveCount(0); // closed
    await page.getByTestId('tr-enq-eng_1').click();
    await expect(page).toHaveURL(/\?id=eng_1$/);
    await expect.poll(() => api.calls('POST', '/trainer/engagements/eng_1/read').length).toBe(1);
    await page.getByTestId('tr-enq-send').click();
    await expect(page.getByTestId('tr-error')).toContainText('Write a reply first.');
    await page.getByTestId('tr-enq-text').fill('  Yes, weekdays at Mikocheni.  ');
    await page.getByTestId('tr-enq-send').dblclick();
    await expect(page.getByTestId('tr-notice')).toContainText('Your reply was sent.');
    await expect(page.getByTestId('tr-enq-thread')).toContainText('Yes, weekdays at Mikocheni.');
    await expect(page.getByTestId('tr-enq-text')).toHaveValue('');
    const sent = api.calls('POST', '/trainer/engagements/eng_1/reply');
    expect(sent).toHaveLength(1);
    expect(sent[0].body).toEqual({ message: 'Yes, weekdays at Mikocheni.' });

    await page.getByTestId('tr-enq-close').click();
    await confirm(page, 'Close conversation').click();
    await expect(page.getByTestId('tr-notice')).toContainText('The conversation was closed.');
    await expect(page.getByTestId('tr-enq-close')).toHaveCount(0);
    await page.getByTestId('tr-enq-back').click();
    await expect(page.getByTestId('tr-enq-eng_1')).toHaveCount(0);
    await page.getByTestId('tr-enq-tab-closed').click();
    await expect(page.getByTestId('tr-enq-eng_1')).toBeVisible();
    expect(api.calls('POST', '/trainer/engagements/eng_1/read')).toHaveLength(1); // marked read once
  });

  test('enquiries: a lost answer is not sent again, and an unknown id is refused', async ({ page }) => {
    await signIn(page);
    const api = await mockApi(page, world(), (s, route) => (s.path.endsWith('/reply') ? route.abort() : undefined));
    await page.goto('/trainer/enquiries/?id=eng_2');
    await page.getByTestId('tr-enq-text').fill('Hello Juma');
    await page.getByTestId('tr-enq-send').click();
    await expect(page.getByTestId('tr-notice')).toHaveAttribute('data-tone', 'warning');
    expect(api.calls('POST', '/trainer/engagements/eng_2/reply')).toHaveLength(1);
    await expect(page.getByTestId('tr-enq-text')).toHaveValue('Hello Juma'); // kept, so nothing typed is lost

    await page.goto('/trainer/enquiries/?id=eng_nope');
    await expect(page.getByTestId('tr-enq-missing')).toBeVisible();
    await page.goto('/trainer/enquiries/?id=..%2Fadmin');
    await expect(page.getByTestId('tr-enquiries')).toBeVisible();
    expect(api.seen.filter(s => s.path.includes('admin'))).toHaveLength(0);
  });

  test('clients: accept a request once; declining asks first; a stale request is explained', async ({ page }) => {
    await signIn(page);
    const api = await mockApi(page);
    await page.goto('/trainer/clients/');
    await expect(page.getByTestId('tr-cl-request-rel_new')).toContainText('Zawadi');
    await expect(page.getByTestId('tr-cl-request-rel_new')).toContainText('Will share: workout history, goals');
    await expect(page.getByTestId('tr-cl-rel_1')).toContainText('You can see: steps, workout history, goals, streaks, challenges');
    await expect(page.getByTestId('tr-cl-week')).toContainText('2 workouts · 15,200 steps');
    await expect(page.getByTestId('tr-cl-att-inactive')).toContainText('No workout for 6 days');
    await expect(page.getByTestId('tr-cl-att-nothing_planned')).toBeVisible();
    await page.getByTestId('tr-cl-decline-rel_new').click();
    await expect(page.getByRole('alertdialog')).toContainText('Zawadi is told that you declined.');
    await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel' }).click();
    expect(api.calls('POST', /\/trainer\/clients\//)).toHaveLength(0);
    await page.getByTestId('tr-cl-accept-rel_new').dblclick();
    await expect(page.getByTestId('tr-notice')).toContainText('Zawadi is now your client.');
    await expect(page.getByTestId('tr-cl-requests')).toHaveCount(0);
    await expect(page.getByTestId('tr-cl-rel_new')).toBeVisible();
    expect(api.calls('POST', '/trainer/clients/rel_new/accept')).toHaveLength(1);
  });

  test('clients: a request answered elsewhere is refused and the list is refreshed', async ({ page }) => {
    await signIn(page);
    const w = world();
    await mockApi(page, w);
    await page.goto('/trainer/clients/');
    await expect(page.getByTestId('tr-cl-request-rel_new')).toBeVisible();
    w.clients[0].status = 'declined'; // the member cancelled, or it was answered in the app
    await page.getByTestId('tr-cl-decline-rel_new').click();
    await confirm(page, 'Decline').click();
    await expect(page.getByTestId('tr-notice')).toContainText('already been answered');
    await expect(page.getByTestId('tr-cl-requests')).toHaveCount(0);
  });

  test('a client: only what is shared is shown; goals are set, retargeted and removed once each', async ({ page }) => {
    await signIn(page);
    let refuse = true;
    const api = await mockApi(page, world(), (s, route) => (refuse && s.method === 'POST' && s.path.endsWith('/goals') ? route.fulfill({ status: 400, json: { error: 'invalid_target' } }) : undefined));
    await page.goto('/trainer/clients/');
    await page.getByTestId('tr-cl-open-rel_1').click();
    await expect(page).toHaveURL(/\?id=rel_1$/);
    await expect(page.getByTestId('tr-client')).toContainText('Asha');
    await expect(page.getByTestId('tr-goal-goal_1')).toContainText('3 workouts a week');
    await expect(page.getByTestId('tr-goal-goal_1')).toContainText('2 of 3');
    await expect(page.getByTestId('tr-own-goals')).toContainText('8,200 of 8,000');
    await expect(page.getByTestId('tr-cl-challenges')).toContainText('December 20');
    await expect(page.getByTestId('tr-cl-workouts')).toContainText('9 of 12 sets');
    await expect(page.getByTestId('tr-cl-activity')).toContainText('8,200');
    await expect(page.getByTestId('tr-cl-activity')).not.toContainText('Distance'); // not shared: no column

    await page.getByTestId('tr-goal-add').click();
    await page.getByTestId('tr-goal-save').click();
    await expect(page.getByTestId('tr-goal-error')).toContainText('Enter a target above zero.');
    await page.getByTestId('tr-goal-kind').selectOption('custom');
    await page.getByTestId('tr-goal-target').fill('2.5');
    await page.getByTestId('tr-goal-save').click();
    await expect(page.getByTestId('tr-goal-error')).toContainText('whole number');
    await page.getByTestId('tr-goal-target').fill('3');
    await page.getByTestId('tr-goal-save').click();
    await expect(page.getByTestId('tr-goal-error')).toContainText('Describe the goal.');
    await page.getByTestId('tr-goal-title').fill('Stretch after training');
    await page.getByTestId('tr-goal-when').selectOption('custom');
    await page.getByTestId('tr-goal-save').click();
    await expect(page.getByTestId('tr-goal-error')).toContainText('Choose a start date');
    expect(api.calls('POST', '/trainer/clients/rel_1/goals')).toHaveLength(0);
    await page.getByTestId('tr-goal-when').selectOption('week');
    await page.getByTestId('tr-goal-save').click();
    await expect(page.getByTestId('tr-goal-error')).toContainText('not possible for this period'); // the server's refusal, form kept open
    refuse = false;
    await page.getByTestId('tr-goal-save').dblclick();
    await expect(page.getByTestId('tr-notice')).toContainText('The goal was set. Asha is told.');
    const posts = api.calls('POST', '/trainer/clients/rel_1/goals');
    expect(posts).toHaveLength(2); // the refused one and the accepted one
    expect(posts[1].body).toEqual({ type: 'custom', target: 3, period: 'week', title: 'Stretch after training' });
    await expect(page.getByTestId('tr-goal-goal_2')).toContainText('Stretch after training');

    await page.getByTestId('tr-goal-add').click();
    await page.getByTestId('tr-goal-kind').selectOption('challenge');
    await page.getByTestId('tr-goal-save').click();
    await expect.poll(() => api.calls('POST', '/trainer/clients/rel_1/goals').length).toBe(3);
    expect(api.calls('POST', '/trainer/clients/rel_1/goals')[2].body).toEqual({ challengeId: 'ch_1' });

    await page.getByTestId('tr-goal-retarget-goal_1').click();
    await page.getByTestId('tr-goal-target').fill('4');
    await page.getByTestId('tr-goal-retarget-save').dblclick();
    await expect(page.getByTestId('tr-notice')).toContainText('The target was changed.');
    await expect(page.getByTestId('tr-goal-goal_1')).toContainText('4 workouts a week');
    await page.getByTestId('tr-goal-archive-goal_2').click();
    await confirm(page, 'Remove goal').dblclick();
    await expect(page.getByTestId('tr-notice')).toContainText('The goal was removed.');
    await expect(page.getByTestId('tr-goal-goal_2')).toHaveCount(0);
    const patches = api.calls('PATCH', /\/trainer\/clients\/rel_1\/goals\//);
    expect(patches.map(p => [p.path, p.body])).toEqual([['/trainer/clients/rel_1/goals/goal_1', { target: 4 }], ['/trainer/clients/rel_1/goals/goal_2', { status: 'archived' }]]);
  });

  test('ending a connection asks first, is sent once, and the client can no longer be opened', async ({ page }) => {
    await signIn(page);
    const api = await mockApi(page);
    await page.goto('/trainer/clients/?id=rel_1');
    await page.getByTestId('tr-cl-end').click();
    await expect(page.getByRole('alertdialog')).toContainText('You will no longer see what Asha shares.');
    await confirm(page, 'End connection').dblclick();
    await expect(page.getByTestId('tr-notice')).toContainText('The connection was ended.');
    await expect(page.getByTestId('tr-cl-rel_1')).toHaveCount(0);
    expect(api.calls('POST', '/trainer/clients/rel_1/end')).toHaveLength(1);
    await page.goto('/trainer/clients/?id=rel_1');
    await expect(page.getByTestId('tr-cl-gone')).toBeVisible();
    await page.goto('/trainer/clients/?id=rel_someone_elses');
    await expect(page.getByTestId('tr-cl-gone')).toBeVisible(); // another trainer's client: the server says not found
    for (const href of ['/trainer/clients', '/trainer/enquiries']) await expect(page.locator(`a[href^="${href}"]`).first()).toBeAttached();
  });
});

test.describe('flag off', () => {
  test.skip(FLAG_ON, 'needs NEXT_PUBLIC_TRAINER_PORTAL=false');

  test('the clients and enquiries pages are closed and ask the server for nothing', async ({ page }) => {
    await signIn(page);
    const api = await mockApi(page);
    for (const path of ['/trainer/clients/', '/trainer/enquiries/', '/trainer/clients/?id=rel_1']) {
      await page.goto(path);
      await page.waitForLoadState('networkidle');
      for (const id of ['tr-clients', 'tr-client', 'tr-enquiries']) await expect(page.getByTestId(id)).toHaveCount(0);
    }
    expect(api.seen.filter(s => s.path.startsWith('/trainer/'))).toHaveLength(0);
  });
});
