// What a payment request pays for, read from the request row alone.
//
// GET /admin/members/:id/payments returns the stored rows with no `subscription` joined (the Payments
// page gets that from GET /admin/payment-requests), so the kind is read from the references the row
// carries, in the order the server uses (fitflex-functions src/shared/payment-product.mjs):
// event order, trainer session, shop order, trainer pass, custom gym pass, gym plan, FitFlex Pass tier.
import type { MessageKey } from '@/lib/i18n';
import type { PaymentRequest } from '@/lib/api';

type Row = Pick<PaymentRequest, 'tier'> & Partial<Pick<PaymentRequest,
  'eventOrderId' | 'bookingGroupId' | 'orderId' | 'passPurchaseId' | 'note' | 'gymId' | 'plan' | 'productType' | 'subscription'>>;

const UPGRADE = /^upgrade:[^:]+(?::(.+))?$/;

/** The label key of what the payment buys, or null when it is a FitFlex Pass (shown by its tier) or unknown. */
export function paymentKindKey(p: Row): MessageKey | null {
  if (p.eventOrderId || p.productType === 'EVENT_ORDER') return 'payments.kind.eventOrder';
  if (UPGRADE.test(p.note || '')) return 'payments.kind.upgrade';
  if (p.bookingGroupId) return 'payments.kind.trainerSession';
  if (p.orderId) return 'payments.kind.shopOrder';
  if (p.subscription?.type === 'trainer_pass' || p.note === 'trainer_pass') return 'payments.kind.trainerPass';
  if (p.passPurchaseId) return 'payments.kind.gymPass';
  if (p.subscription?.type === 'direct_sub' || (p.gymId && p.plan)) return 'payments.kind.gymPlan';
  return null;
}

/** The line under the kind: an upgrade's tier change ("BASIC → PRO") or a gym plan's / trainer pass's period ("DAILY"); else null. */
export function paymentKindDetail(p: Row): string | null {
  const up = UPGRADE.exec(p.note || '');
  if (up) {
    const to = (p.tier || '').toLocaleUpperCase();
    return up[1] ? `${up[1].toLocaleUpperCase()} → ${to}` : `→ ${to}`;
  }
  const key = paymentKindKey(p);
  if (key === 'payments.kind.gymPlan' || key === 'payments.kind.trainerPass') {
    return (p.subscription?.plan || p.plan || '').toLocaleUpperCase() || null;
  }
  return null;
}
