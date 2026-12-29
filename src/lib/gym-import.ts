// Gym directory Phase 8: many draft listings from one CSV file (backend functions/gym-import.mjs, GYM_IMPORT; docs/gym-import.md
// there). Checking a file touches no gym; adding makes drafts only, a few at a time.
import { errorBody, errorCode, isOffline } from './gym-directory';
import { qs, request, requestForm } from './api';

export const IMPORT_COLUMNS = ['name', 'region', 'district', 'ward', 'neighbourhood', 'address', 'phone', 'email', 'website', 'latitude', 'longitude', 'opens', 'closes', 'amenities', 'description', 'source', 'notes'] as const;
export const OUTCOMES = ['ready', 'duplicate', 'error', 'added', 'kept', 'undone'] as const;
export type Outcome = typeof OUTCOMES[number];
export type GymImport = {
  id: string; fileName: string; infoSource: string; status: 'checked' | 'adding' | 'added' | 'undone'; createdBy: string | null; createdAt: string; finishedAt: string | null;
  undoneAt: string | null; undoReason: string | null; counts: Record<Outcome, number>;
};
export type ImportRow = {
  rowNo: number; name: string | null; outcome: Outcome; gymId: string | null;
  detail: { matches?: { id?: string; rowNo?: number; name: string; reasons: string[] }[]; field?: string | null; reason?: string; value?: string } | null;
};
export type ImportPage = { import: GymImport; rows: ImportRow[]; total: number; page: number; limit: number };
const BASE = '/admin/gym-imports'; const one = (id: string) => `${BASE}/${encodeURIComponent(id)}`;
const post = <T,>(token: string, path: string, body: object = {}) => request<T>(path, { method: 'POST', body: JSON.stringify(body) }, token);

export const importApi = {
  check: (token: string, file: File, infoSource: string) => { const form = new FormData(); form.append('infoSource', infoSource.trim()); form.append('file', file); return requestForm<{ import: GymImport; ignoredColumns: string[] }>(BASE, form, token); },
  list: (token: string, page: number) => request<{ imports: GymImport[]; total: number; page: number; limit: number }>(`${BASE}${qs({ page })}`, {}, token),
  get: (token: string, id: string, outcome: Outcome | '', page: number) => request<ImportPage>(`${one(id)}${qs({ outcome, page })}`, {}, token),
  run: (token: string, id: string) => post<{ import: GymImport; left: number }>(token, `${one(id)}/run`),
  undo: (token: string, id: string, reason: string) => post<{ import: GymImport }>(token, `${one(id)}/undo`, { reason }),
};

const KNOWN = ['already_imported', 'empty_file', 'file_too_large', 'too_many_rows', 'unsupported_file_type', 'invalid_encoding', 'invalid_csv', 'import_busy', 'import_closed', 'rate_limited'];
/** The message for a failed call: its key, and the column a heading problem names. */
export function importError(e: unknown): { key: string; column?: string } {
  if (isOffline(e)) return { key: 'gd.err.offline' };
  const code = errorCode(e); const body = errorBody(e);
  if (code === 'header_invalid') return { key: body.reason === 'missing_column' ? 'gi.err.no_name' : body.reason === 'duplicate_column' ? 'gi.err.twice' : 'gi.err.invalid_csv', column: String(body.column ?? '') };
  return { key: code && KNOWN.includes(code) ? `gi.err.${code}` : 'gd.err.generic' };
}
const ERROR_REASONS = ['required', 'too_long', 'unknown_area', 'several_areas', 'district_needed', 'not_in_district', 'not_in_region', 'not_in_tanzania', 'too_many_cells'];
export const rowReasonKey = (reason?: string) => `gi.reason.${reason && ERROR_REASONS.includes(reason) ? reason : 'invalid'}`;
/** The server names the directory's field; people know the file's column. */
const COLUMN_OF: Record<string, string> = { publicPhone: 'phone', publicEmail: 'email', publicWebsite: 'website', location: 'address', operatingHours: 'opens', coordinates: 'latitude', infoSource: 'source', internalNotes: 'notes', adminRegionId: 'region', adminDistrictId: 'district', adminWardId: 'ward' };
export const columnOf = (field?: string | null) => (field ? COLUMN_OF[field] ?? field : null);
