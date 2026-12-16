// Gym directory · Quick Add draft recovery (owner approval 2026-12-15). Keeps an unsent Quick Add form on this device so
// a refresh, a closed tab or a dropped browser does not lose a field visit. Not an offline queue: nothing is ever sent by
// itself; the person opens Quick Add again and presses Save.
//
// - One draft per signed-in person (the key carries their id, and the id is checked again on reading).
// - Kept: the gym's name, area, local area, source, street address, map pin and "checked today". The same request id is
//   kept too, so saving a recovered draft that had in fact reached the server gives back the same listing, never a second one.
// - Never kept: photos, the owner's answer (who said it and how), internal notes and the phone number. They are typed again.
// - Removed after saving, on "Discard draft", on signing out, and 24 hours after the last change.
export const DRAFT_PREFIX = 'fitflex.gd.quickDraft.v1.';
export const DRAFT_HOURS = 24;

export type QuickDraft = {
  userId: string; savedAt: string; requestId: string;
  name: string; place: { adminRegionId: string; adminDistrictId: string; adminWardId: string };
  neighbourhood: string; source: string; sourceOther: string; location: string; checked: boolean;
  at: { lat: number; lng: number; metres: number | null } | null;
};

const store = (): Storage | null => { try { return typeof window === 'undefined' ? null : window.localStorage; } catch { return null; } };
const keyOf = (userId: string) => `${DRAFT_PREFIX}${userId}`;
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');
const id = (v: unknown) => text(v, 100);

/** The person's draft, if there is one and it is not too old. A damaged or expired draft is removed. */
export function readDraft(userId: string | null | undefined, now = Date.now()): QuickDraft | null {
  const s = store(); if (!s || !userId) return null;
  const raw = s.getItem(keyOf(userId)); if (!raw) return null;
  try {
    const d = JSON.parse(raw) as Partial<QuickDraft>;
    const age = now - Date.parse(String(d.savedAt));
    if (d.userId !== userId || !Number.isFinite(age) || age < 0 || age > DRAFT_HOURS * 3600e3 || !/^[A-Za-z0-9_-]{8,100}$/.test(String(d.requestId))) { s.removeItem(keyOf(userId)); return null; }
    const at = d.at && Number.isFinite(d.at.lat) && Number.isFinite(d.at.lng) ? { lat: Number(d.at.lat), lng: Number(d.at.lng), metres: Number.isFinite(d.at.metres) ? Number(d.at.metres) : null } : null;
    return {
      userId, savedAt: String(d.savedAt), requestId: String(d.requestId),
      name: text(d.name, 160), neighbourhood: text(d.neighbourhood, 120), source: text(d.source, 20), sourceOther: text(d.sourceOther, 300), location: text(d.location, 240), checked: d.checked === true,
      place: { adminRegionId: id(d.place?.adminRegionId), adminDistrictId: id(d.place?.adminDistrictId), adminWardId: id(d.place?.adminWardId) }, at,
    };
  } catch { s.removeItem(keyOf(userId)); return null; }
}

/** Keep the draft. Only the fields listed in QuickDraft are written, whatever else is passed. */
export function writeDraft(d: Omit<QuickDraft, 'savedAt'>, now = Date.now()) {
  const s = store(); if (!s || !d.userId) return;
  const keep: QuickDraft = {
    userId: d.userId, savedAt: new Date(now).toISOString(), requestId: d.requestId, name: d.name, place: { adminRegionId: d.place.adminRegionId, adminDistrictId: d.place.adminDistrictId, adminWardId: d.place.adminWardId },
    neighbourhood: d.neighbourhood, source: d.source, sourceOther: d.sourceOther, location: d.location, checked: d.checked, at: d.at ? { lat: d.at.lat, lng: d.at.lng, metres: d.at.metres } : null,
  };
  try { s.setItem(keyOf(d.userId), JSON.stringify(keep)); } catch { /* storage full or blocked: recovery is a convenience only */ }
}

export function clearDraft(userId: string | null | undefined) { const s = store(); if (s && userId) s.removeItem(keyOf(userId)); }

/** On signing out: every Quick Add draft on this device, whoever it belonged to. */
export function clearAllDrafts() {
  const s = store(); if (!s) return;
  for (let i = s.length - 1; i >= 0; i -= 1) { const k = s.key(i); if (k?.startsWith(DRAFT_PREFIX)) s.removeItem(k); }
}
