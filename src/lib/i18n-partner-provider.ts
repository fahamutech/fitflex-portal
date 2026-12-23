// Commercial Management Centre → Revenue → Provider payments (P5c, AzamPay SANDBOX).
// NOT TRANSLATED: the Swahili table below is the English text, pending native-speaker review (governance rule 11;
// portal convention since 2026-11-26: untranslated admin text shows as plain English, marked here in code only).

const en = {
  'rev.tab.provider': 'Provider payments',
  'com.scope.partner_billing_reconcile': 'Revenue: reconcile provider payments (propose only)',
  'rev.kind.provider_payment_resolve': 'Close a held provider payment',
  'rev.col.invoice': 'Invoice', 'rev.col.signed': 'Signed', 'rev.col.outcome': 'Outcome', 'rev.col.heldWhy': 'Why held',
  'rev.refused.case_not_open': 'This case is already closed.',
  'rev.refused.provider_transaction_required': 'This case has no provider transaction to apply.',
  'rev.refused.amount_above_expected': 'More than the partner was asked to pay. Check the AzamPay portal.',

  'prv.note': 'AzamPay SANDBOX and test data only. Partners pay a whole invoice balance by mobile-money push; AzamPay signs the reference and the status but not the amount, so until AzamPay confirms the amount in writing every signed success is held for two people with evidence from the AzamPay portal; a callback with no answer is an unknown outcome, never "no money". Nobody here can mark an invoice paid, type in a verification or refund money. A held payment is closed by two people: one proposes with evidence, a different finance approver decides.',
  'prv.sections': 'Provider payment sections',
  'prv.section.overview': 'Figures', 'prv.section.attempts': 'Payment attempts', 'prv.section.cases': 'Held payments', 'prv.section.unmatched': 'Callbacks with no effect', 'prv.section.health': 'Health and switches',
  'prv.none': 'Nothing here yet.', 'prv.all': 'All', 'prv.open': 'Open', 'prv.close': 'Close', 'prv.yes': 'Yes', 'prv.no': 'No', 'prv.on': 'on', 'prv.off': 'off',

  'prv.fig.initiated': 'Asked for (not revenue)', 'prv.fig.initiatedSub': '{count} attempts',
  'prv.fig.verified': 'Verified receipts', 'prv.fig.count': '{count}',
  'prv.fig.allocated': 'Applied to invoices', 'prv.fig.allocatedSub': 'Receipts set against invoice balances',
  'prv.fig.credited': 'Kept as account credit', 'prv.fig.creditedSub': 'Non-cash credit; not revenue',
  'prv.fig.pending': 'Waiting for AzamPay', 'prv.fig.held': 'Held for review', 'prv.fig.unapplied': 'Paid, benefits not applied',
  'prv.fig.closed': 'Failed or expired', 'prv.fig.closedSub': '{failed} failed · {expired} expired (no money moved)',
  'prv.fig.definitions': 'Asked for is what partners were prompted to pay (not revenue). Verified receipts count each AzamPay transaction once, whether applied automatically or by two people. Verified = applied to invoices + account credit + reversed. Held money is reported by AzamPay but not applied until two people decide. Unknown outcomes had no answer by the deadline: money may still have moved.',
  'prv.fig.reversed': 'Reversed', 'prv.fig.unknown': 'Outcome unknown', 'prv.fig.unknownSub': '{count} attempts; checkout blocked until resolved',
  'prv.fig.unsigned': 'Unsigned reports (ignored)', 'prv.fig.unsignedSub': '{count} callbacks; never money',
  'prv.fig.outstanding': 'Still owed on these invoices', 'prv.fig.consumedSub': 'Credit already used before a reversal: {amount}',
  'prv.fig.unbalanced': 'The figures do not balance: verified receipts differ from applied + credit + reversed. Check the reconciliation before closing the day.',

  'prv.f.status': 'Status', 'prv.f.invoice': 'Invoice ID',
  'prv.status.created': 'Created', 'prv.status.initiating': 'Sending to AzamPay', 'prv.status.pending_provider': 'Waiting for the payer', 'prv.status.verification_pending': 'Verified, applying',
  'prv.status.verified': 'Verified', 'prv.status.allocated': 'Applied', 'prv.status.paid_unapplied': 'Paid, not applied', 'prv.status.failed': 'Failed', 'prv.status.cancelled': 'Cancelled',
  'prv.status.expired': 'No answer (expired)', 'prv.status.reconciliation_required': 'Held for review', 'prv.status.reversed': 'Reversed',

  'prv.detail': 'Payment attempt', 'prv.events': 'What AzamPay sent',
  'prv.d.status': 'Status', 'prv.d.amount': 'Amount asked', 'prv.d.verifiedAmount': 'Amount verified', 'prv.d.environment': 'Environment', 'prv.d.outcome': 'AzamPay\'s first answer',
  'prv.d.transaction': 'AzamPay transaction', 'prv.d.reference': 'Our reference', 'prv.d.failure': 'Why it stopped',
  'prv.d.verification': 'Verified by AzamPay\'s signed callback: our reference, our client, the same environment, success, and the amount we asked for. The account and invoice come from our records, never from the callback. AzamPay sends no currency; TZS is ours.',
  'prv.target.invoice': 'Invoice', 'prv.target.account_credit': 'Account credit',
  'prv.outcome.accepted': 'Accepted', 'prv.outcome.refused': 'Refused', 'prv.outcome.unknown': 'No clear answer (timeout)',
  'prv.outcome.applied': 'Applied', 'prv.outcome.verification_recorded': 'Verification recorded', 'prv.outcome.duplicate': 'Repeat, ignored', 'prv.outcome.unmatched': 'Unknown reference',
  'prv.outcome.unsigned_ignored': 'Unsigned, ignored', 'prv.outcome.malformed': 'Unreadable', 'prv.outcome.held': 'Held for review', 'prv.outcome.failure_recorded': 'Failure recorded',
  'prv.outcome.late_failure_ignored': 'Late failure, ignored', 'prv.outcome.environment_mismatch': 'Wrong environment',
  'prv.hasCases': '{count} held payment(s) for this attempt: see Held payments.',

  'prv.cases.note': 'Money AzamPay reported that was not applied automatically. Nothing moves until a proposal is approved by a different person.',
  'prv.cases.none': 'No held payments.', 'prv.expected': 'asked {amount}',
  'prv.case.amount_mismatch': 'Amount differs from what was asked', 'prv.case.second_success': 'A second payment for the same attempt',
  'prv.case.reference_conflict': 'Transaction already used elsewhere', 'prv.case.allocation_retries_exhausted': 'Could not be applied after retries',
  'prv.case.success_after_failure': 'Success after a reported failure', 'prv.case.success_for_closed_attempt': 'Success for a closed attempt',
  'prv.case.unreadable_success': 'Signed success with unreadable details',
  'prv.case.amount_not_attested': 'Signed success; amount not confirmed by AzamPay', 'prv.case.outcome_unknown': 'No answer by the deadline (outcome unknown)',
  'prv.resolution.superseded': 'Closed by a later signed callback',
  'prv.f.txn': 'AzamPay transaction ID', 'prv.f.txnHint': 'Needed when the callback had no usable ID: copy it from the AzamPay portal. It can be used once only.',
  'rev.refused.amount_above_reported': 'The amount is more than AzamPay reported for this payment.',
  'rev.refused.provider_payment_pending': 'An AzamPay payment for this invoice is still waiting or under review.',
  'rev.refused.provider_payment_under_review': 'Money for this invoice is under review; a new payment cannot start.',
  'prv.caseState.open': 'Open', 'prv.caseState.resolved': 'Closed',
  'prv.resolve': 'Propose how to close', 'prv.resolve.send': 'Send for approval', 'prv.resolve.sent': 'Proposal sent. A finance approver decides it in Approvals.',
  'prv.resolve.note': 'You are proposing, not deciding. A different person with finance approval decides. Applying money uses the normal rules: invoice first, any excess becomes non-cash credit. Nothing is refunded.',
  'prv.f.resolution': 'Proposal', 'prv.resolution.allocate': 'Money arrived: apply this amount', 'prv.resolution.no_funds': 'No money arrived: close without applying',
  'prv.f.amount': 'Amount that arrived (TZS)', 'prv.f.amountHint': 'As shown on the AzamPay statement, not what was asked.',
  'prv.f.evidence': 'Evidence', 'prv.f.evidenceHint': 'Where the approver can check it (statement line, AzamPay ticket).', 'prv.f.reason': 'Reason',

  'prv.unmatched.note': 'Callbacks recorded without any effect on money: an unknown reference, no valid signature, unreadable fields or the wrong environment.',

  'prv.health.provider': 'AzamPay', 'prv.health.notConfigured': 'Not configured', 'prv.health.sandboxOnly': 'Sandbox only; live is refused', 'prv.health.noInitiation': 'Payments cannot start here',
  'prv.health.lastRun': 'Last reconciliation run', 'prv.health.lastSuccess': 'Last successful run', 'prv.health.never': 'Never run',
  'prv.health.stale': '{cases} old held payments · {pending} verifications waiting',
  'prv.health.capabilities': 'AzamPay has no way to ask about a collection after the fact and no statement API, so missing callbacks are handled by people with evidence, never assumed.',
  'prv.health.run': 'Run reconciliation now', 'prv.health.ran': 'Done: {expired} expired, {allocated} applied, {mismatches} book differences.',
  'prv.health.skipped.another_instance': 'Another reconciliation is already running; nothing was done twice.', 'prv.health.skipped.switch_off': 'The reconciliation switch is off.',
  'prv.job.ok': 'Succeeded', 'prv.job.failed': 'Failed', 'prv.job.running': 'Running',
  'prv.switch.provider': 'Provider', 'prv.switch.initiation': 'Start payments', 'prv.switch.checkout': 'Partner checkout', 'prv.switch.admin': 'Admin views', 'prv.switch.reconcile': 'Reconciliation job', 'prv.switch.amountAttested': 'Amount confirmed by AzamPay (auto-apply)',
};

export const partnerProviderMessages = { en, sw: en };
