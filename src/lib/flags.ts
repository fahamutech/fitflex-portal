// Build-time feature flags. NEXT_PUBLIC_* values are inlined by Next.js when
// the portal is built, so changing one needs a rebuild. Every flag is off
// unless its variable is exactly "true".

/** Photo hero login layout (design spec photo-hero-screens §12, §13). Default off. */
export const PHOTO_HERO_UI = process.env.NEXT_PUBLIC_PHOTO_HERO_UI === 'true';

/** Admin "App photos" screen and its nav item (design spec photo-hero-screens §36; plan slice 5). Default off. */
export const HERO_IMAGES_ADMIN = process.env.NEXT_PUBLIC_HERO_IMAGES_ADMIN === 'true';

/**
 * The login photo panel reads the `portalLogin` slot from GET /app/hero-images at runtime (plan slice 5).
 * Only has an effect when the photo panel itself is on (NEXT_PUBLIC_PHOTO_HERO_UI). Default off.
 */
export const HERO_IMAGES_REMOTE = process.env.NEXT_PUBLIC_HERO_IMAGES_REMOTE === 'true';

/**
 * Marathon & Running Events module, slice 2 (design spec events-s2-organizer-and-discovery §3, §13): the
 * organizer area (/organizer/*), the admin moderation queue (/admin/events) and their nav items and login link.
 * Off, those pages render the "not available yet" state. The server has its own EVENTS_MODULE flag. Default off.
 */
export const EVENTS_MODULE = process.env.NEXT_PUBLIC_EVENTS_MODULE === 'true';

/**
 * Partner photos (design spec photo-hero-screens §43, §44.5; backend functions#277): the admin "Partner photos"
 * queue (/admin/partner-media) and its nav item, and the "Home photo and logo" row action and dialog on the gyms,
 * trainers and vendors pages. Off, the nav item and row actions are absent and the page is the not-found page.
 * The server has its own PARTNER_MEDIA flag. Default off.
 */
export const PARTNER_MEDIA_ADMIN = process.env.NEXT_PUBLIC_PARTNER_MEDIA_ADMIN === 'true';

/**
 * Public gym page opened from a gym's QR code (/g/?q=...; backend POST /public/gyms/resolve, functions#281):
 * read-only profile, no sign-in. Off, the page shows the not-found state and makes no request. The server has its
 * own WEB_GYM_PROFILE flag. Default off.
 */
export const WEB_GYM_PROFILE = process.env.NEXT_PUBLIC_WEB_GYM_PROFILE === 'true';

/**
 * "Payment QR" on the admin gyms page: staff link the payment QR a gym already has, so members can check in with it in the
 * app. Off, the row action is absent and no request is made. The server has its own GYM_PAYMENT_QR flag. Default off.
 */
export const GYM_PAYMENT_QR = process.env.NEXT_PUBLIC_GYM_PAYMENT_QR === 'true';

/**
 * Shop orders collected at a gym: "Parcels" for the gym's owner and front desk (/owner/parcels), and a notice's button that
 * leads there. Off, the nav item is absent and the page is the not-found page (no request). A buyer's code and "the gym
 * confirms" on a seller's order show only when the server sends them (GYM_PARCELS there). Default off.
 */
export const GYM_PARCELS = process.env.NEXT_PUBLIC_GYM_PARCELS === 'true';

/**
 * "Gym plan payouts" for FitFlex staff (/admin/gym-plan-statements): what each gym is owed for its own plans sold in the app,
 * week by week. Off, the nav item is absent and the page is the not-found page (no request). The server has its own
 * GYM_PLAN_STATEMENTS. Default off.
 */
export const GYM_PLAN_STATEMENTS = process.env.NEXT_PUBLIC_GYM_PLAN_STATEMENTS === 'true';

/**
 * Browser gym check-in from the gym's QR code (/g/signin, /g/confirm, /g/done; backend functions#284): the "Visit this
 * gym" button on the public gym page starts PIN sign-in, a preview and an explicit confirmation. Off, the button stays
 * disabled, the three routes show the not-available state and no request is made. The server has its own
 * WEB_QR_CHECKIN flag. Default off.
 */
export const WEB_QR_CHECKIN = process.env.NEXT_PUBLIC_WEB_QR_CHECKIN === 'true';

/**
 * Member web portal, slice 1 (/m, /m/signin, /m/pass, /m/check-in; design canvas page "06 Member portal"): members sign
 * in with their phone or email and app PIN, see Today, buy, renew or move up a FitFlex Pass by mobile money, and show
 * their rotating check-in QR. Off, every /m page shows the "not available yet" state and makes no request. Uses the
 * server's existing V2_PIN_LOGIN and mobile-money flags; no new server flag. Default off.
 */
