// Environment banner (Scope C2; config/environment.mjs). Swahili: PLACEHOLDER, not translated. Every Swahili line is the
// English wording behind "[SW pending review]" until a native speaker reviews docs/gym-directory/24-swahili-draft-review.csv.
const SW_PENDING = '[SW pending review] ';

const en = {
  'env.banner': '{env} environment. Not the live FitFlex service. Backend: {api}',
  'env.name.staging': 'Staging',
  'env.name.uat': 'UAT',
  'env.name.test': 'Test',
  'env.name.development': 'Development',
  // Test sign-in links (app/uat-sign-in; UAT, test and development builds only).
  'uatSignIn.title': 'Test sign-in',
  'uatSignIn.checking': 'Checking your sign-in link…',
  'uatSignIn.not_available': 'Sign-in links work only in a test copy of the portal connected to a test backend. Use the normal sign-in.',
  'uatSignIn.missing': 'This link is incomplete. Open the whole link you were sent, or ask for a new one.',
  'uatSignIn.refused': 'This link was already used, has expired, or a newer link replaced it. Each link works once, for 15 minutes. Ask for a new one.',
  'uatSignIn.error': 'Could not reach the test backend. Check the Wi-Fi, then open the link again.',
  'uatSignIn.toLogin': 'Go to sign-in',
} as const;

const sw = Object.fromEntries(Object.entries(en).map(([k, v]) => [k, `${SW_PENDING}${v}`])) as { [K in keyof typeof en]: string };

export const environmentMessages = { en, sw };
