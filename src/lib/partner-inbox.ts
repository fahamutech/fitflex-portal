// A partner's notification inbox on the web (flag NEXT_PUBLIC_PARTNER_INBOX): the messages the app shows under the
// bell, and where each one's button leads in the portal. The link table mirrors the app's
// (fitflexmobile lib/shared/inbox/inbox_controller.dart: partnerLinkFor / partnerRouteFor), with portal pages.
import { useEffect, useSyncExternalStore } from 'react';
import { request } from './api';
import { GYM_PARCELS, OWNER_MEMBERS, PARTNER_OWN_MEDIA, VENDOR_WORKSPACE } from './flags';

export interface InboxMessage {
  id: string; type: string; title?: string | null; body?: string | null; data?: Record<string, unknown> | null;
  category?: string | null; gymId?: string | null; createdAt?: string | null; readAt?: string | null;
}
export type PartnerSide = 'gym' | 'vendor';

export const partnerInboxApi = {
  list: (token: string, limit = 50) => request<{ notifications: InboxMessage[]; unread: number }>(`/me/notifications?limit=${limit}`, {}, token),
  /** One message, or 'all'. Reading is never an error for the reader: callers ignore a failure. */
  markRead: (token: string, id: string) => request<unknown>(`/me/notifications/${encodeURIComponent(id)}/read`, { method: 'POST' }, token),
  /** Message choices of the signed-in person. Servers from before a choice existed leave it out. */
  prefs: (token: string) => request<{ preferences?: { gymCheckinAlerts?: boolean } }>('/me/communication-preferences', {}, token),
  /** Gym owners and staff: a notification per member check-in, each person for themselves. Only this choice is sent. */
  setCheckinAlerts: (token: string, on: boolean) => request<unknown>('/me/communication-preferences', { method: 'PUT', body: JSON.stringify({ gymCheckinAlerts: on }) }, token),
  /** They used the message's button (marks it read and clicked). */
  click: (token: string, id: string) => request<unknown>(`/me/notifications/${encodeURIComponent(id)}/click`, { method: 'POST', body: JSON.stringify({ via: 'inbox' }) }, token),
};

/** The side of FitFlex a signed-in partner works on in the portal; null for everyone else. */
export const partnerSideOf = (userType: string | null | undefined): PartnerSide | null =>
  userType === 'gym_operator' || userType === 'gym_staff' ? 'gym' : userType === 'vendor' || userType === 'vendor_staff' ? 'vendor' : null;

/** The kind of screen a partner's message leads to; also names its button (`pin.open.<link>`). '' = nowhere. */
export function partnerLinkFor(side: PartnerSide, type: string): string {
  if (type === 'partner_media_taken_down') return 'brandMedia';
  if (side === 'gym') {
    switch (type) {
      case 'gym_checkin': return 'checkins';
      case 'gym_member_joined': return 'member';
      case 'gym_membership_renewed': return 'memberPayments';
      case 'gym_trainer_request': return 'gymTrainers';
      case 'gym_parcel_on_the_way': case 'gym_parcel_request': return 'parcels';
      case 'gym_review': return 'reviews';
      case 'gym_statement_approved': case 'gym_payout_paid': return 'earnings';
      default: return '';
    }
  }
  switch (type) {
    case 'vendor_new_order': case 'vendor_order_cancelled':
    case 'vendor_parcel_at_gym': case 'vendor_parcel_collected': case 'vendor_parcel_problem':
    case 'vendor_gym_accepted': case 'vendor_delivery_home': return 'orders';
    case 'vendor_customer_enquiry': return 'customerQuestions';
    case 'vendor_product_approved': case 'vendor_product_rejected': return 'products';
    case 'vendor_payout_paid': return 'payments';
    case 'vendor_low_stock': return 'lowStock';
    case 'vendor_sale_voided': return 'sale';
    case 'vendor_sale_refunded': case 'vendor_refund_reverted': return 'refund';
    case 'vendor_customers_overdue': return 'owed';
    case 'vendor_customer_payment_voided': return 'customer';
    case 'vendor_purchase_voided': case 'vendor_purchase_payment_voided': return 'purchase';
    case 'vendor_vat_verified': case 'vendor_vat_rejected': return 'tax';
    case 'vendor_shop_banner_approved': case 'vendor_shop_banner_rejected': case 'vendor_shop_banner_expired': case 'vendor_shop_banner_ended':
    case 'shop_banner_approved': case 'shop_banner_rejected': case 'shop_banner_expired': case 'shop_banner_ended': return 'merch';
    case 'vendor_flash_sale_approved': case 'vendor_flash_sale_rejected': case 'vendor_flash_sale_expired': case 'vendor_flash_sale_ended': return 'merchSale';
    default: return '';
  }
}

