// Strings for a partner's own Account page (/owner/account, /vendor/account; flag NEXT_PUBLIC_PARTNER_ACCOUNT).
// Merged into `messages` in i18n.ts.
//
// SWAHILI PLACEHOLDER: no Swahili has been written for these keys. Until a native speaker supplies it, the Swahili
// table below is the English text unchanged (CLAUDE.md, Engineering Rule 11). Replace `sw` key by key.

const en = {
  'pa.nav': 'My account',
  'pa.title': 'My account',
  'pa.subtitle': 'Your own details, and the mobile number and email you sign in with.',
  'pa.off.title': 'Account details are not available here yet',
  'pa.off.body': 'This page has not been switched on for the portal.',
  'pa.loadFailed': 'Your details could not be loaded.',
  'pa.retry': 'Try again',

  'pa.details': 'Your details',
  'pa.name': 'Name',
  'pa.phone': 'Contact number',
  'pa.phoneHint': 'Shown on your profile. The numbers you sign in with are below.',
  'pa.nameRequired': 'Enter your name.',
  'pa.save': 'Save details',
  'pa.saved': 'Your details were saved.',

  'pa.contacts': 'Mobile number and email',
  'pa.contactsIntro': 'You sign in with a verified mobile number or email. Keep both so you are never locked out.',
  'pa.contactsOff': 'Changing your mobile number or email is not switched on yet.',
  'pa.type.phone': 'Mobile number',
  'pa.type.email': 'Email',
  'pa.verified': 'Verified',
  'pa.notVerified': 'Not verified',
  'pa.verify': 'Verify',
  'pa.change': 'Change',
  'pa.add.phone': 'Add a mobile number',
  'pa.add.email': 'Add an email',
  'pa.second.phone': 'Add a mobile number too, so you can still sign in if you lose access to your email.',
  'pa.second.email': 'Add an email too, so you can still sign in if you lose your number.',
  'pa.emailNotYet': 'Codes cannot be sent by email yet.',
  'pa.smsNotYet': 'Codes cannot be sent by SMS yet.',

  'pa.verify.title.phone': 'Verify a mobile number',
  'pa.verify.title.email': 'Verify an email',
  'pa.verify.body': 'We send a code to it. Enter the code to prove it is yours.',
  'pa.value.phone': 'Mobile number',
  'pa.value.email': 'Email',
  'pa.send': 'Send code',
  'pa.sentTo': 'We sent a code to {value}.',
  'pa.code': 'Code',
  'pa.confirm': 'Confirm',
  'pa.resend': 'Send again',
  'pa.resendIn': 'Send again in {n} s',
  'pa.verified.done': '{value} is verified.',

  'pa.change.title.phone': 'Change your mobile number',
  'pa.change.title.email': 'Change your email',
  'pa.change.body': 'It replaces {current}. The old one stops signing in at once and is told about the change.',
  'pa.change.new.phone': 'New mobile number',
  'pa.change.new.email': 'New email',
  'pa.change.pin': 'Your PIN',
  'pa.change.pinHint': 'The 4-digit PIN you sign in with. A wrong PIN counts toward the sign-in lockout.',
  'pa.change.done': 'You now sign in with {value}.',

  'pa.err.generic': 'That did not work. Try again.',
  'pa.err.network': 'No connection. Check the internet and try again.',
  'pa.err.fill': 'Fill in every field.',
  'pa.err.pinFormat': 'Your PIN is 4 digits.',
  'pa.err.code_required': 'Enter the code.',
  'pa.err.code_incorrect': 'That code is not right. Tries left: {n}.',
  'pa.err.code_attempts_exceeded': 'Too many wrong tries. Send a new code.',
  'pa.err.code_not_found_or_expired': 'That code has expired. Send a new one.',
  'pa.err.code_rate_limited': 'Too many codes for today. Try again tomorrow.',
  'pa.err.code_resend_too_soon': 'Wait a moment before sending another code.',
  'pa.err.code_not_sent': 'The code could not be sent. Try again later.',
  'pa.err.sms_not_configured': 'The code could not be sent. Try again later.',
  'pa.err.email_not_configured': 'The code could not be sent. Try again later.',
  'pa.err.identifier_in_use': 'Someone else already signs in with this.',
  'pa.err.identifier_unchanged': 'That is the one you already use.',
  'pa.err.nothing_to_change': 'You have none of this kind yet. Add one instead.',
  'pa.err.one_phone_or_email_required': 'Enter a valid mobile number or email.',
  'pa.err.pin_incorrect': 'That PIN is not right.',
  'pa.err.invalid_credentials': 'That PIN is not right.',
  'pa.err.pin_not_configured': 'PINs are not switched on yet.',
  'pa.err.too_many_attempts': 'Too many wrong tries. Try again in {n} minutes.',
  'pa.err.pin_reset_required': 'Your PIN is locked. Reset it in the FitFlex app.',
  'pa.err.pin_not_set': 'You have no PIN yet. Set one up in the FitFlex app.',
  'pa.err.invalid_field': 'One of the values was not accepted. Check it and try again.',

  'pa.help': 'Help',
  'pa.helpBody': 'Chat with FitFlex support on WhatsApp.',
  'pa.helpOpen': 'Open WhatsApp',
} as const;

// SWAHILI PLACEHOLDER (see the note at the top): English, pending native-speaker review.
const sw: Record<keyof typeof en, string> = { ...en };

export const partnerAccountMessages = { en, sw };
