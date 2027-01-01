// Strings for a partner's notification inbox (/owner/notifications, /vendor/notifications; flag
// NEXT_PUBLIC_PARTNER_INBOX). Merged into `messages` in i18n.ts. The messages themselves come from the server.
//
// SWAHILI PLACEHOLDER: no Swahili has been written for these keys. Until a native speaker supplies it, the Swahili
// table below is the English text unchanged (CLAUDE.md, Engineering Rule 11). Replace `sw` key by key.

const en = {
  'pin.nav': 'Notifications',
  'pin.navUnread': '{n} unread notifications',
  'pin.title': 'Notifications',
  'pin.subtitle': 'What happened in your business, newest first.',
  'pin.off.title': 'Notifications are not available here yet',
  'pin.off.body': 'This page has not been switched on for the portal.',
  'pin.loadFailed': 'Your notifications could not be loaded.',
  'pin.retry': 'Try again',
  'pin.empty': 'No notifications yet',
  'pin.emptyHint': 'New orders, check-ins and messages from FitFlex show here.',
  'pin.unread': '{n} unread',
  'pin.allRead': 'All read',
  'pin.markAll': 'Mark all as read',
  'pin.new': 'New',
  'pin.noTitle': 'Notification',
  'pin.open.message': 'Open',
  'pin.open.checkins': 'See check-ins',
  'pin.open.member': 'Open member',
  'pin.open.memberPayments': 'Open member',
  'pin.open.gymTrainers': 'See trainers',
  'pin.open.reviews': 'See reviews',
  'pin.open.parcels': 'See parcels',
  'pin.open.earnings': 'See statements',
  'pin.open.brandMedia': 'Open photo and logo',
  'pin.open.orders': 'See orders',
  'pin.open.customerQuestions': 'See enquiries',
  'pin.open.products': 'See products',
  'pin.open.payments': 'See payouts',
  'pin.open.lowStock': 'See stock',
  'pin.open.sale': 'Open sale',
  'pin.open.refund': 'Open sale',
  'pin.open.owed': 'See who owes',
  'pin.open.customer': 'Open customer',
  'pin.open.purchase': 'Open purchase',
  'pin.open.tax': 'Open tax details',
  'pin.open.merch': 'See promotions',
  'pin.open.merchSale': 'See flash sales',
  'pin.alerts.title': 'Check-in notifications',
  'pin.alerts.on': 'You get a notification each time a member checks in.',
  'pin.alerts.off': 'You do not get a notification when a member checks in.',
  'pin.alerts.failed': 'The choice could not be saved. Try again.',
} as const;

// SWAHILI PLACEHOLDER (see the note at the top): English, pending native-speaker review.
const sw: Record<keyof typeof en, string> = { ...en, 'pin.open.parcels': 'Angalia parcels' };

export const partnerInboxMessages = { en, sw };
