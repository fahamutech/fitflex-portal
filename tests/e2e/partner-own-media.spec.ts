import { deflateSync } from 'node:zlib';
import { expect, test, type Page, type Route } from '@playwright/test';

// A partner's own home photo and logo (/owner/brand-media, /vendor/brand-media; flag NEXT_PUBLIC_PARTNER_OWN_MEDIA).
// Mocked API; run with playwright.partner-own-media.config.ts (PARTNER_OWN_MEDIA_FLAG=true | false).

const API = process.env.FITFLEX_API_URL || 'http://localhost:3000';
const FLAG_ON = (process.env.PARTNER_OWN_MEDIA_FLAG ?? 'true') === 'true';

const VENDOR = { id: 'usr_vendor', userType: 'vendor', displayName: 'Rehema' };
const VENDOR_STAFF = { id: 'usr_staff', userType: 'vendor_staff', vendorId: 'usr_vendor', displayName: 'Juma' };
const OWNER = { id: 'owner-1', userType: 'gym_operator', gymId: 'gym-1', email: 'owner@example.com' };

/** A solid-colour PNG of the given size (a real image the browser can decode and measure). */
function png(width: number, height: number): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf: Buffer) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type: string, data: Buffer) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const sum = Buffer.alloc(4); sum.writeUInt32BE(crc(td)); return Buffer.concat([len, td, sum]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head[8] = 8; head[9] = 2; // 8-bit RGB
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, 0x55)]);
  const raw = Buffer.concat(Array.from({ length: height }, () => row));
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const TINY = png(4, 4);
const PHOTO = png(1200, 400);
const LOGO = png(300, 300);

type Seen = { method: string; path: string; search: string; contentType: string; text: string; auth: string };
const item = (kind: 'hero' | 'logo', extra: Record<string, unknown> = {}) => ({
  id: `med_${kind}`, kind, subject: { type: 'vendor', id: 'usr_vendor', name: 'Dar Fitness Gear' }, status: 'live', origin: 'partner', review: { state: 'to_review' }, takedown: null,
  width: 1200, height: 400, focal: { x: 0, y: 0 }, plate: 'light', revision: 1, createdAt: '2026-12-01T00:00:00.000Z',
  files: kind === 'hero' ? { x2: `/partner/media/med_${kind}/file?variant=x2`, x1: `/partner/media/med_${kind}/file?variant=x1` } : { logo256: `/partner/media/med_${kind}/file?variant=logo256`, logo128: `/partner/media/med_${kind}/file?variant=logo128` },
  ...extra,
});

async function signIn(page: Page, user: Record<string, unknown>) {
  await page.addInitScript(u => { localStorage.setItem('token', 'tok'); localStorage.setItem('user', JSON.stringify(u)); }, user);
}

async function mockApi(page: Page, opts: { canEdit?: boolean; hero?: any; logo?: any; heroTakedown?: any; vendorUserType?: string; gyms?: any[]; override?: (seen: Seen, route: Route) => Promise<unknown> | undefined } = {}) {
  const seen: Seen[] = [];
  const state = { hero: opts.hero ?? null, logo: opts.logo ?? null, version: 'v1' };
  await page.route(/^https?:\/\/(?!localhost[:/])/, route => route.abort());
  await page.route(`${API}/**`, async route => {
    const req = route.request();
    const url = new URL(req.url());
    const hit: Seen = { method: req.method(), path: url.pathname, search: url.search, contentType: req.headers()['content-type'] ?? '', text: req.postData() ?? '', auth: req.headers()['authorization'] ?? '' };
    seen.push(hit);
    const custom = opts.override?.(hit, route);
    if (custom) return custom;
    const { method, path } = hit;
    if (path === '/vendor/me') return route.fulfill({ json: { vendorId: 'usr_vendor', businessName: 'Dar Fitness Gear', userType: opts.vendorUserType ?? 'vendor', vendorRole: null, permissions: ['products', 'orders'], approvalStatus: 'approved', accountStatus: 'active', tools: { portal: true } } });
    if (path === '/owner/gyms') return route.fulfill({ json: opts.gyms ?? [{ id: 'gym-1', name: 'Mikocheni Fitness' }] });
    if (path === '/partner/media' && method === 'GET') return route.fulfill({ json: {
      subject: { type: 'vendor', id: 'usr_vendor', name: 'Dar Fitness Gear' }, canEdit: opts.canEdit ?? true,
      hero: { live: state.hero, lastTakedown: state.hero ? null : opts.heroTakedown ?? null }, logo: { live: state.logo, lastTakedown: null },
      confirmation: { version: state.version, status: 'draft_pending_counsel', rights: { en: 'I have the right to use this image.', sw: 'Nina haki ya kutumia picha hii.' }, ownLogo: { en: 'This is my own business logo.', sw: 'Hii ni nembo ya biashara yangu.' } },
    } });
    const upload = method === 'POST' && path.match(/^\/partner\/media\/(hero|logo)$/);
    if (upload) { await new Promise(r => setTimeout(r, 250)); const kind = upload[1] as 'hero' | 'logo'; state[kind] = item(kind, kind === 'logo' && hit.text.includes('dark') ? { plate: 'dark' } : {}); return route.fulfill({ status: 201, json: { item: state[kind] } }); }
    if (/^\/partner\/media\/med_\w+\/file$/.test(path)) return route.fulfill({ contentType: 'image/png', body: LOGO });
    const del = method === 'DELETE' && path.match(/^\/partner\/media\/med_(hero|logo)$/);
    if (del) { const kind = del[1] as 'hero' | 'logo'; const gone = state[kind]; state[kind] = null; return route.fulfill({ json: { item: { ...gone, status: 'removed' } } }); }
    return route.fulfill({ status: 404, json: { error: 'not_found' } });
  });
  return { seen, state, calls: (method: string, path: string) => seen.filter(s => s.method === method && s.path === path) };
}
const field = (text: string, name: string) => new RegExp(`name="${name}"\\r\\n\\r\\n([^\\r]*)`).exec(text)?.[1];

