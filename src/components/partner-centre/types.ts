// The tabs of the partner centre, and the API it uses (re-exported so each tab imports from one place).
export type TabKey = 'overview' | 'plan' | 'addons' | 'billing' | 'usage' | 'help';
export * from '@/lib/partner-centre';
