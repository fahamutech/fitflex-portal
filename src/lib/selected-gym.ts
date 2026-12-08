// The gym an owner or staff member last picked on an operator page (Manage gym, Membership & Pass Management),
// so moving between those pages keeps the same gym. Only a gym id is kept, in this browser; every page checks it
// against the gyms the server returns for the signed-in user and falls back to the first one when it is not there.

const KEY = 'fitflex.operatorGymId';

export function rememberedGymId(): string {
  try { return (typeof window !== 'undefined' && window.localStorage.getItem(KEY)) || ''; } catch { return ''; }
}

export function rememberGymId(id: string): void {
  try { if (typeof window !== 'undefined' && id) window.localStorage.setItem(KEY, id); } catch { /* storage unavailable: the page still works */ }
}

/** The id to show: the remembered one if it is one of `gyms`, otherwise the first gym. */
export function pickGymId(gyms: Array<{ id: string }>, preferred: string = rememberedGymId()): string {
  return (gyms.find(g => g.id === preferred) ?? gyms[0])?.id ?? '';
}