test.describe('flag on', () => {
  test.skip(!FLAG_ON, 'needs NEXT_PUBLIC_PARTNER_OWN_MEDIA=true');

  test('a vendor adds a home photo: a small file is refused, the rights box is needed, one upload is sent', async ({ page }) => {
    await signIn(page, VENDOR);
    const api = await mockApi(page);
    await page.goto('/vendor/brand-media/');
    await expect(page.getByTestId('pom-hero-none')).toHaveText('Using the FitFlex photo');
    await page.getByTestId('pom-hero-change').click();
    await page.getByTestId('pom-hero-file').setInputFiles({ name: 'tiny.png', mimeType: 'image/png', buffer: TINY });
    await expect(page.getByTestId('pom-hero-file-error')).toContainText('too small');
    await page.getByTestId('pom-hero-file').setInputFiles({ name: 'shop.png', mimeType: 'image/png', buffer: PHOTO });
    await expect(page.getByTestId('pom-hero-chosen')).toContainText('1200 × 400');
    await expect(page.getByTestId('pom-hero-save')).toBeDisabled();
    await page.getByTestId('pom-hero-rights').check();
    await page.getByTestId('pom-hero-save').dblclick();
    await expect(page.getByTestId('pom-notice')).toContainText('Your new home photo is live.');
    await expect(page.getByTestId('pom-hero-img')).toBeVisible();
    const sent = api.calls('POST', '/partner/media/hero');
    expect(sent).toHaveLength(1);
    expect(sent[0].contentType).toContain('multipart/form-data');
    expect(field(sent[0].text, 'rightsConfirmed')).toBe('true');
    expect(field(sent[0].text, 'confirmationVersion')).toBe('v1');
    expect(field(sent[0].text, 'focalX')).toBe('0');
    expect(sent[0].text).toContain('filename="shop.png"');
    // The live file is read with the session, never as a public link.
    const file = api.seen.find(s => s.path === '/partner/media/med_hero/file');
    expect(file?.auth).toBe('Bearer tok');
    expect(file?.search).toContain('variant=x1');
  });

  test('a logo needs both confirmations and carries the chosen background', async ({ page }) => {
    await signIn(page, VENDOR);
    const api = await mockApi(page);
    await page.goto('/vendor/brand-media/');
    await page.getByTestId('pom-logo-change').click();
    await page.getByTestId('pom-logo-file').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: LOGO });
    await expect(page.getByTestId('pom-logo-chosen')).toContainText('300 × 300');
    await page.getByTestId('pom-logo-rights').check();
    await expect(page.getByTestId('pom-logo-save')).toBeDisabled();
    await page.getByTestId('pom-logo-own').check();
    await page.getByTestId('pom-logo-form').getByText('Dark', { exact: true }).first().click();
    await page.getByTestId('pom-logo-save').click();
    await expect(page.getByTestId('pom-notice')).toContainText('Your new logo is live.');
    const body = api.calls('POST', '/partner/media/logo')[0].text;
    expect(field(body, 'ownLogoConfirmed')).toBe('true');
    expect(field(body, 'plate')).toBe('dark');
  });

  test('removing a live photo asks first and goes back to the FitFlex photo', async ({ page }) => {
    await signIn(page, VENDOR);
    const api = await mockApi(page, { hero: item('hero') });
    await page.goto('/vendor/brand-media/');
    await expect(page.getByTestId('pom-hero-img')).toBeVisible();
    await expect(page.getByTestId('pom-hero')).toContainText('FitFlex may still review it');
    await page.getByTestId('pom-hero-remove').click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Remove', exact: true }).click();
    await expect(page.getByTestId('pom-notice')).toContainText('Home photo removed.');
    await expect(page.getByTestId('pom-hero-none')).toBeVisible();
    expect(api.calls('DELETE', '/partner/media/med_hero')).toHaveLength(1);
  });

  test('changed wording clears the ticks; a taken-down photo says why; no answer is not resent', async ({ page }) => {
    await signIn(page, VENDOR);
    let mode: 'mismatch' | 'drop' = 'mismatch';
    const api = await mockApi(page, {
      heroTakedown: item('hero', { status: 'taken_down', files: null, takedown: { reason: 'rights', note: 'Stock photo watermark visible.' } }),
      override: (s, route) => (s.method === 'POST' && s.path === '/partner/media/hero' ? (mode === 'mismatch' ? route.fulfill({ status: 400, json: { error: 'confirmation_version_mismatch', current: 'v2' } }) : route.abort('connectionreset')) : undefined),
    });
    await page.goto('/vendor/brand-media/');
    await expect(page.getByTestId('pom-hero-takedown')).toContainText('may not have the right to use it');
    await expect(page.getByTestId('pom-hero-takedown')).toContainText('Stock photo watermark visible.');
    await page.getByTestId('pom-hero-change').click();
    await page.getByTestId('pom-hero-file').setInputFiles({ name: 'shop.png', mimeType: 'image/png', buffer: PHOTO });
    await page.getByTestId('pom-hero-rights').check();
    await page.getByTestId('pom-hero-save').click();
    await expect(page.getByTestId('pom-hero-form')).toContainText('The wording below has changed');
    await expect(page.getByTestId('pom-hero-rights')).not.toBeChecked();
    mode = 'drop';
    await page.getByTestId('pom-hero-rights').check();
    await page.getByTestId('pom-hero-save').click();
    await expect(page.getByTestId('pom-notice')).toContainText('could not confirm the upload');
    expect(api.calls('POST', '/partner/media/hero')).toHaveLength(2);
    await expect(page.getByTestId('pom-hero-form')).toHaveCount(0);
  });

  test('staff the server does not let edit see the photo and logo read-only', async ({ page }) => {
    await signIn(page, VENDOR_STAFF);
    await mockApi(page, { canEdit: false, vendorUserType: 'vendor_staff', hero: item('hero'), logo: item('logo', { origin: 'fitflex' }) });
    await page.goto('/vendor/brand-media/');
    await expect(page.getByTestId('pom-read-only')).toBeVisible();
    await expect(page.getByTestId('pom-hero-img')).toBeVisible();
    await expect(page.getByTestId('pom-logo')).toContainText('Set by FitFlex');
    for (const id of ['pom-hero-change', 'pom-hero-remove', 'pom-logo-change', 'pom-logo-remove']) await expect(page.getByTestId(id)).toHaveCount(0);
  });

  test('a gym owner picks the gym, and the gym travels with every request', async ({ page }) => {
    await signIn(page, OWNER);
    const api = await mockApi(page, { gyms: [{ id: 'gym-1', name: 'Mikocheni Fitness' }, { id: 'gym-2', name: 'Masaki Fitness' }] });
    await page.goto('/owner/brand-media/');
    await expect(page.getByTestId('pom-root')).toBeVisible();
    expect(api.calls('GET', '/partner/media')[0].search).toBe('?gymId=gym-1');
    await page.getByTestId('pom-gym-select').selectOption('gym-2');
    await expect.poll(() => api.calls('GET', '/partner/media').some(s => s.search === '?gymId=gym-2')).toBe(true);
    await page.getByTestId('pom-hero-change').click();
    await page.getByTestId('pom-hero-file').setInputFiles({ name: 'gym.png', mimeType: 'image/png', buffer: PHOTO });
    await page.getByTestId('pom-hero-rights').check();
    await page.getByTestId('pom-hero-save').click();
    await expect(page.getByTestId('pom-notice')).toContainText('live');
    const sent = api.calls('POST', '/partner/media/hero')[0];
    expect(sent.search).toBe('?gymId=gym-2');
    expect(field(sent.text, 'gymId')).toBe('gym-2');
    await expect(page.locator('a[href^="/owner/brand-media"]').first()).toBeAttached();
  });

  test('while the server has partner photos off the page says so', async ({ page }) => {
    await signIn(page, VENDOR);
    await mockApi(page, { override: (s, route) => (s.path === '/partner/media' ? route.fulfill({ status: 404, json: { error: 'feature_disabled' } }) : undefined) });
    await page.goto('/vendor/brand-media/');
    await expect(page.getByTestId('pom-server-off')).toBeVisible();
    await expect(page.getByTestId('pom-root')).toHaveCount(0);
  });
});

test.describe('flag off', () => {
  test.skip(FLAG_ON, 'needs NEXT_PUBLIC_PARTNER_OWN_MEDIA=false');

  test('the vendor page says not available, asks the server nothing and has no link', async ({ page }) => {
    await signIn(page, VENDOR);
    const api = await mockApi(page);
    await page.goto('/vendor/brand-media/');
    await expect(page.getByText('Photo and logo are not available here yet')).toBeVisible();
    await expect(page.locator('a[href^="/vendor/brand-media"]')).toHaveCount(0);
    expect(api.calls('GET', '/partner/media')).toHaveLength(0);
  });

  test('the gym page is off too', async ({ page }) => {
    await signIn(page, OWNER);
    const api = await mockApi(page);
    await page.goto('/owner/brand-media/');
    await expect(page.getByText('Photo and logo are not available here yet')).toBeVisible();
    await expect(page.locator('a[href^="/owner/brand-media"]')).toHaveCount(0);
    expect(api.calls('GET', '/partner/media')).toHaveLength(0);
  });
});
