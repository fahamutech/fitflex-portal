import { expect, test, type Page, type Route } from '@playwright/test';

// Trainer workspace, slice 4B part 3 (training plans on /trainer/clients?id=; flag NEXT_PUBLIC_TRAINER_PORTAL):
// make a plan from saved workouts and FitFlex's suggestion, send it, change it, take it back or stop it.
// Mocked API; run with playwright.trainer-portal.config.ts (TRAINER_PORTAL_FLAG=true | false).

const API = process.env.FITFLEX_API_URL || 'http://localhost:3000';
const FLAG_ON = (process.env.TRAINER_PORTAL_FLAG ?? 'true') === 'true';
const TRAINER = { id: 'usr_tr', userType: 'trainer', displayName: 'Coach Baraka', email: 'baraka@example.com' };

type Seen = { method: string; path: string; body: any };
const SAVED = [
  { id: 'wpl_legs', name: 'Leg day', activityType: 'strength', estimatedDuration: 45, exercises: [{ exerciseName: 'Squat', sets: 3, reps: 10 }] },
  { id: 'wpl_core', name: 'Core', activityType: 'functional', estimatedDuration: 20, exercises: [{ exerciseName: 'Plank', sets: 3, duration: 30 }] },
];
const offered = (extra: Record<string, unknown> = {}) => ({
  id: 'tpn_1', name: 'Strength block', note: 'Start light.', status: 'offered', durationWeeks: 6, daysPerWeek: 2, startDate: '2026-12-07', endDate: '2027-01-17',
  layout: [{ day: 1, name: 'Leg day', planId: 'wpl_legs' }, { day: 4, name: 'Full body A', suggested: true }], ...extra,
});

async function signIn(page: Page) {
  await page.addInitScript(u => { localStorage.setItem('token', 'tok'); localStorage.setItem('user', JSON.stringify(u)); }, TRAINER);
}

async function mockApi(page: Page, w: { plans: any[]; saved?: any[]; shareGoals?: boolean }, override?: (seen: Seen, route: Route) => Promise<unknown> | undefined) {
  const seen: Seen[] = [];
  const saved = w.saved ?? SAVED;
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
    if (path === '/trainer/plans') return route.fulfill({ json: { plans: saved } });
    if (path === '/trainer/clients/rel_1' && method === 'GET') return route.fulfill({ json: {
      client: { id: 'rel_1', status: 'active', permissions: { workoutHistory: true, goals: w.shareGoals !== false }, member: { id: 'usr_a', displayName: 'Asha' } },
      summary: { week: {}, attention: [] }, workouts: [], assignedGoals: [],
    } });
    if (path === '/trainer/clients/rel_1/training-plans' && method === 'GET') return route.fulfill({ json: { plans: w.plans } });
    if (path === '/trainer/clients/rel_1/training-plans/suggestion') return route.fulfill({ json: { durationWeeks: body.durationWeeks, startDate: '2026-12-03', usedClientPreferences: w.shareGoals !== false, days: [
      { day: 1, focusAreas: ['full_body'], name: 'Full body A', estimatedDuration: 40, exercises: [] }, { day: 3, focusAreas: ['abs'], name: 'Core and cardio', estimatedDuration: 30, exercises: [] }, { day: 5, focusAreas: ['full_body'], name: 'Full body B', estimatedDuration: 40, exercises: [] },
    ].slice(0, body.preferences?.daysPerWeek ?? 3) } });
    if (path === '/trainer/clients/rel_1/training-plans' && method === 'POST') {
      for (const p of w.plans) if (p.status === 'offered') p.status = 'cancelled';
      const plan = { id: `tpn_${w.plans.length + 1}`, name: body.name ?? `${body.durationWeeks}-week plan`, note: body.note ?? null, status: 'offered', durationWeeks: body.durationWeeks, daysPerWeek: body.days.length, layout: body.days.map((d: any) => ({ day: d.day, name: d.suggested ? 'FitFlex' : saved.find(s => s.id === d.planId)?.name, ...d })) };
      w.plans.unshift(plan);
      return route.fulfill({ status: 201, json: { plan } });
    }
    const one = path.match(/^\/trainer\/training-plans\/([^/]+)(\/cancel)?$/);
    if (one) {
      const p = w.plans.find(x => x.id === one[1]);
      if (!p) return route.fulfill({ status: 404, json: { error: 'not_found' } });
      if (one[2] && method === 'POST') { if (!['offered', 'active'].includes(p.status)) return route.fulfill({ status: 409, json: { error: 'not_active' } }); p.status = 'cancelled'; return route.fulfill({ json: { cancelled: true } }); }
      if (!one[2] && method === 'PUT') { if (body.name) p.name = body.name; if ('note' in body) p.note = body.note; if (body.days) { p.daysPerWeek = body.days.length; p.durationWeeks = body.durationWeeks; } return route.fulfill({ json: { plan: p } }); }
    }
    return route.fulfill({ status: 404, json: { error: 'not_found' } });
  });
  return { seen, w, calls: (method: string, path: string | RegExp) => seen.filter(s => s.method === method && (typeof path === 'string' ? s.path === path : path.test(s.path))) };
}
const confirm = (page: Page, name: string) => page.getByRole('alertdialog').getByRole('button', { name, exact: true });

