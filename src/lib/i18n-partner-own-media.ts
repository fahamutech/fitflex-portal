// Strings for a partner's own "Home photo and logo" page (/owner/brand-media, /vendor/brand-media; flag
// NEXT_PUBLIC_PARTNER_OWN_MEDIA). Merged into `messages` in i18n.ts. File rules, plate names, takedown reasons and
// upload refusals reuse the existing `partnerMedia.*` strings.
//
// SWAHILI PLACEHOLDER: no Swahili has been written for these keys. Until a native speaker supplies it, the Swahili
// table below is the English text unchanged (CLAUDE.md, Engineering Rule 11). Replace `sw` key by key.
// The confirmation wording comes from the server in both languages and is a draft pending counsel.

const en = {
  'pom.nav': 'Photo and logo',
  'pom.title': 'Home photo and logo',
  'pom.subtitle': 'The photo and logo shown at the top of your own home screen in FitFlex.',
  'pom.off.title': 'Photo and logo are not available here yet',
  'pom.off.body': 'This page has not been switched on for the portal.',
  'pom.serverOff': 'Photos and logos are not switched on yet.',
  'pom.loadFailed': 'Your photo and logo could not be loaded.',
  'pom.retry': 'Try again',
  'pom.gym': 'Gym',
  'pom.readOnly': 'You can see the photo and logo, but only the business owner or staff allowed to edit the business can change them.',
  'pom.current.hero': 'Current home photo',
  'pom.current.logo': 'Current logo',
  'pom.byFitflex': 'Set by FitFlex',
  'pom.inReview': 'Live now. FitFlex may still review it.',
  'pom.takenDown': 'FitFlex took your last one down.',
  'pom.takenDownNote': 'Note from FitFlex: {note}',
  'pom.change.hero': 'Change photo',
  'pom.change.logo': 'Change logo',
  'pom.add.hero': 'Add a photo',
  'pom.add.logo': 'Add a logo',
  'pom.remove': 'Remove',
  'pom.removeTitle.hero': 'Remove your home photo?',
  'pom.removeTitle.logo': 'Remove your logo?',
  'pom.removeBody.hero': 'Your home screen goes back to the FitFlex photo. The file is deleted.',
  'pom.removeBody.logo': 'Your home screen shows no logo. The file is deleted.',
  'pom.removed.hero': 'Home photo removed.',
  'pom.removed.logo': 'Logo removed.',
  'pom.focal': 'Drag the point to the part of the photo that must stay in view.',
  'pom.save': 'Save and show',
  'pom.saved.hero': 'Your new home photo is live.',
  'pom.saved.logo': 'Your new logo is live.',
  'pom.unsure': 'We could not confirm the upload. The page shows what is live now; check it before uploading again.',
  'pom.draftNote': 'This wording is a draft under legal review.',
} as const;

// SWAHILI PLACEHOLDER (see the note at the top): English, pending native-speaker review.
const sw: Record<keyof typeof en, string> = { ...en };

export const partnerOwnMediaMessages = { en, sw };
