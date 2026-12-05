import { expect, test, type Page, type Route } from '@playwright/test';

// Trainer workspace, slice 4B part 2 (/trainer/workouts and assigning from /trainer/clients; flag
// NEXT_PUBLIC_TRAINER_PORTAL): saved workouts, the exercise library picker, assigning on days, removing an assignment.
// Mocked API; run with playwright.trainer-portal.config.ts (TRAINER_PORTAL_FLAG=true | false).

const API = process.env.FITFLEX_API_URL || 'http://localhost:3000';
const FLAG_ON = (process.env.TRAINER_PORTAL_FLAG ?? 'true') === 'true';
const TRAINER = { id: 'usr_tr', userType: 'trainer', displayName: 'Coach Baraka', email: 'baraka@example.com' };
const eatDay = (offset = 0) => new Date(Date.now() + 3 * 3_600_000 + offset * 86_400_000).toISOString().slice(0, 10);
const TODAY = eatDay(0), IN2 = eatDay(2), IN5 = eatDay(5), YESTERDAY = eatDay(-1);

type Seen = { method: string; path: string; query: string; body: any };
const LIBRARY = [
  { id: 'ex_squat', name: 'Goblet squat', targetAreas: ['quadriceps', 'glutes'], equipment: ['dumbbell'], defaultSets: 3, defaultReps: 12, tracksWeight: true, instructions: ['Hold the weight at your chest.', 'Sit back and down.'] },
  { id: 'ex_plank', name: 'Plank', targetAreas: ['abs'], equipment: ['none'], defaultSets: 3, defaultDuration: 30, tracksWeight: false, instructions: ['Keep a straight line.'] },
  { id: 'ex_press', name: 'Shoulder press', targetAreas: ['shoulders'], equipment: ['dumbbell'], defaultSets: 12, defaultReps: 8, tracksWeight: true, instructions: [] },
];

function world() {
  const plans: any[] = [{ id: 'wpl_1', trainerId: 'trn_1', name: 'Leg day', description: 'Lower body', activityType: 'strength', estimatedDuration: 45, exercises: [
    { exerciseName: 'Goblet squat', libraryId: 'ex_squat', muscleGroup: 'quadriceps', sets: 3, reps: 12, duration: null, instructions: 'Hold the weight at your chest.', tracksWeight: true },
    { exerciseName: 'Wall sit', muscleGroup: 'legs', sets: 2, reps: null, duration: 45, instructions: null, tracksWeight: false },
  ] }];
  const workouts: any[] = [
    { id: 'wkt_next', name: 'Leg day', scheduledDate: IN2, assignedByYou: true, source: 'trainer', status: 'planned', setsCompleted: 0, setsTotal: 5 },
    { id: 'wkt_done', name: 'Leg day', scheduledDate: YESTERDAY, assignedByYou: true, source: 'trainer', status: 'completed', setsCompleted: 5, setsTotal: 5 },
    { id: 'wkt_own', name: 'Morning run', scheduledDate: IN2, assignedByYou: false, source: 'member', status: 'planned', setsCompleted: 0, setsTotal: 0 },
  ];
  return { plans, workouts };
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
    const hit: Seen = { method: req.method(), path: url.pathname, query: url.search, body };
    seen.push(hit);
    const custom = override?.(hit, route);
    if (custom) return custom;
    const { method, path } = hit;
    if (path === '/trainer/plans' && method === 'GET') return route.fulfill({ json: { plans: w.plans } });
    if (path === '/trainer/plans' && method === 'POST') { const plan = { id: `wpl_${w.plans.length + 1}`, trainerId: 'trn_1', ...body }; w.plans.push(plan); return route.fulfill({ status: 201, json: { plan } }); }
    const plan = path.match(/^\/trainer\/plans\/([^/]+)$/);
    if (plan) {
      const i = w.plans.findIndex(p => p.id === plan[1]);
      if (i < 0) return route.fulfill({ status: 404, json: { error: 'not_found' } });
      if (method === 'PUT') { w.plans[i] = { ...w.plans[i], ...body }; return route.fulfill({ json: { plan: w.plans[i] } }); }
      if (method === 'DELETE') { w.plans.splice(i, 1); return route.fulfill({ json: { deleted: true } }); }
    }
    if (path === '/training/exercises') return route.fulfill({ json: { exercises: LIBRARY } });
    if (/^\/trainer\/clients\/[^/]+\/training-plans$/.test(path) && method === 'GET') return route.fulfill({ json: { plans: [] } });
    if (path === '/trainer/clients' && method === 'GET') return route.fulfill({ json: { clients: [] } });
    if (path === '/trainer/clients/rel_1' && method === 'GET') return route.fulfill({ json: {
      client: { id: 'rel_1', status: 'active', permissions: { workoutHistory: true }, member: { id: 'usr_a', displayName: 'Asha' } },
      summary: { week: { workouts: 1 }, attention: [], plannedNext7Days: 1 }, workouts: w.workouts, assignedGoals: [],
    } });
    if (path === '/trainer/clients/rel_1/workouts' && method === 'POST') {
      if (!w.plans.some(p => p.id === body.planId)) return route.fulfill({ status: 404, json: { error: 'plan_not_found' } });
      const made = body.dates.map((d: string, n: number) => ({ id: `wkt_new${w.workouts.length + n}`, name: w.plans.find(p => p.id === body.planId).name, scheduledDate: d, assignedByYou: true, source: 'trainer', status: 'planned', setsCompleted: 0, setsTotal: 5 }));
      w.workouts.unshift(...made);
      return route.fulfill({ status: 201, json: { workouts: made } });
    }
    const wk = path.match(/^\/trainer\/workouts\/([^/]+)$/);
    if (wk && method === 'DELETE') {
      const i = w.workouts.findIndex(x => x.id === wk[1]);
      if (i < 0) return route.fulfill({ status: 404, json: { error: 'not_found' } });
      if (w.workouts[i].status !== 'planned') return route.fulfill({ status: 409, json: { error: 'already_started' } });
      w.workouts.splice(i, 1);
      return route.fulfill({ json: { deleted: true } });
    }
    return route.fulfill({ status: 404, json: { error: 'not_found' } });
  });
  return { seen, w, calls: (method: string, path: string | RegExp) => seen.filter(s => s.method === method && (typeof path === 'string' ? s.path === path : path.test(s.path))) };
}
const confirm = (page: Page, name: string) => page.getByRole('alertdialog').getByRole('button', { name, exact: true });

