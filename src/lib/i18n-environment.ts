// Environment banner (Scope C2; config/environment.mjs). Swahili: PLACEHOLDER, not translated. Every Swahili line is the
// English wording behind "[SW pending review]" until a native speaker reviews docs/gym-directory/24-swahili-draft-review.csv.
const SW_PENDING = '[SW pending review] ';

const en = {
  'env.banner': '{env} environment. Not the live FitFlex service. Backend: {api}',
  'env.name.staging': 'Staging',
  'env.name.uat': 'UAT',
  'env.name.test': 'Test',
  'env.name.development': 'Development',
} as const;

const sw = Object.fromEntries(Object.entries(en).map(([k, v]) => [k, `${SW_PENDING}${v}`])) as { [K in keyof typeof en]: string };

export const environmentMessages = { en, sw };