export const MEMBER_PORTAL = process.env.NEXT_PUBLIC_MEMBER_PORTAL === 'true';

/**
 * Where someone new registers: the FitFlex web app, on the page that asks who they are (member, gym owner, trainer, vendor
 * or gym staff); sign-up by Google, mobile number or email comes next. With `memberOnly` that question is skipped: someone
 * who came to organize events or claim a gym registers as a member first. The portal itself creates no accounts. `lang`
 * opens the web app in the language of the page they came from.
 *
 * Its own address, not NEXT_PUBLIC_APP_URL: invitation links keep fitflex-af-app.web.app, the address the Android app opens
 * by itself (AndroidManifest.xml). Both addresses show the same web app.
 */
export const createAccountUrl = (lang: string, { memberOnly = false } = {}) =>
  `${process.env.NEXT_PUBLIC_WEB_APP_URL || 'https://app.fitflex.africa'}/?lang=${lang === 'sw' ? 'sw' : 'en'}#${memberOnly ? '/auth/signup' : '/role'}`;

/** Where a company asks for FitFlex for its staff: the form on the website. FitFlex then opens the company's HR account. */
export const companyRequestUrl = (lang: string) => `https://www.fitflex.africa/${lang === 'sw' ? 'sw/' : ''}business/#talk`;

/**
 * Custom gym passes & flexible membership (backend functions#355): the owner page /owner/memberships ("Membership & Pass
 * Management") and its nav item, and the invite landing page /gym-pass/. Off, the nav item is absent, both pages show the
 * "not available yet" state and make no request. The server has its own GYM_CUSTOM_PASSES flag (every route answers
 * 404 feature_disabled while it is off). Default off.
 */
export const GYM_CUSTOM_PASSES = process.env.NEXT_PUBLIC_GYM_CUSTOM_PASSES === 'true';

/**
 * Commercial Management Centre (partner plans P2; backend fitflex-functions docs/partner-commercial-api.md): the admin
 * page /admin/commercial, its nav item and the three commercial permissions on the Portal Users page. Off, the nav
 * item and the permissions are absent and the page is the not-found page (no request). The server has its own
 * PARTNER_PLANS + PARTNER_COMMERCIAL flags. The module never charges or restricts a partner. Default off.
 */
export const PARTNER_COMMERCIAL_ADMIN = process.env.NEXT_PUBLIC_PARTNER_COMMERCIAL === 'true';

/**
 * Revenue section of the Commercial Management Centre (partner billing P4; backend fitflex-functions
 * docs/partner-billing-api.md): charges, TEST invoices, payment notices, subscriptions, credits, approvals, reports, and
 * the six finance permissions on the Portal Users page. Needs the commercial centre flag too. Off, the section and the
 * permissions are absent and no billing request is made. The server has its own PARTNER_BILLING switches. Every record
 * is a test record: nothing here charges a partner or restricts one. Default off.
 */
export const PARTNER_BILLING_ADMIN = PARTNER_COMMERCIAL_ADMIN && process.env.NEXT_PUBLIC_PARTNER_BILLING === 'true';

/**
 * Add-ons inside the Revenue section (partner add-ons P4b; backend fitflex-functions docs/partner-addons-api.md): the
 * add-on catalogue, versions and prices, add-ons held by partners, orders and grants. Needs the Revenue flag too. Off,
 * the tab is absent and no add-on request is made. The server has its own PARTNER_ADDONS switch. Every record is a
 * test record; an add-on can only add to what a partner is entitled to. Default off.
 */
export const PARTNER_ADDONS_ADMIN = PARTNER_BILLING_ADMIN && process.env.NEXT_PUBLIC_PARTNER_ADDONS === 'true';
/** P4c Usage Management Centre (Revenue → Usage). Off unless the build sets it; the server switch PARTNER_USAGE must also be on. Test data only. */
export const PARTNER_USAGE_ADMIN = PARTNER_BILLING_ADMIN && process.env.NEXT_PUBLIC_PARTNER_USAGE === 'true';
/** P5a Cost and Margin (Revenue → Cost and margin). Off unless the build sets it; the server switch PARTNER_USAGE_COSTS must also be on. Test data only. */
export const PARTNER_COSTS_ADMIN = PARTNER_USAGE_ADMIN && process.env.NEXT_PUBLIC_PARTNER_COSTS === 'true';
/** P5b Commercial Intelligence (Revenue → Intelligence: metrics, segments, simulators, draft simulation plans, provider validation,
 * accounting, exports, observation runs, retention, capture monitoring). Off unless the build sets it; the server switches
 * PARTNER_USAGE_OBSERVATION / PARTNER_USAGE_RETENTION must also be on. Test data only; production observation is not authorised. */