test.describe('flag on', () => {
  test.skip(!FLAG_ON, 'needs NEXT_PUBLIC_TRAINER_PORTAL=true');

  test('make a plan: FitFlex suggests, the trainer adjusts the week, and it is sent once', async ({ page }) => {
    await signIn(page);
    const api = await mockApi(page, { plans: [] });
    await page.goto('/trainer/clients/?id=rel_1');
    await expect(page.getByTestId('tr-plan-none')).toContainText('You have not made a plan for Asha yet.');
    await page.getByTestId('tr-plan-make').click();
    await page.getByTestId('tr-plan-save').click();
    await expect(page.getByTestId('tr-plan-error')).toContainText('Choose at least one training day.');
    await page.getByTestId('tr-plan-weeks').selectOption('6');
    await page.getByTestId('tr-plan-day-2').selectOption('wpl_core'); // the trainer's own choice
    await page.getByTestId('tr-plan-suggest').click();
    await expect(page.getByTestId('tr-plan-suggest-note')).toContainText('Based on what Asha shared');
    await expect(page.getByTestId('tr-plan-day-1')).toHaveValue('suggested');
    await expect(page.getByTestId('tr-plan-day-1')).toContainText('FitFlex session: Full body A');
    await expect(page.getByTestId('tr-plan-day-2')).toHaveValue('wpl_core'); // kept
    await expect(page.getByTestId('tr-plan-day-5')).toHaveValue('suggested');
    expect(api.calls('POST', '/trainer/clients/rel_1/training-plans/suggestion')[0].body).toEqual({ durationWeeks: 6, preferences: { daysPerWeek: 3 }, lang: 'en' });
    // Fewer days: FitFlex's old days go back to rest, the trainer's stay.
    await page.getByTestId('tr-plan-suggest-days').selectOption('2');
    await page.getByTestId('tr-plan-suggest').click();
    await expect(page.getByTestId('tr-plan-day-5')).toHaveValue('rest');
    await page.getByTestId('tr-plan-day-3').selectOption('wpl_legs'); // replace FitFlex's Wednesday
    await page.getByTestId('tr-plan-name').fill(' Strength block ');
    await page.getByTestId('tr-plan-note').fill('Start light.');
    await page.getByTestId('tr-plan-save').dblclick();
    await expect(page.getByTestId('tr-notice')).toContainText('The plan was sent. Asha has to accept it.');
    const sent = api.calls('POST', '/trainer/clients/rel_1/training-plans');
    expect(sent).toHaveLength(1);
    expect(sent[0].body).toEqual({ name: 'Strength block', note: 'Start light.', durationWeeks: 6, preferences: { daysPerWeek: 2 }, lang: 'en', days: [{ day: 1, suggested: true }, { day: 2, planId: 'wpl_core' }, { day: 3, planId: 'wpl_legs' }] });
    await expect(page.getByTestId('tr-plan-status')).toHaveText('Waiting for Asha');
    await expect(page.getByTestId('tr-plans')).toContainText('6 weeks · 3 days a week');
  });

  test('more than six training days is refused, and a general suggestion says so', async ({ page }) => {
    await signIn(page);
    const api = await mockApi(page, { plans: [], shareGoals: false });
    await page.goto('/trainer/clients/?id=rel_1');
    await page.getByTestId('tr-plan-make').click();
    await page.getByTestId('tr-plan-suggest').click();
    await expect(page.getByTestId('tr-plan-suggest-note')).toContainText('does not share goals with you');
    for (const d of [1, 2, 3, 4, 5, 6, 7]) await page.getByTestId(`tr-plan-day-${d}`).selectOption('wpl_legs');
    await page.getByTestId('tr-plan-save').click();
    await expect(page.getByTestId('tr-plan-error')).toContainText('at most 6 training days');
    expect(api.calls('POST', '/trainer/clients/rel_1/training-plans')).toHaveLength(0);
  });

  test('changing a waiting offer: a new name alone never reschedules; a changed week is sent', async ({ page }) => {
    await signIn(page);
    let stale = true;
    const api = await mockApi(page, { plans: [offered()] }, (s, route) => (stale && s.method === 'PUT' && s.body?.days ? route.fulfill({ status: 400, json: { error: 'no_suggestion_for_day' } }) : undefined));
    await page.goto('/trainer/clients/?id=rel_1');
    await expect(page.getByTestId('tr-plan-tpn_1')).toContainText('Strength block');
    await expect(page.getByTestId('tr-plan-make')).toHaveText('Make another plan');
    await page.getByTestId('tr-plan-edit').click();
    await expect(page.getByTestId('tr-plan-name')).toHaveValue('Strength block');
    await expect(page.getByTestId('tr-plan-weeks')).toHaveValue('6');
    await expect(page.getByTestId('tr-plan-day-1')).toHaveValue('wpl_legs'); // opens on the week as it was laid out
    await expect(page.getByTestId('tr-plan-day-4')).toHaveValue('suggested');
    await expect(page.getByTestId('tr-plan-day-4')).toContainText('FitFlex session: Full body A');
    await page.getByTestId('tr-plan-name').fill('Strength block v2');
    await page.getByTestId('tr-plan-note').fill('');
    await page.getByTestId('tr-plan-save').dblclick();
    await expect(page.getByTestId('tr-notice')).toContainText('The plan was changed.');
    let puts = api.calls('PUT', '/trainer/training-plans/tpn_1');
    expect(puts).toHaveLength(1);
    expect(puts[0].body).toEqual({ name: 'Strength block v2', note: null }); // no days: nothing is rescheduled

    await page.getByTestId('tr-plan-edit').click();
    await page.getByTestId('tr-plan-day-6').selectOption('wpl_core');
    await page.getByTestId('tr-plan-save').click();
    await expect(page.getByTestId('tr-plan-error')).toContainText('Get a suggestion again.'); // the form stays open
    stale = false;
    await page.getByTestId('tr-plan-save').click();
    await expect(page.getByTestId('tr-notice')).toContainText('The plan was changed.');
    puts = api.calls('PUT', '/trainer/training-plans/tpn_1');
    expect(puts).toHaveLength(3);
    expect(puts[2].body).toEqual({ name: 'Strength block v2', note: null, durationWeeks: 6, preferences: { daysPerWeek: 2 }, lang: 'en', days: [{ day: 1, planId: 'wpl_legs' }, { day: 4, suggested: true }, { day: 6, planId: 'wpl_core' }] });
  });

  test('take back an offer, stop an active plan, and earlier plans stay listed', async ({ page }) => {
    await signIn(page);
    const w = { plans: [offered(), { ...offered({ id: 'tpn_0', name: 'First block', status: 'completed', progress: { sessions: 12, completed: 10, skipped: 1, missed: 1 } }) }] };
    const api = await mockApi(page, w);
    await page.goto('/trainer/clients/?id=rel_1');
    await expect(page.getByTestId('tr-plan-earlier')).toContainText('First block');
    await expect(page.getByTestId('tr-plan-earlier')).toContainText('10 of 12 sessions done · 1 missed');
    await page.getByTestId('tr-plan-end').click();
    await expect(page.getByRole('alertdialog')).toContainText('Asha will no longer be able to accept it.');
    await confirm(page, 'Take back offer').dblclick();
    await expect(page.getByTestId('tr-notice')).toContainText('The offer was taken back.');
    await expect(page.getByTestId('tr-plan-status')).toHaveText('Stopped');
    await expect(page.getByTestId('tr-plan-edit')).toHaveCount(0);
    await expect(page.getByTestId('tr-plan-make')).toHaveText('Make a plan');
    expect(api.calls('POST', '/trainer/training-plans/tpn_1/cancel')).toHaveLength(1);

    w.plans[0].status = 'active'; // accepted in the app
    await page.reload();
    await expect(page.getByTestId('tr-plan-status')).toHaveText('Active');
    await expect(page.getByTestId('tr-plans')).toContainText('does not share workout history'); // no progress on the active plan
    await page.getByTestId('tr-plan-edit').click();
    await expect(page.getByTestId('tr-plan-form')).toContainText('applies from today');
    await page.getByTestId('tr-plan-form').getByRole('button', { name: 'Cancel' }).click();
    await page.getByTestId('tr-plan-end').click();
    await expect(page.getByRole('alertdialog')).toContainText('Workouts Asha has not started are removed');
    await confirm(page, 'Stop plan').click();
    await expect(page.getByTestId('tr-notice')).toContainText('The plan was stopped.');
    expect(api.calls('POST', '/trainer/training-plans/tpn_1/cancel')).toHaveLength(2);
  });

  test('a lost answer when sending is not sent again; with no saved workouts the week can still use FitFlex', async ({ page }) => {
    await signIn(page);
    const api = await mockApi(page, { plans: [], saved: [] }, (s, route) => (s.method === 'POST' && s.path === '/trainer/clients/rel_1/training-plans' ? route.abort() : undefined));
    await page.goto('/trainer/clients/?id=rel_1');
    await page.getByTestId('tr-plan-make').click();
    await expect(page.getByTestId('tr-plan-no-saved')).toBeVisible();
    await expect(page.getByTestId('tr-plan-day-1').locator('option')).toHaveCount(1); // rest only, until FitFlex suggests
    await page.getByTestId('tr-plan-suggest').click();
    await expect(page.getByTestId('tr-plan-day-1')).toHaveValue('suggested');
    await page.getByTestId('tr-plan-save').click();
    await expect(page.getByTestId('tr-notice')).toHaveAttribute('data-tone', 'warning');
    await expect(page.getByTestId('tr-plan-form')).toHaveCount(0);
    expect(api.calls('POST', '/trainer/clients/rel_1/training-plans')).toHaveLength(1);
  });
});

test.describe('flag off', () => {
  test.skip(FLAG_ON, 'needs NEXT_PUBLIC_TRAINER_PORTAL=false');

  test('no training plan is asked for', async ({ page }) => {
    await signIn(page);
    const api = await mockApi(page, { plans: [offered()] });
    await page.goto('/trainer/clients/?id=rel_1');
    await page.waitForLoadState('networkidle');
    await expect(page.getByTestId('tr-plans')).toHaveCount(0);
    expect(api.seen.filter(s => s.path.startsWith('/trainer/'))).toHaveLength(0);
  });
});