test.describe('flag on', () => {
  test.skip(!FLAG_ON, 'needs NEXT_PUBLIC_TRAINER_PORTAL=true');

  test('a new workout: checked first, exercises from the library and typed in, saved once', async ({ page }) => {
    await signIn(page);
    const api = await mockApi(page);
    await page.goto('/trainer/workouts/');
    await expect(page.getByTestId('tr-wo-wpl_1')).toContainText('Strength · 2 exercises · 45 min');
    await page.getByTestId('tr-wo-new').click();
    await expect(page).toHaveURL(/\?new=1$/);
    await page.getByTestId('tr-wo-minutes').fill('9999');
    await page.getByTestId('tr-wo-save').click();
    await expect(page.getByTestId('tr-error')).toContainText('Fix the marked fields first.');
    for (const text of ['Enter a name.', 'Enter 1 to 600 minutes', 'Enter the exercise name.']) await expect(page.getByTestId('tr-wo-editor')).toContainText(text);
    expect(api.calls('POST', '/trainer/plans')).toHaveLength(0);

    await page.getByTestId('tr-wo-name').fill(' Core and shoulders ');
    await page.getByTestId('tr-wo-type').selectOption('functional');
    await page.getByTestId('tr-wo-minutes').fill('30');
    // The library: grouped, searchable, filtered by area. The first pick replaces the empty card.
    await page.getByTestId('tr-wo-add-library').click();
    await expect(page.getByTestId('tr-lib-list')).toContainText('Goblet squat');
    await expect(page.getByTestId('tr-lib-list')).toContainText('3 sets of 30 seconds');
    await page.getByTestId('tr-lib-area').selectOption('shoulders');
    await expect(page.getByTestId('tr-lib-add-ex_squat')).toHaveCount(0);
    await page.getByTestId('tr-lib-area').selectOption('');
    await page.getByTestId('tr-lib-search').fill('zzz');
    await expect(page.getByTestId('tr-lib-none')).toBeVisible();
    await page.getByTestId('tr-lib-search').fill('plank');
    await page.getByTestId('tr-lib-add-ex_plank').click();
    await expect(page.getByTestId('tr-wo-ex-name-0')).toHaveValue('Plank');
    await expect(page.getByTestId('tr-wo-ex-by-0')).toHaveValue('time');
    await expect(page.getByTestId('tr-wo-ex-count-0')).toHaveValue('30');
    await expect(page.getByTestId('tr-wo-ex-1')).toHaveCount(0);
    await page.getByTestId('tr-wo-add-library').click();
    await page.getByTestId('tr-lib-add-ex_press').click();
    await expect(page.getByTestId('tr-wo-ex-sets-1')).toHaveValue('10'); // the library says 12; a saved workout holds at most 10
    await expect(page.getByTestId('tr-wo-ex-name-1')).toHaveAttribute('data-linked', 'true');
    await page.getByTestId('tr-wo-ex-name-1').fill('Arnold press'); // a different name is no longer that library exercise
    await expect(page.getByTestId('tr-wo-ex-name-1')).toHaveAttribute('data-linked', 'false');
    await page.getByTestId('tr-wo-add-own').click();
    await page.getByTestId('tr-wo-ex-name-2').fill('Farmer walk');
    await page.getByTestId('tr-wo-ex-muscle-2').selectOption('full_body');
    await page.getByTestId('tr-wo-ex-by-2').selectOption('time');
    await page.getByTestId('tr-wo-ex-count-2').fill('0');
    await page.getByTestId('tr-wo-save').click();
    await expect(page.getByTestId('tr-wo-ex-2')).toContainText('1 to 7200 seconds.');
    await page.getByTestId('tr-wo-ex-count-2').fill('60');
    await page.getByTestId('tr-wo-ex-sets-2').fill('2');
    await page.getByTestId('tr-wo-ex-up-2').click(); // Farmer walk moves above Arnold press
    await page.getByTestId('tr-wo-save').dblclick();
    await expect(page.getByTestId('tr-notice')).toContainText('The workout was saved.');
    const sent = api.calls('POST', '/trainer/plans');
    expect(sent).toHaveLength(1);
    expect(sent[0].body).toEqual({ name: 'Core and shoulders', activityType: 'functional', estimatedDuration: 30, exercises: [
      { exerciseName: 'Plank', libraryId: 'ex_plank', muscleGroup: 'abs', sets: 3, duration: 30, instructions: 'Keep a straight line.', tracksWeight: false },
      { exerciseName: 'Farmer walk', muscleGroup: 'full_body', sets: 2, duration: 60, tracksWeight: false },
      { exerciseName: 'Arnold press', muscleGroup: 'shoulders', sets: 10, reps: 8, tracksWeight: true },
    ] });
    await expect(page.getByTestId('tr-wo-wpl_2')).toContainText('Core and shoulders');
    expect(api.calls('GET', '/training/exercises')[0].query).toBe('?lang=en');
  });

  test('editing keeps what is stored, a lost answer on a new workout is not sent again, and deleting asks first', async ({ page }) => {
    await signIn(page);
    let drop = false;
    const api = await mockApi(page, world(), (s, route) => (drop && s.method === 'POST' && s.path === '/trainer/plans' ? route.abort() : undefined));
    await page.goto('/trainer/workouts/?id=wpl_1');
    await expect(page.getByTestId('tr-wo-name')).toHaveValue('Leg day');
    await expect(page.getByTestId('tr-wo-ex-muscle-0')).toHaveValue('quadriceps'); // a finer area from the library stays selectable
    await expect(page.getByTestId('tr-wo-ex-by-1')).toHaveValue('time');
    await page.getByTestId('tr-wo-ex-sets-1').fill('3');
    await page.getByTestId('tr-wo-ex-remove-0').click();
    await page.getByTestId('tr-wo-save').click();
    await expect(page.getByTestId('tr-notice')).toContainText('The workout was saved.');
    const put = api.calls('PUT', '/trainer/plans/wpl_1');
    expect(put).toHaveLength(1);
    expect(put[0].body).toEqual({ name: 'Leg day', description: 'Lower body', activityType: 'strength', estimatedDuration: 45, exercises: [{ exerciseName: 'Wall sit', muscleGroup: 'legs', sets: 3, duration: 45, tracksWeight: false }] });

    drop = true;
    await page.getByTestId('tr-wo-new').click();
    await page.getByTestId('tr-wo-name').fill('Quick one');
    await page.getByTestId('tr-wo-ex-name-0').fill('Burpees');
    await page.getByTestId('tr-wo-save').click();
    await expect(page.getByTestId('tr-notice')).toHaveAttribute('data-tone', 'warning');
    await expect(page.getByTestId('tr-workouts')).toBeVisible(); // back on the list: saving again could make a second copy
    expect(api.calls('POST', '/trainer/plans')).toHaveLength(1);

    await page.getByTestId('tr-wo-edit-wpl_1').click();
    await page.getByTestId('tr-wo-delete').click();
    await expect(page.getByRole('alertdialog')).toContainText('already assigned from it stay as they are');
    await confirm(page, 'Delete workout').dblclick();
    await expect(page.getByTestId('tr-notice')).toContainText('The workout was deleted.');
    await expect(page.getByTestId('tr-wo-empty')).toBeVisible();
    expect(api.calls('DELETE', '/trainer/plans/wpl_1')).toHaveLength(1);
    await page.goto('/trainer/workouts/?id=wpl_gone');
    await expect(page.getByTestId('tr-wo-missing')).toBeVisible();
  });

  test('assign a saved workout on chosen days, once; remove one the client has not started', async ({ page }) => {
    await signIn(page);
    const api = await mockApi(page);
    await page.goto('/trainer/clients/?id=rel_1');
    await expect(page.getByTestId('tr-unassign-wkt_next')).toBeVisible();
    await expect(page.getByTestId('tr-unassign-wkt_done')).toHaveCount(0); // completed
    await expect(page.getByTestId('tr-unassign-wkt_own')).toHaveCount(0); // the member's own
    await page.getByTestId('tr-assign-open').click();
    await expect(page.getByTestId('tr-assign-plan')).toHaveValue('wpl_1');
    await page.getByTestId('tr-assign-save').click();
    await expect(page.getByTestId('tr-assign-error')).toContainText('Choose 1 to 12 days.');
    for (const d of Array.from({ length: 13 }, (_, i) => eatDay(i))) await page.getByTestId(`tr-assign-day-${d}`).click();
    await page.getByTestId('tr-assign-save').click();
    await expect(page.getByTestId('tr-assign-error')).toContainText('Choose 1 to 12 days.'); // 13 chosen
    expect(api.calls('POST', '/trainer/clients/rel_1/workouts')).toHaveLength(0);
    for (const d of Array.from({ length: 13 }, (_, i) => eatDay(i))) if (d !== IN5 && d !== TODAY) await page.getByTestId(`tr-assign-day-${d}`).click();
    await expect(page.getByTestId('tr-assign-save')).toHaveText('Assign on 2 days');
    await page.getByTestId('tr-assign-save').dblclick();
    await expect(page.getByTestId('tr-notice')).toContainText('The workout was assigned. Asha is told.');
    const sent = api.calls('POST', '/trainer/clients/rel_1/workouts');
    expect(sent).toHaveLength(1);
    expect(sent[0].body).toEqual({ planId: 'wpl_1', dates: [TODAY, IN5] });

    await page.getByTestId('tr-unassign-wkt_next').click();
    await expect(page.getByRole('alertdialog')).toContainText('before Asha starts it');
    await confirm(page, 'Remove').dblclick();
    await expect(page.getByTestId('tr-notice')).toContainText('The assigned workout was removed.');
    await expect(page.getByTestId('tr-workout-wkt_next')).toHaveCount(0);
    expect(api.calls('DELETE', '/trainer/workouts/wkt_next')).toHaveLength(1);
  });

  test('a workout the client started is not removed, and a lost answer on assigning is not sent again', async ({ page }) => {
    await signIn(page);
    const w = world();
    const api = await mockApi(page, w, (s, route) => (s.method === 'POST' && s.path.endsWith('/workouts') ? route.abort() : undefined));
    await page.goto('/trainer/clients/?id=rel_1');
    await expect(page.getByTestId('tr-unassign-wkt_next')).toBeVisible();
    w.workouts[0].status = 'in_progress'; // the client started it meanwhile
    await page.getByTestId('tr-unassign-wkt_next').click();
    await confirm(page, 'Remove').click();
    await expect(page.getByTestId('tr-notice')).toContainText('already started this workout');
    await expect(page.getByTestId('tr-workout-wkt_next')).toBeVisible();
    await expect(page.getByTestId('tr-unassign-wkt_next')).toHaveCount(0);

    await page.getByTestId('tr-assign-open').click();
    await page.getByTestId(`tr-assign-day-${IN2}`).click();
    await page.getByTestId('tr-assign-save').click();
    await expect(page.getByTestId('tr-notice')).toHaveAttribute('data-tone', 'warning');
    await expect(page.getByTestId('tr-assign-save')).toHaveCount(0); // closed: assigning again could give the client two
    expect(api.calls('POST', '/trainer/clients/rel_1/workouts')).toHaveLength(1);
    await expect(page.locator('a[href^="/trainer/workouts"]').first()).toBeAttached();
  });

  test('with no saved workouts, assigning points to writing one', async ({ page }) => {
    await signIn(page);
    const w = world(); w.plans.length = 0;
    await mockApi(page, w);
    await page.goto('/trainer/clients/?id=rel_1');
    await page.getByTestId('tr-assign-open').click();
    await expect(page.getByTestId('tr-assign-none')).toContainText('You have no workouts yet.');
    await expect(page.getByTestId('tr-assign-save')).toBeDisabled();
  });
});

test.describe('flag off', () => {
  test.skip(FLAG_ON, 'needs NEXT_PUBLIC_TRAINER_PORTAL=false');

  test('the workouts page is closed and asks the server for nothing', async ({ page }) => {
    await signIn(page);
    const api = await mockApi(page);
    for (const path of ['/trainer/workouts/', '/trainer/workouts/?new=1', '/trainer/workouts/?id=wpl_1']) {
      await page.goto(path);
      await page.waitForLoadState('networkidle');
      for (const id of ['tr-workouts', 'tr-wo-editor']) await expect(page.getByTestId(id)).toHaveCount(0);
    }
    expect(api.seen.filter(s => s.path.startsWith('/trainer/') || s.path.startsWith('/training/'))).toHaveLength(0);
  });
});
