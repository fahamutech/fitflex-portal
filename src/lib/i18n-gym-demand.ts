// What members say about listed gyms (flag NEXT_PUBLIC_GYM_DEMAND; gym directory Phase 6).
// `shared`: what a gym's owner reads too, in both languages. `en`: FitFlex staff only; its Swahili is a PLACEHOLDER, as in
// i18n-gym-directory.ts.

const SW_PENDING = '[SW pending review] ';

const sharedEn = {
  'gm.interest.fitflex_pass': 'FitFlex Pass',
  'gm.interest.gym_plans': 'The gym’s own plans',
  'gm.interest.classes': 'Classes',
  'gm.interest.personal_training': 'Personal training',
  'gm.interest.corporate_wellness': 'Company wellness',
  'gm.own': 'Members who want this gym on FitFlex',
  'gm.own.count': '{n} members have asked for it.',
  'gm.own.few': 'Fewer than {min} members have asked so far. You will see the number when {min} have asked.',
  'gm.own.wants': 'What they want',
  'gm.own.private': 'We never show you who asked.',
  'gm.people.open': 'See who asked for {name}',
  'gm.people.title': 'Who asked for {name}',
  'gm.people.about': 'Names are for FitFlex staff only. Do not pass them on to the gym. Each time this list is opened, it is recorded.',
  'gm.people.none': 'Nobody is asking for this gym now',
  'gm.people.noName': 'No name',
  'gm.people.asked': 'Asked on {date}',
  'gm.people.notify': 'Wants to know when it opens',
} as const;
const sharedSw: { [K in keyof typeof sharedEn]: string } = {
  'gm.interest.fitflex_pass': 'FitFlex Pass',
  'gm.interest.gym_plans': 'Plans za gym yenyewe',
  'gm.interest.classes': 'Classes',
  'gm.interest.personal_training': 'Personal training',
  'gm.interest.corporate_wellness': 'Mazoezi kwa kampuni',
  'gm.own': 'Wanachama wanaotaka gym hii iwe FitFlex',
  'gm.own.count': 'Wanachama {n} wameiomba.',
  'gm.own.few': 'Walioiomba bado hawajafika {min}. Utaona idadi wakifika {min}.',
  'gm.own.wants': 'Wanachotaka',
  'gm.own.private': 'Hatuonyeshi majina ya walioomba.',
  'gm.people.open': 'Ona walioomba {name}',
  'gm.people.title': 'Walioomba {name}',
  'gm.people.about': 'Majina ni kwa staff wa FitFlex tu. Usiyatume kwa gym. Kila list hii ikifunguliwa, tunaweka kumbukumbu.',
  'gm.people.none': 'Hakuna anayeomba gym hii kwa sasa',
  'gm.people.noName': 'Hana jina',
  'gm.people.asked': 'Aliomba {date}',
  'gm.people.notify': 'Anataka kujua ikifunguliwa',
};

const en = {
  'gd.section.members': 'From members',
  'gm.off': 'Member requests and reports are not switched on.',
  'gm.wanted': 'Gyms members want',
  'gm.wanted.about': 'How many members asked for each listed gym. Open the number to see who asked.',
  'gm.wanted.total': '{requests} requests for {gyms} gyms',
  'gm.wanted.none': 'No requests yet',
  'gm.col.gym': 'Gym',
  'gm.col.requests': 'Members asking',
  'gm.col.know': 'Want to know when it opens',
  'gm.col.interests': 'Interested in',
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

export const gymDemandMessages = { en: { ...sharedEn, ...en }, sw: { ...sharedSw, ...sw } };