export const PARTNER_INTELLIGENCE_ADMIN = PARTNER_USAGE_ADMIN && process.env.NEXT_PUBLIC_PARTNER_INTELLIGENCE === 'true';
/** P5b finance-only billing-account lookup (BL-50) for the partner_billing_lookup scope. Off unless the build sets it; the server
 * switch PARTNER_BILLING_LOOKUP must also be on. */
export const PARTNER_BILLING_LOOKUP_ADMIN = PARTNER_BILLING_ADMIN && process.env.NEXT_PUBLIC_PARTNER_BILLING_LOOKUP === 'true';

/**
 * Owner members page (Partner Portal parity, slice 1): /owner/members and its nav item. The gym's member list with
 * search and filters, a member's record (plan, visits, payments) and the desk actions the app has: check in, renew,
 * edit, pause. Off, the nav item is absent and the page shows "not available yet" and makes no request. It only calls
 * routes the app already uses (GET/POST/PATCH /owner/members…); the server decides what each person may do. Default off.
 * The same flag opens, on Manage gym (/owner/manage): the gym selector for owners of several gyms, and for the owner
 * only, editing or removing a staff member and removing a trainer.
 */
export const OWNER_MEMBERS = process.env.NEXT_PUBLIC_OWNER_MEMBERS === 'true';

/**
 * Vendor workspace on the web (Partner Portal parity, slice 2): the vendor pages that used to say "use the FitFlex
 * app". Slice 2a: Customer enquiries (/vendor/enquiries), Staff (/vendor/staff) and, on Products, pause / put back on
 * sale, duplicate and delete. Slice 2b: Shop profile (/vendor/profile): details, logo and banner, where you sell,
 * payout account text and publish. Slice 2c: add and edit a product (/vendor/products/edit). Off, the nav items and the row actions are absent, both pages show "not available yet"
 * and make no request, and the "Manage staff in the FitFlex app" note stays. Only routes the app already calls; the
 * server decides what each person may do. Default off.
 */
export const VENDOR_WORKSPACE = process.env.NEXT_PUBLIC_VENDOR_WORKSPACE === 'true';

/**
 * Verification centre on the web (Partner Portal parity, slice 3a): /owner/verification for gym owners and
 * /vendor/verification for vendor business owners. The partner's own verification record: business details, the
 * named person, documents, payout accounts, partner agreements, and submit / withdraw. Off, the nav items are absent
 * and both pages show "not available yet" and make no request. Only the /me/kyc routes the app already calls; the
 * server decides what may be changed and when. Default off.
 */
export const PARTNER_VERIFICATION = process.env.NEXT_PUBLIC_PARTNER_VERIFICATION === 'true';

/**
 * A partner's own home photo and logo on the web (Partner Portal parity, slice 3b): /owner/brand-media (gym owner and
 * staff, per gym) and /vendor/brand-media. See what is live, replace it, remove it. Off, the nav items are absent and
 * both pages show "not available yet" and make no request. Only the /partner/media routes the app already calls; the
 * server (flag PARTNER_MEDIA) decides who may edit. Default off.
 */
export const PARTNER_OWN_MEDIA = process.env.NEXT_PUBLIC_PARTNER_OWN_MEDIA === 'true';

/**
 * A partner's notification inbox on the web (Partner Portal parity, slice 3c): /owner/notifications (gym owner and
 * staff, with the check-in notification switch) and /vendor/notifications. The same messages the app shows under the
 * bell, each with a button to the portal page it is about when there is one, and an unread count in the menu. Off,
 * the nav items are absent, both pages show "not available yet" and nothing is requested. Only the /me/notifications
 * and /me/communication-preferences routes the app already calls. Default off.
 */
export const PARTNER_INBOX = process.env.NEXT_PUBLIC_PARTNER_INBOX === 'true';

/**
 * A partner's own account on the web (Partner Portal parity, slice 3d): /owner/account (gym owner and staff) and
 * /vendor/account. Name and contact number; the verified mobile numbers and emails they sign in with: prove one, add
 * the other kind, replace one (their PIN, then a code sent to the new value); and the Help link. Off, the nav items
 * are absent and both pages show "not available yet" and make no request. Only routes the app already calls
 * (/me, /me/profile, /me/identifiers…); the server's Identity V2 flags decide what is offered. Default off.
 */