// Ids travel in a URL: only plain ones are used (as the app checks them).
const SAFE_ID = /^[A-Za-z0-9_-]{1,80}$/;
const ok = (v: unknown): v is string => typeof v === 'string' && SAFE_ID.test(v);
const q = (path: string, params: Record<string, string | undefined>) => {
  const s = Object.entries(params).filter(([, v]) => v).map(([k, v]) => `${k}=${encodeURIComponent(v as string)}`).join('&');
  return s ? `${path}?${s}` : path;
};

/**
 * Where a message's button takes a partner in the portal, or null for "the message says it all". Only fixed portal
 * pages; never a route the server sent. A page that is switched off in this build falls back to the nearest one that
 * exists, or to no button.
 */
export function portalRouteFor(side: PartnerSide, m: InboxMessage): string | null {
  const d = (m.data ?? {}) as Record<string, unknown>;
  const gymId = ok(d.gymId) ? d.gymId : ok(m.gymId) ? m.gymId : undefined;
  switch (partnerLinkFor(side, m.type)) {
    case 'checkins': return '/checkins/';
    case 'member': case 'memberPayments': return OWNER_MEMBERS && ok(d.memberId) ? q('/owner/members/', { member: d.memberId }) : OWNER_MEMBERS ? '/owner/members/' : '/owner/manage/';
    case 'gymTrainers': return '/owner/manage/';
    case 'parcels': return GYM_PARCELS ? '/owner/parcels/' : null;
    case 'reviews': return '/owner/reviews/';
    case 'earnings': return '/owner/statements/';
    case 'brandMedia': return !PARTNER_OWN_MEDIA ? null : side === 'gym' ? q('/owner/brand-media/', { gymId }) : '/vendor/brand-media/';
    case 'orders': return '/vendor/orders/';
    case 'customerQuestions': return VENDOR_WORKSPACE ? '/vendor/enquiries/' : null;
    case 'products': return '/vendor/products/';
    case 'payments': return '/vendor/payouts/';
    case 'lowStock': return ok(d.productId) ? q('/vendor/products/history/', { id: d.productId, variant: typeof d.variant === 'string' && d.variant ? d.variant : undefined }) : q('/vendor/products/', { filter: 'low' });
    case 'sale': return ok(d.saleId) ? q('/vendor/sales/', { id: d.saleId }) : '/vendor/sales/';
    case 'refund': return ok(d.saleId) ? q('/vendor/sales/', { id: d.saleId }) : '/vendor/sales/';
    case 'owed': return q('/vendor/customers/', { view: 'owed' });
    case 'customer': return ok(d.customerId) ? q('/vendor/customers/', { id: d.customerId }) : '/vendor/customers/';
    case 'purchase': return ok(d.purchaseId) ? q('/vendor/purchases/', { id: d.purchaseId }) : '/vendor/purchases/';
    case 'tax': return '/vendor/settings/tax/';
    case 'merch': return '/vendor/promotions/';
    case 'merchSale': return q('/vendor/promotions/', { tab: 'sales' });
    default: return null;
  }
}

// ── Unread count shared by the menu and the page ──
let unread = 0;
let loadedFor: string | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach(l => l());
export function setPartnerUnread(n: number) { const next = Math.max(0, Math.floor(n) || 0); if (next !== unread) { unread = next; emit(); } }
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

/** The signed-in partner's unread count for the menu. Asked once per session token; the inbox page keeps it current. */
export function usePartnerUnread(token: string | null | undefined, enabled: boolean): number {
  useEffect(() => {
    if (!enabled || !token) { if (loadedFor !== null) { loadedFor = null; setPartnerUnread(0); } return; }
    if (loadedFor === token) return;
    loadedFor = token;
    partnerInboxApi.list(token, 1).then(r => setPartnerUnread(Number(r?.unread) || 0)).catch(() => { /* the menu simply shows no count */ });
  }, [token, enabled]);
  return useSyncExternalStore(subscribe, () => (enabled ? unread : 0), () => 0);
}
