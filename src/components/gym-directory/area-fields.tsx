'use client';
import { useEffect, useState } from 'react';
import { useApp } from '../../../app/providers';
import { Field, Select } from '@/components/shared';
import { Area, directoryApi } from '@/lib/gym-directory';
import { useText } from './parts';

export type Place = { adminRegionId: string; adminDistrictId: string; adminWardId: string };
export const NO_PLACE: Place = { adminRegionId: '', adminDistrictId: '', adminWardId: '' };
const byName = (a: Area, b: Area) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });

/**
 * Region, then district, then ward (mainland) or shehia (Zanzibar), from the directory's own areas. Choosing a higher area
 * clears the lower ones. Wards are fetched for the chosen district; where none are loaded yet, the picker is not shown and
 * the local area (typed) is enough.
 */
export function AreaFields({ areas, value, onChange, disabled, errors = {}, regionRequired, wards = true, empty, testId = 'gd' }: {
  areas: Area[]; value: Place; onChange: (p: Place) => void; disabled?: boolean; errors?: Record<string, string>; regionRequired?: boolean; wards?: boolean; /** The empty choice of a filter ("Any"); a form says "Not set". */ empty?: string; testId?: string;
}) {
  const { token } = useApp(); const tx = useText();
  const [loaded, setLoaded] = useState<Record<string, Area[]>>({});
  const district = value.adminDistrictId;
  useEffect(() => {
    if (!wards || !token || !district || loaded[district]) return;
    let live = true;
    directoryApi.areas(token, district).then(r => { if (live) setLoaded(x => ({ ...x, [district]: r.areas })); }).catch(() => { if (live) setLoaded(x => ({ ...x, [district]: [] })); });
    return () => { live = false; };
  }, [wards, token, district, loaded]);
  const regions = areas.filter(a => a.level === 'region').sort(byName);
  // A retired district is shown only on a gym that already has it (it cannot be chosen again), marked as no longer in use.
  const districts = areas.filter(a => a.level === 'district' && a.parentId === value.adminRegionId && (!a.retired || a.id === district)).sort(byName);
  const zanzibar = areas.find(a => a.id === district)?.zone === 'zanzibar';
  const below = (district && loaded[district]) || [];
  const zone = (z: Area['zone']) => regions.filter(r => r.zone === z).map(a => <option key={a.id} value={a.id}>{a.name}</option>);
  return (<>
    <Field label={tx('gd.f.region')} required={regionRequired} error={errors.adminRegionId}>
      <Select value={value.adminRegionId} disabled={disabled} onChange={e => onChange({ adminRegionId: e.target.value, adminDistrictId: '', adminWardId: '' })} data-testid={`${testId}-region`}>
        <option value="">{regionRequired ? tx('gd.choose') : empty ?? tx('gd.f.notSet')}</option>
        <optgroup label={tx('gd.zone.mainland')}>{zone('mainland')}</optgroup><optgroup label={tx('gd.zone.zanzibar')}>{zone('zanzibar')}</optgroup>
      </Select>
    </Field>
    <Field label={tx('gd.f.district')} error={errors.adminDistrictId}>
      <Select value={value.adminDistrictId} disabled={disabled || !value.adminRegionId} onChange={e => onChange({ ...value, adminDistrictId: e.target.value, adminWardId: '' })} data-testid={`${testId}-district`}>
        <option value="">{value.adminRegionId ? empty ?? tx('gd.f.notSet') : tx('gd.f.regionFirst')}</option>{districts.map(a => <option key={a.id} value={a.id}>{a.retired ? tx('gd.area.retired', { name: a.name }) : a.name}</option>)}
      </Select>
    </Field>
    {areas.find(a => a.id === district)?.retired && <p className="text-sm text-[var(--color-warning-700)]" data-testid={`${testId}-district-retired`}>{tx('gd.area.retired.hint')}</p>}
    {wards && below.length > 0 && <Field label={tx(zanzibar ? 'gd.f.shehia' : 'gd.f.ward')} error={errors.adminWardId}>
      <Select value={value.adminWardId} disabled={disabled} onChange={e => onChange({ ...value, adminWardId: e.target.value })} data-testid={`${testId}-ward`}>
        <option value="">{tx('gd.f.notSet')}</option>{[...below].sort(byName).map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
      </Select>
    </Field>}
  </>);
}