export const PARTNER_ACCOUNT = process.env.NEXT_PUBLIC_PARTNER_ACCOUNT === 'true';

/**
 * Trainer workspace on the web (Partner Portal parity, slice 4; owner decision 2026-12-03): a trainer who already has
 * a FitFlex trainer profile may sign in to the portal and gets the /trainer area. Slice 4A part 1: dashboard,
 * professional profile and weekly hours. Off, the sign-in page refuses a trainer as before, no trainer persona is
 * offered and /trainer shows "not available yet". Only routes the app already calls (/trainer/me, PUT /trainer/me…).
 * Default off.
 */
export const TRAINER_PORTAL = process.env.NEXT_PUBLIC_TRAINER_PORTAL === 'true';

/**
 * Buying a trainer pass or a gym member plan from the trainer workspace, and paying a trainer pass by mobile money
 * (AzamPay) there. Needs TRAINER_PORTAL. Kept apart from it so the workspace can be switched on without web payments.
 * The server decides what can be paid (its AZAMPAY_TRAINER_PRODUCTS switch); this only shows the buttons. Default off.
 */
export const TRAINER_PAY = TRAINER_PORTAL && process.env.NEXT_PUBLIC_TRAINER_PAY === 'true';

/**
 * Registering as a trainer from the portal (/trainer/register): prove a mobile number or email with a code, choose a
 * four-digit PIN, accept the partner agreement and fill in the profile. Needs TRAINER_PORTAL. Only routes the app
 * already calls (/auth/register/*, /me/terms, /trainer/register); the server needs its PIN sign-in on. Default off.
 */
export const TRAINER_REGISTRATION = TRAINER_PORTAL && process.env.NEXT_PUBLIC_TRAINER_REGISTRATION === 'true';

/**
 * Gym directory for FitFlex staff (Phase 2, /admin/gym-directory): create, correct, publish and tidy up listings of gyms
 * that are not partners. Off, the menu item and the permission are absent and the page is the not-found page. The server's
 * GYM_DIRECTORY decides whether it works. Members see nothing either way. Default off.
 */
export const GYM_DIRECTORY = process.env.NEXT_PUBLIC_GYM_DIRECTORY === 'true';

/**
 * Owner claims on directory listings (gym directory Phase 4): /owner/claim-gym for gym owners and /admin/gym-claims for
 * directory supervisors. Off, both are the not-found page and neither menu item exists. The server's GYM_CLAIMS decides
 * whether they work. Default off.
 */
export const GYM_CLAIMS = process.env.NEXT_PUBLIC_GYM_CLAIMS === 'true';

/**
 * A claimed listing becomes a partner gym (gym directory Phase 5): /admin/gym-activation for staff who manage partner gyms.
 * Off, it is the not-found page and has no menu item. The server's GYM_ACTIVATION decides whether it works. Default off.
 */
export const GYM_ACTIVATION = process.env.NEXT_PUBLIC_GYM_ACTIVATION === 'true';

/**
 * What members say about listed gyms (gym directory Phase 6): the "From members" part of /admin/gym-directory. Off, the part is
 * absent and nothing is asked of the server. The server's GYM_DEMAND decides whether it works. Default off.
 */
export const GYM_DEMAND = process.env.NEXT_PUBLIC_GYM_DEMAND === 'true';

/**
 * Every FitFlex Pass opens every gym level: the part of Settings where each pass's total is set (components/pass-all-gyms-editor).
 * Off, the part is absent unless a pass already has a total. The server's PASS_ALL_GYMS decides whether it works; what members
 * and gyms are shown follows the server's answers, not this flag. Default off.
 */
export const PASS_ALL_GYMS = process.env.NEXT_PUBLIC_PASS_ALL_GYMS === 'true';

/**
 * Many gyms from one file (gym directory Phase 8): the "Add from a file" part of /admin/gym-directory, for supervisors. Off, the
 * part is absent and nothing is asked of the server. The server's GYM_IMPORT decides whether it works. Default off.
 */
export const GYM_IMPORT = process.env.NEXT_PUBLIC_GYM_IMPORT === 'true';

