// What members say about listed gyms, for FitFlex staff (flag NEXT_PUBLIC_GYM_DEMAND; gym directory Phase 6).
// Swahili: PLACEHOLDER, as in i18n-gym-directory.ts.

const SW_PENDING = '[SW pending review] ';

const en = {
  'gd.section.members': 'From members',
  'gm.off': 'Member requests and reports are not switched on.',
  'gm.wanted': 'Gyms members want',
  'gm.wanted.about': 'How many members asked for each listed gym. Numbers only: nobody sees who asked.',
  'gm.wanted.total': '{requests} requests for {gyms} gyms',
  'gm.wanted.none': 'No requests yet',
  'gm.col.gym': 'Gym',
  'gm.col.requests': 'Members asking',
  'gm.col.know': 'Want to know when it opens',
  'gm.col.interests': 'Interested in',
  'gm.interest.fitflex_pass': 'FitFlex Pass',
  'gm.interest.gym_plans': 'The gym’s own plans',
  'gm.interest.classes': 'Classes',
  'gm.interest.personal_training': 'Personal training',
  'gm.interest.corporate_wellness': 'Company wellness',
  'gm.claimed': 'Has an owner',
  'gm.stage.setup': 'Being set up',
  'gm.stage.live': 'Open on FitFlex',
  'gm.stage.paused': 'Paused',
  'gm.reports': 'Reported by members',
  'gm.reports.about': 'A report changes nothing by itself. Correct the listing first, then close the report.',
  'gm.reports.none': 'No reports here',
  'gm.status.open': 'Open',
  'gm.status.done': 'Corrected',
  'gm.status.dismissed': 'Nothing to change',
  'gm.kind.wrong_details': 'Wrong details',
  'gm.kind.closed': 'It is closed',
  'gm.kind.moved': 'It has moved',
  'gm.kind.duplicate': 'Listed twice',
  'gm.kind.other': 'Something else',
  'gm.note': 'Note (optional)',
  'gm.closed': 'Report closed',
  'gm.closedBy': 'Closed by {who}, {when}',
  'gm.err.report_closed': 'Someone already closed this report.',
} as const;
const sw = Object.fromEntries(Object.entries(en).map(([k, v]) => [k, `${SW_PENDING}${v}`])) as { [K in keyof typeof en]: string };

export const gymDemandMessages = { en, sw };