/**
 * FitFlex Rewards · M6b: the redemption case queue for FitFlex staff (/admin/loyalty-cases): partner correction requests,
 * member disputes, assignment, notes, information requests, escalation, decisions and appeals. Off, the nav item and the
 * `loyalty` / `loyalty_redemption_admin` choices on Users are absent and the page is the not-found page (no request). The
 * server (LOYALTY + LOYALTY_REDEMPTION_CORRECTIONS) decides everything; deciding needs `loyalty_redemption_admin` on the
 * person's record at that moment. Default off.
 */
export const LOYALTY_REDEMPTION_CASES = process.env.NEXT_PUBLIC_LOYALTY_REDEMPTION_CASES === 'true';

/**
 * FitFlex Rewards · M6e: giving rewards from the partner portal (/owner/rewards): check a member's reward code or QR,
 * confirm, record "unavailable", recent redemptions, mistaken-confirmation reports and the gym's reward cases. It also adds
 * "Give rewards to members" (`loyalty_redeem`) to the owner's staff permissions. Off, the menu item and the permission
 * choice are absent and the page is the not-found page (no request). The server (LOYALTY + LOYALTY_REDEEM, and
 * LOYALTY_REDEMPTION_CORRECTIONS for cases) and each person's permission at the gym decide everything; this switch
 * cannot turn anything on. Default off.
 */
export const LOYALTY_PARTNER_REDEMPTION = process.env.NEXT_PUBLIC_LOYALTY_PARTNER_REDEMPTION === 'true';

/**
 * P5c Provider payments (Revenue → Provider payments): AzamPay SANDBOX partner invoice payments, held cases and the figures.
 * Needs the Revenue flag too. Off, the tab is absent and no provider request is made. The server has its own
 * PARTNER_BILLING_PROVIDER_ADMIN switch. TEST data only; nothing here takes or refunds money. Default off.
 */
export const PARTNER_PROVIDER_PAYMENTS_ADMIN = PARTNER_BILLING_ADMIN && process.env.NEXT_PUBLIC_PARTNER_PROVIDER_PAYMENTS === 'true';

/**
 * FitFlex Rewards · M7-2: the partner campaign builder (/owner/campaigns): dashboard, first-campaign guide, step-by-step
 * builder (objective, examples, audience, welcome stamps, reward, rewards and dates, cost planner, bilingual preview),
 * draft recovery, manager-to-owner handover, owner submission, approval tracking and campaign notices. Off, the nav item
 * is absent and the page is the not-found page (no request). The server (LOYALTY + LOYALTY_CAMPAIGNS) decides everything;
 * owners and staff with `loyalty_manage` only. Default off.
 */
export const LOYALTY_CAMPAIGNS = process.env.NEXT_PUBLIC_LOYALTY_CAMPAIGNS === 'true';

/**
 * Partner monetisation P6: the partner's "Plans & billing" centre (gym owner, trainer, vendor; staff see what their workplace's
 * plan allows, nothing about money). The server switch PARTNER_COMMERCIAL_CENTRE decides on every call; this only shows the entry.
 * TEST data only: nothing here charges anyone. Default off.
 */
export const PARTNER_COMMERCIAL_CENTRE = process.env.NEXT_PUBLIC_PARTNER_COMMERCIAL_CENTRE === 'true';

/**
 * Flexi · AI Assistant Management for FitFlex staff (AI-2C): knowledge library, review, translation, product register,
 * knowledge simulation and readiness, at /admin/assistant-knowledge. A build without NEXT_PUBLIC_AI_KNOWLEDGE_ADMIN=true
 * has no menu entry, the page is the not-found page and no request is made. The server (AI_KNOWLEDGE_ADMIN) decides
 * everything, and each person needs a knowledge permission stored on their account. This is NOT the customer
 * assistant and switches nothing on for customers. Default off.
 */
export const AI_KNOWLEDGE_ADMIN = process.env.NEXT_PUBLIC_AI_KNOWLEDGE_ADMIN === 'true';

/**
 * Growth & Acquisition (initiative IOS): the admin page /admin/growth, its nav item and the `growth` permission on the
 * Portal Users page. The acquisition funnel from www.fitflex.africa/join, campaign and partner tables, and the app
 * distribution links (Google Play, TestFlight, App Store) with their change history. Off, the nav item and the
 * permission are absent and the page is the not-found page (no request). The server has its own ACQUISITION_GATEWAY
 * switch (every admin route answers 404 feature_disabled while it is off). Nothing here publishes anything by itself:
 * a link changes only when an admin saves it. Default off.
 */
export const ACQUISITION_GATEWAY = process.env.NEXT_PUBLIC_ACQUISITION_GATEWAY === 'true';
