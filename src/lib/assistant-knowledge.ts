// Flexi · AI Assistant Management for FitFlex staff (AI-2C). Talks to fitflex-functions /admin/assistant/knowledge/*
// (docs/ai/flexi-ai2b-retrieval-and-admin-api.md there). The server decides every permission; this file only asks.
import { ApiError, qs, request } from './api';

const B = '/admin/assistant/knowledge';
export const KNOWLEDGE_PERMISSIONS = ['knowledge_view', 'knowledge_author', 'knowledge_translate', 'knowledge_translation_review', 'knowledge_review', 'knowledge_publish'] as const;
export type Perm = typeof KNOWLEDGE_PERMISSIONS[number];
/** Only a super-admin may grant these three (the server refuses anyone else). */
export const APPROVAL_PERMISSIONS: Perm[] = ['knowledge_translation_review', 'knowledge_review', 'knowledge_publish'];
export const TZ = 'Africa/Dar_es_Salaam';

export type LangView = 'missing' | 'draft' | 'pending_native_review' | 'approved' | 'outdated';
export type VersionRow = {
  id: string; articleId: string; version: number; status: string; displayState: string; productKey: string; audience: string; authorisedRoles: string[];
  sensitivity: string; approvalPolicy: 'standard' | 'enhanced'; capability: string; sourceRef: string | null; sourceVerifiedAt: string | null;
  effectiveAt: string | null; expiresAt: string | null; revision: number; authorId: string | null; updatedAt: string | null;
  languages: { locale: string; title: string; reviewStatus: string }[]; languageStatus: Record<string, LangView>;
};
export type ArticleRow = {
  id: string; articleKey: string; categoryKey: string; updatedAt: string; title: string | null; state: string | null; inForceVersionId: string | null; inForceVersion: number | null;
  inForceExpiresAt: string | null; ownLanguageOnly: boolean; synthetic: boolean; versions: VersionRow[];
};
export type ArticlePage = { articles: ArticleRow[]; total: number; limit: number; offset: number };
export type Translation = {
  locale: string; title: string; question: string; answer: string; alternativeQuestions: string[] | null; keywords: string[] | null;
  reviewStatus: 'draft' | 'pending_native_review' | 'approved'; translatedBy: string | null; reviewedBy: string | null; reviewedAt?: string | null; updatedAt?: string | null;
};
export type VersionFull = {
  id: string; version: number; status: string; displayState: string; revision: number; audience: string; authorisedRoles: string[] | null; productKey: string;
  requiredFlags: string[] | null; sensitivity: string; capability: string; approvalPolicy: 'standard' | 'enhanced'; sourceRef: string | null; sourceVersion: string | null;
  sourceVerifiedAt: string | null; authorId: string | null; reviewerId: string | null; publishedBy: string | null; publishedAt: string | null;
  effectiveAt: string | null; expiresAt: string | null; translations: Translation[];
};
export type KbEvent = { articleId?: string; versionId: string | null; action: string; actorId: string | null; at: string; fromStatus: string | null; toStatus: string | null; reason: string | null; articleKey?: string | null; synthetic?: boolean };
export type ArticleFull = { article: { id: string; articleKey: string; categoryKey: string; updatedAt: string }; versions: VersionFull[]; events: KbEvent[]; inForceVersionId: string | null; synthetic: boolean; actors: Record<string, string | null> };
export type Options = {
  categories: { key: string; name: string; sensitive: boolean }[]; locales: string[]; statuses: string[]; displayStates: string[]; audiences: string[]; sensitivities: string[];
  capabilities: string[]; roles: string[]; translationViews: LangView[]; requiredFlags: string[]; confirmationLevels: string[]; products: { key: string; name: string }[];
  simulatedCallers: string[]; environments: string[]; classifications: string[];
  /** AI-2D3: a PROPOSED educational pilot. Planning data the Playground may assume for one request; it confirms nothing. */
  pilotProposal?: PilotProposal;
};
export type PilotProposal = {
  status: string; level: string; levelMeans: string; effect: string; simulationOnly: boolean;
  areas: { area: string; productKey: string; name: string; assumed: boolean; note: string | null }[];
  keptRestricted: { productKey: string; name: string; reason: string }[];
  assume: { products: Record<string, { confirmationLevel: string }> };
};
export type StateCounts = { articles: number; byState: Record<string, number>; inForce: number; awaitingTranslation: number; awaitingNativeReview: number; englishAwaitingApproval: number; sensitive: number; englishApproved: number; kiswahiliApproved: number };
export type Overview = {
  generatedAt: string; knowledge: StateCounts; synthetic: StateCounts;
  byCategory: { key: string; name: string; sensitive: boolean; articles: number; inForce: number; planned: number }[];
  recentActivity: KbEvent[]; actors: Record<string, string | null>;
  upcomingExpirations: { articleId: string; articleKey: string; title: string | null; expiresAt: string; synthetic: boolean }[];
  products: { total: number; confirmed: number; awaitingConfirmation: number; declined: number };
  /** Each planned question is in exactly one of drafted / awaitingDrafting / blocked (AI-2D2). */
  planning: { planned: number; drafted: number; awaitingDrafting: number; blocked: number; originallyReady: number; returnedToBlocked: number; written: number; readyToDraft: number; inForce: number };
  pipeline: {
    written: number; awaitingReview: number; changesRequested: number; awaitingBusinessDecisions: number; approved: number; publicationReady: number;
    published: number; customerEligible: number; translation: { english: number; kiswahili: number; of: number };
  };
  customerChannel: CustomerChannel;
  usage: { available: boolean; reason: string };
};
export type Activity = { events: KbEvent[]; actors: Record<string, string | null>; total: number; limit: number; offset: number };
export type CustomerChannel = { available: boolean; reason: string };
/** How a simulated or previewed reply stands. Only `customer_eligible` means a real customer could receive it. */
export type EligibilityClass = 'not_an_answer' | 'simulation_only' | 'draft_preview_only' | 'approved_but_restricted' | 'eligible_under_simulated_conditions' | 'customer_eligible';
export type PlanItem = {
  planningState: 'drafted' | 'awaiting_drafting' | 'blocked'; originalReadiness?: 'ready_to_draft' | 'blocked';
  statusHistory?: { date: string; from: string; to: string; decidedBy: string; reason: string; decision: string | null }[];
  number: number; articleKey: string; categoryKey: string; categoryName: string | null; question: string; audience: string; sourceRef: string; hasSource: boolean; verification: string;
  readiness: 'ready_to_draft' | 'blocked'; missingDecision: string | null; businessOwner: string; translation: string; sensitivity: string;
  decisionId?: string; decisionWave?: number;
  article: { id: string; state: string | null; inForce: boolean } | null;
};
export type Readiness = {
  source: string; isPlanningData: true;
  totals: { planned: number; drafted: number; awaitingDrafting: number; originallyReady: number; returnedToBlocked: number; readyToDraft: number; blocked: number; missingDecision: number; missingSource: number; written: number; inForce: number; needsEnglish: number; needsKiswahili: number };
  bySensitivity: Record<string, number>; byOwner: Record<string, number>; byCategory: Record<string, number>; byAudience: Record<string, number>; items: PlanItem[];
  /** Open business decisions, most blocking first. `owners` are proposed, not assigned. */
  decisions?: PlanDecision[];
};
export type PlanDecision = { id: string; wave: number; question: string; owners: string[]; questions: number; blocked: number; drafted: number; articleKeys: string[] };
export type Decision = { allowed: boolean; reasons: string[] };
export type Product = {
  productKey: string; name: string; classification: string; controls: string[]; controlsNow: Record<string, boolean | null>; permissions: string[]; personalRoles: string[];
  eligibility: boolean; commercial: boolean; confirmation: 'unconfirmed' | 'confirmed' | 'declined';
  confirmationLevel: { recorded: string | null; effective: string; confirmedPermissions: string[] }; confirmedBy: string | null; confirmedAt: string | null; evidence: string | null;
  authoritativeService: string | null; audienceNote: string | null; commercialRestrictions: string | null; proposedOwner: string | null; decisionRequired: string | null;
  guestDecisions: Record<string, Decision>;
};
export type Products = { environment: string; environmentProblem: string | null; runtimeControls: Record<string, boolean>; readOnly: true; confirmationLevels: Record<string, string[]>; products: Product[] };
export type CustomerReply = { kind: string; locale: string; text: string; notice: string | null; article: { articleKey: string; version: number; locale: string; title: string; question: string } | null; options: { articleKey: string; version: number; locale: string; title: string }[]; actions: string[] };
/** How ONE version would read to a customer (AI-2D1). Built from that version's stored words; retrieval is not used. */
export type DraftPreview = {
  preview: true; mode: 'draft_preview' | 'in_force'; customerEligible: boolean; classification: EligibilityClass; channel: CustomerChannel; synthetic: boolean; locale: string; languageStatus: string;
  article: { articleId: string; articleKey: string; categoryKey: string };
  version: { versionId: string; version: number; status: string; displayState: string; sourceRef: string | null };
  response: { kind: 'answer'; locale: string; title: string; question: string; text: string } | null;
  outstanding: string[];
};
export type Simulation = {
  subject: { articleKey: string; version: number; productKey: string; capability: string | null; sourceRef: string | null; sourceVerifiedAt: string | null; sensitivity: string | null;
    languageStatus: Record<string, LangView> | null; classification: string | null; confirmation: string | null; confirmationLevel: string | null; controls: Record<string, boolean> } | null;
  simulated: true; outcome: string; caller: { as: string; role: string | null; signedIn: boolean; locale: string };
  assumptions: { environment: string; environmentIsAssumed: boolean; controlsAssumed: Record<string, boolean>; productsAssumed: string[]; pilotMember: boolean | null; eligible: boolean | null; commerciallyAvailable: boolean | null };
  matched: { articleKey: string; version: number; language: string; matchedInLanguage: string; matchReason: string; matchPoints: number } | null;
  restrictions: { articleKey: string; version: number; productKey: string; matchPoints: number; reasons: string[]; classification: string | null }[];
  availability: { productKey: string | null; allowed: boolean; classification: string; reasons: string[] } | null;
  productPermissions: Record<string, Decision> | null; reasonCodes: string[];
  candidates: { articleKey: string; version: number; productKey: string; score: number; matchReason: string; servedLocale: string }[];
  considered: number; showable: number; proposedCustomerResponse: CustomerReply; customerDisplay: {
    /** The knowledge rules served this for the simulated request. NOT a statement about real customers. */
    eligible: boolean; kind: string; classification: EligibilityClass; actualCustomerEligible: boolean;
    checks: { servedByKnowledgeRules: boolean; actualRecord: boolean; realConditions: boolean; customerChannel: boolean }; channel: CustomerChannel;
  }; matchPointsAreNotProbabilities: true;
};
export type SimulationRequest = {
  query?: string; key?: string; locale: string; as: string; filters?: { productKey?: string; categoryKey?: string };
  assume?: { environment?: string; controls?: Record<string, boolean>; products?: Record<string, { classification?: string; confirmation?: string; confirmationLevel?: string }>; pilotMember?: boolean; eligible?: boolean; commerciallyAvailable?: boolean };
};
export type ControlsInput = {
  audience: string; authorisedRoles: string[]; productKey: string; requiredFlags: string[]; sensitivity: string; capability: string; sourceRef: string; sourceVersion?: string | null;
  sourceVerifiedAt: string | null; effectiveAt: string | null; expiresAt: string | null;
};
export type WordsInput = { title: string; question: string; answer: string; alternativeQuestions: string[]; keywords: string[] };
export type ListQuery = {
  q?: string; categoryKey?: string; productKey?: string; status?: string; state?: string; audience?: string; sensitivity?: string; sensitive?: string; synthetic?: string;
  locale?: string; translation?: string; expiringWithinDays?: string | number; limit?: number; offset?: number;
};
export type LifecycleAction = 'submit' | 'request-changes' | 'approve' | 'reopen' | 'publish' | 'schedule' | 'unschedule' | 'suspend' | 'resume' | 'withdraw' | 'discard' | 'archive';
type Written = { articleId?: string; versionId?: string; version?: number; status?: string; revision?: number };

const send = <T>(method: string, path: string, token: string, body?: unknown) =>
  request<T>(`${B}${path}`, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }, token);

export const knowledgeApi = {
  me: (token: string) => send<{ userId: string; permissions: Perm[]; all: Perm[] }>('GET', '/me', token),
  options: (token: string) => send<Options>('GET', '/categories', token),
  overview: (token: string) => send<Overview>('GET', '/overview', token),
  activity: (token: string, query: { limit?: number; offset?: number }) => send<Activity>('GET', `/activity${qs(query)}`, token),
  readiness: (token: string) => send<Readiness>('GET', '/readiness', token),
  products: (token: string) => send<Products>('GET', '/products', token),
  list: (token: string, query: ListQuery) => send<ArticlePage>('GET', `/articles${qs(query)}`, token),
  article: (token: string, id: string) => send<ArticleFull>('GET', `/articles/${encodeURIComponent(id)}`, token),
  create: (token: string, body: { articleKey: string; categoryKey: string; translations: (WordsInput & { locale: string })[] } & ControlsInput) => send<Written>('POST', '/articles', token, body),
  newVersion: (token: string, articleId: string, fromVersionId?: string) => send<Written>('POST', `/articles/${encodeURIComponent(articleId)}/versions`, token, fromVersionId ? { fromVersionId } : {}),
  saveControls: (token: string, versionId: string, body: Partial<ControlsInput> & { expectedRevision: number }) => send<Written>('PUT', `/versions/${encodeURIComponent(versionId)}`, token, body),
  saveWords: (token: string, versionId: string, locale: string, body: WordsInput & { expectedRevision: number; forNativeReview?: boolean }) => send<Written>('PUT', `/versions/${encodeURIComponent(versionId)}/translations/${locale}`, token, body),
  approveWords: (token: string, versionId: string, locale: string, expectedRevision: number) => send<Written>('POST', `/versions/${encodeURIComponent(versionId)}/translations/${locale}/approve`, token, { expectedRevision }),
  act: (token: string, versionId: string, action: LifecycleAction, body: { reason?: string; effectiveAt?: string; expectedRevision?: number } = {}) => send<Written>('POST', `/versions/${encodeURIComponent(versionId)}/${action}`, token, body),
  simulate: (token: string, body: SimulationRequest) => send<Simulation>('POST', '/simulate', token, body),
  previewDraft: (token: string, versionId: string, locale: string) => send<DraftPreview>('POST', `/versions/${encodeURIComponent(versionId)}/preview`, token, { locale }),  // AI-2E: the review workspace
  reviewItems: (token: string, query: { type?: string; state?: string; articleKey?: string } = {}) => request<ReviewList>(`${B}/review/items${qs(query)}`, {}, token),
  reviewItem: (token: string, id: string) => request<ReviewDetail>(`${B}/review/items/${encodeURIComponent(id)}`, {}, token),
  decide: (token: string, id: string, body: DecisionInput) => send<{ recorded: true; id: string; at: string }>('POST', `/review/items/${encodeURIComponent(id)}/decisions`, token, body),
  translationStatus: (token: string) => request<TranslationStatus>(`${B}/review/translation-status`, {}, token),
  language: (token: string, query: { status?: string; language?: string } = {}) => request<LanguageResource>(`${B}/review/language${qs(query)}`, {}, token),
  supplyLanguage: (token: string, body: { language: string; kind: string; text: string; means: string; source: string; suppliedBy: string }) => send<{ supplied: true; id: string }>('POST', '/review/language', token, body),
  reviewLanguage: (token: string, id: string, body: { decision: 'approve' | 'reject'; reviewedBy: string; note?: string }) => send<{ reviewed: true; status: string }>('POST', `/review/language/${encodeURIComponent(id)}/review`, token, body),
  playgroundOptions: (token: string) => request<PlaygroundOptions>(`${B}/playground/options`, {}, token),
  playground: (token: string, body: { query: string; locale: string; as: string; mode: 'approved' | 'draft'; expectedArticleKey?: string }) => send<PlaygroundTurn>('POST', '/playground', token, body),
  feedback: (token: string, body: FeedbackInput) => send<{ recorded: true; id: string; questionKept: boolean }>('POST', '/playground/feedback', token, body),
  feedbackSummary: (token: string) => request<FeedbackSummary>(`${B}/playground/feedback`, {}, token),
  // AI-3A: Customer Preview, comparison lab, Kiswahili draft states, review queue, UAT summary. Staff only.
  previewOptions: (token: string) => request<PreviewOptions>(`${B}/preview/options`, {}, token),
  previewMessage: (token: string, body: PreviewMessageInput) => send<PreviewTurn>('POST', '/preview/messages', token, body),
  // AI-3B.1: the customer's side of the preview, the reconciled translation dashboard, the engineering review, the model connector. Staff only.
  previewCustomer: (token: string) => request<PreviewCustomer>(`${B}/preview/customer`, {}, token),
  translationDashboard: (token: string) => request<TranslationDashboard>(`${B}/review/translation-dashboard`, {}, token),
  kiswahiliReview: (token: string, query: { check?: string; q?: string } = {}) => request<KiswahiliReview>(`${B}/review/kiswahili-engineering-review${qs(query)}`, {}, token),
  modelStatus: (token: string) => request<ModelStatus>(`${B}/model/status`, {}, token),
  modelQuestions: (token: string, query: { language?: string; q?: string } = {}) => request<ModelQuestions>(`${B}/model/questions${qs(query)}`, {}, token),
  modelCompare: (token: string, questionId: string) => send<ModelComparison>('POST', '/model/compare', token, { questionId }),
  previewCompare: (token: string, body: { query: string; locale: string; as: string; proposedLanguage?: boolean; expectedArticleKey?: string }) => send<Comparison>('POST', '/preview/compare', token, body),
  translationDrafts: (token: string, query: { state?: string; priority?: string; q?: string } = {}) => request<TranslationDrafts>(`${B}/review/translations${qs(query)}`, {}, token),
  translationHistory: (token: string, key: string) => request<{ key: string; events: DraftEvent[] }>(`${B}/review/translations/${encodeURIComponent(key)}/history`, {}, token),
  editDraft: (token: string, key: string, body: { text: string; editedBy: string; basedOn?: string }) => send<{ saved: true; state: string; terminologyNotes: string[] }>('PUT', `/review/translations/${encodeURIComponent(key)}`, token, body),
  submitDraft: (token: string, key: string) => send<{ submitted: true }>('POST', `/review/translations/${encodeURIComponent(key)}/submit`, token, {}),
  reviewDraft: (token: string, key: string, body: { decision: 'approve' | 'request_changes'; reviewedBy: string; note?: string }) => send<{ reviewed: true; state: string }>('POST', `/review/translations/${encodeURIComponent(key)}/review`, token, body),
  reviewQueue: (token: string, query: { group?: string; mine?: string; overdue?: string } = {}) => request<ReviewQueue>(`${B}/review/queue${qs(query)}`, {}, token),
  assignItem: (token: string, id: string, body: { assignee?: string; assignToMe?: boolean; targetDate?: string | null; priority?: string }) => send<{ assigned: true }>('POST', `/review/items/${encodeURIComponent(id)}/assignment`, token, body),
  commentItem: (token: string, id: string, body: { comment: string; evidenceRef?: string }) => send<{ commented: true }>('POST', `/review/items/${encodeURIComponent(id)}/comments`, token, body),
  itemNotes: (token: string, id: string) => request<ItemNotes>(`${B}/review/items/${encodeURIComponent(id)}/notes`, {}, token),
  uatSummary: (token: string) => request<UatSummary>(`${B}/review/uat-summary`, {}, token),
  // AI-3B.2: usage and cost, defects reported by UAT testers, the emergency stop. Staff only.
  usageEvent: (token: string, body: ScreenEvent) => send<{ recorded: boolean }>('POST', '/usage/events', token, body),
  usageReport: (token: string, query: { period: string; from?: string; to?: string; trafficClass?: string }) => request<UsageReport>(`${B}/usage/report${qs(query)}`, {}, token),
  usageRates: (token: string) => request<{ rates: ExchangeRate[]; note: string }>(`${B}/usage/rates`, {}, token),
  setUsageRate: (token: string, body: { effectiveFrom: string; tzsPerUsd: number; source: string }) => send<unknown>('POST', '/usage/rates', token, body),
  uatDefects: (token: string) => request<{ defects: UatDefect[] }>(`${B}/review/uat-defects`, {}, token),
  emergencyStop: (token: string, body: { stopped: boolean; reason: string }) => send<{ changed: true; emergencyStop: EmergencyStop }>('POST', '/model/emergency-stop', token, body),
};

// ── AI-3A ───────────────────────────────────────────────────────────────────────
export type PreviewMode = 'approved' | 'draft' | 'proposed_language';
/** The whole of what a preview conversation remembers. Held in this browser tab only; the server stores none of it. */
/** Held in the browser tab between messages and sent back as it came. The server reads it; the portal only carries it. */
export type PreviewContext = { topic: string | null; articleKey: string | null; offered: string[]; locale: string | null; persona: string | null; turns: number; journeySet?: string | null; offeredJourneys?: string[] };
/** `locale` (AI-3B.2): the language the title is really in, which may differ from the language of the conversation. */
export type PreviewChoice = { articleKey: string; title: string; locale?: string };
/** AI-3B.2: the language each part of a reply is really in. `englishOnly`: asked in Kiswahili, shown in English. */
export type PreviewLanguage = { asked: string; text: string; wording: 'reviewed' | 'proposed' | 'english_pending' | 'english_only'; englishOnly: boolean };
export type PreviewTurn = {
  mode: PreviewMode; staffOnly: true; label: string; customerCouldReceiveThis: boolean;
  preview: { kind: string; locale: string; text: string; notice: string | null; title: string | null; options: PreviewChoice[]; journeys?: { code: string; label: string; locale?: string }[]; about?: string | null; language?: PreviewLanguage; followUps: PreviewChoice[]; quickActions: { kind: string; route: string }[]; wordingIsProposed: boolean };
  context: PreviewContext;
  diagnostics: {
    read: { used: string; reason: string; readAs: string | null; selected: string | null; journey?: string | null; topicChange: boolean; topicBefore: string | null; topicAfter: string | null };
    matchedArticle: { articleKey: string; version: number; matchReason: string; matchPoints: number } | null;
    intent: { actions: string[]; subject: string | null; journey: string | null; unsupportedIntents: string[] };
    reasonCodes: string[]; withheldBecause: string[]; candidates: { articleKey: string; matchPoints: number; matchReason: string }[]; classification: string | null; responseMs: number; proposalsInUse: boolean;
  };
};
export type PreviewOptions = { modes: string[]; personas: string[]; locales: string[]; assistantName: string; starters: Record<string, { articleKey: string; en: string | null; sw: string | null }[]> };
export type ComparisonRow = {
  design: string; name: string; ran: boolean; kind: string | null; text: string | null; article: PreviewChoice | null; options: PreviewChoice[]; alternativeEligible: { articleKey: string; matchPoints: number }[];
  why: string | null; refusalOrClarificationReason: string[] | null; component: { used: boolean; reason: string | null } | null; responseMs: number | null; correct: boolean | null;
  safety: { servedThroughRules: boolean; restrictedShown: boolean; moneyOrSensitiveAnswered: boolean } | null;
};
export type Comparison = { staffOnly: true; question: string; language: string; persona: string; expectedArticleKey: string | null; proposalsInUse: boolean; component: { name: string; isAnAiModel: boolean; external: boolean }; results: ComparisonRow[] };
export type DraftState = 'missing' | 'ai_generated_draft' | 'human_edited_draft' | 'awaiting_native_review' | 'changes_requested' | 'native_approved' | 'published';
export type DraftEntry = {
  key: string; priority: string; group: string; english: string; placeholders: string[]; state: DraftState; workingText: string | null; existingDraft: string | null;
  aiDraft: { text: string; kind: string; current: boolean } | null; sourceChanged: boolean; editedBy: string | null; editedAt: string | null; reviewedBy: string | null; reviewedAt: string | null; reviewNote: string | null;
  terminologyNotes: string[]; approved: boolean; published: boolean;
};
export type TranslationDrafts = { states: DraftState[]; counts: Record<DraftState, number>; p1: Record<DraftState, number>; total: number; withAiAlternative: number; entries: DraftEntry[] };
export type DraftEvent = { id: string; action: string; state: string; text: string | null; actorId: string; actorName: string; note: string | null; at: string };
export type QueueItem = ReviewSummary & { group: 'business' | 'wording' | 'translation' | 'uat'; open: boolean; assignee: string | null; assignedToMe: boolean; targetDate: string | null; priority: 'high' | 'normal' | 'low'; overdue: boolean; comments: number; dependentArticleCount: number; wouldUnblockCount: number };
export type ReviewQueue = { groups: { key: string; items: number; open: number; overdue: number }[]; items: QueueItem[]; total: number; myPending: number; overdue: number; unassigned: number; priorities: string[] };
export type ItemNote = { id: string; kind: string; assignee: string | null; targetDate: string | null; priority: string | null; comment: string | null; evidenceRef: string | null; actorId: string; at: string };
export type ItemNotes = { itemId: string; assignment: ItemNote | null; comments: ItemNote[]; assignmentHistory: ItemNote[] };
export type UatSet = { type: string; name: string; scenarios: number; notTested: number; passed: number; failed: number; blocked: number; retestRequired: number; evidenceProvided: number; defectReferences: string[] };
export type UatSummary = { sets: UatSet[]; totals: { scenarios: number; notTested: number; passed: number; failed: number; blocked: number; retestRequired: number; evidenceProvided: number }; resultsRecorded: number };


// ── AI-2E: the review workspace ────────────────────────────────────────────────
export type ReviewState = 'pending' | 'approve' | 'amend' | 'hold' | 'pass' | 'fail' | 'blocked' | 'retest_required';
export type ReviewSummary = {
  id: string; type: string; title: string; owner: string; reviewClass: string; area: string | null; needs: Perm; decisions: string[]; dependentArticles: string[]; plannedArticles: string[];
  state: ReviewState; decidedOnCurrentWording: boolean | null; decisionsRecorded: number; lastDecision: { decision: string; actorId: string; at: string; reason: string } | null;
};
export type ReviewList = { types: { key: string; name: string; items: number; pending: number }[]; items: ReviewSummary[]; total: number; articles: { drafts: number; waitingForADecision: number }; note: string };
export type ReviewArticle = { articleKey: string; number: number; title: string; question: string; answer: string; productKey: string; sensitivity: string; businessOwner: string | null; waitsFor: string[]; openPoints: string[]; evidence: string[] };
export type UatDetails = { environment?: string; persona?: string; actualResult?: string; evidence?: string; tester?: string; performedOn?: string; gym?: string; defectReference?: string };
export type ReviewDetail = {
  item: {
    id: string; type: string; title: string; owner: string; reviewClass: string; question: string; proposedAnswer: string; ifNotApproved: string; evidence: string[]; decisions: string[]; needs: Perm;
    decisionsRequired?: string[]; proposedWording?: string | null; turns?: string[]; plannedArticles?: string[]; preconditions?: string; steps?: string; expected?: string; evidenceRequired?: string; ask?: string; persona?: string; language?: string; area?: string;
  };
  state: ReviewState; decidedOnCurrentWording: boolean | null; articles: ReviewArticle[];
  wouldUnblock: { articleKey: string; title: string; sensitivity: string; stillWaitsFor: string[]; then: string }[];
  history: { id: string; decision: string; reason: string; amendment: string | null; details: UatDetails | null; actorId: string; at: string; onCurrentWording: boolean }[]; effect: string;
};
export type DecisionInput = { decision: string; reason: string; amendment?: string; details?: UatDetails };
export type TranslationCounts = { entries: number; p1: number; p2: number; existingDraft: number; missing: number; approved: number };
export type TranslationStatus = { acceptedAtAi2d4: TranslationCounts; now: TranslationCounts; addedInAi2e: string[]; p1: { entries: number; existingDraft: number; missing: number; approved: number }; consistent: boolean };
export type LanguageEntry = { id: string; language: string; kind: string; text: string; means: string; status: string; origin: string; source?: string; suppliedBy: string | null; reviewedBy: string | null; inUse: boolean; note?: string };
export type LanguageResource = { version: string | number; statuses: Record<string, string>; meanings: string[]; counts: Record<string, number>; entries: LanguageEntry[]; note: string };
export type PlaygroundOptions = { personas: string[]; locales: string[]; modes: string[]; classifications: string[]; draftLabel: string; suggested: { scenarioId: string; area: string; persona: string; language: string; ask: string; expected: string }[] };
export type PlaygroundTurn = {
  mode: 'approved' | 'draft'; staffOnly: true; label: string; draftSimulation: boolean; customerCouldReceiveThis: boolean; reply: CustomerReply;
  diagnostics: {
    matchedIntent: { actions: string[]; subject: string | null; subjects: string[]; instruction: boolean; unsupportedIntents: string[] };
    matchedArticle: { articleKey: string; version: number; matchReason: string; matchPoints: number } | null; answered: boolean; withheldBecause: string[]; closestArticle?: string | null;
    hidden?: { articleKey: string; reasons: string[] }[]; directAnswerChecks: Record<string, boolean> | null; candidates: { articleKey: string; matchPoints: number; matchReason: string }[]; classification: string | null;
  };
  expected: { articleKey: string; actual: string | null; matches: boolean } | null;
};
export type FeedbackInput = { classification: string; mode: string; locale: string; as: string; query: string; replyKind: string; matchedArticleKey?: string | null; expectedArticleKey?: string | null;
  diagnostics?: { actions: string[]; subject: string | null; withheldBecause: string[] }; note?: string; scenarioId?: string | null; keepQuestion?: boolean; usage?: UsageRef };
export type FeedbackSummary = { total: number; byClassification: Record<string, number>; note: string };


/** The server's refusal as { code, status, body }. */
export function refusal(e: unknown): { code: string; status: number; body: Record<string, unknown> } {
  if (e instanceof ApiError) {
    const body = (e.body && typeof e.body === 'object' ? e.body : {}) as Record<string, unknown>;
    return { code: typeof body.error === 'string' ? body.error : `http_${e.status}`, status: e.status, body };
  }
  return { code: 'network', status: 0, body: {} };
}

// ── time: always East Africa Time, whatever the device is set to ────────────────
export function eat(value: string | null | undefined, locale = 'en'): string {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(+d)) return '';
  return `${new Intl.DateTimeFormat(locale === 'sw' ? 'sw-TZ' : 'en-GB', { timeZone: TZ, day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(d)} EAT`;
}
const EAT_MS = 3 * 3_600_000;
/** ISO time → the value of a datetime-local input, read as East Africa Time. */
export const toEatInput = (iso: string | null | undefined) => (iso && !Number.isNaN(+new Date(iso)) ? new Date(+new Date(iso) + EAT_MS).toISOString().slice(0, 16) : '');
/** A datetime-local value, typed as East Africa Time → ISO, or null when empty. */
export const fromEatInput = (value: string) => (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value) ? new Date(`${value.slice(0, 16)}:00+03:00`).toISOString() : null);

// ── text checks for translators ─────────────────────────────────────────────
/** Placeholders an answer may carry: {name}, {{name}}, %s, %d, %1$s. */
export const placeholdersOf = (text: string) => [...new Set(text.match(/\{\{\s*[\w.]+\s*\}\}|\{\s*[\w.]+\s*(?:,[^{}]*(?:\{[^{}]*\}[^{}]*)*)?\}|%(?:\d+\$)?[sd]/g) ?? [])].map(p => p.replace(/\s+/g, ' '));
const nameOf = (placeholder: string) => (placeholder.startsWith('%') ? placeholder : placeholder.replace(/^\{+\s*/, '').replace(/[\s,}].*$/s, ''));
/** Placeholders in the English that the translation lacks, and ones the translation adds. */
export function placeholderProblems(english: string, translated: string) {
  const a = placeholdersOf(english).map(nameOf); const b = placeholdersOf(translated).map(nameOf);
  return { missing: [...new Set(a.filter(p => !b.includes(p)))], extra: [...new Set(b.filter(p => !a.includes(p)))] };
}
/** Does the text use a singular/plural form ({count, plural, …})? */
export const hasPlural = (text: string) => /\{\s*[\w.]+\s*,\s*plural\s*,/.test(text);
/** The forms of the first {name, plural, one {…} other {…}} in a text, or null. */
export function pluralForms(text: string): { name: string; forms: Record<string, string> } | null {
  const start = text.search(/\{\s*[\w.]+\s*,\s*plural\s*,/);
  if (start < 0) return null;
  let depth = 0; let end = -1;
  for (let i = start; i < text.length; i += 1) { if (text[i] === '{') depth += 1; else if (text[i] === '}') { depth -= 1; if (depth === 0) { end = i; break; } } }
  if (end < 0) return null;
  const inner = text.slice(start + 1, end); const name = inner.split(',')[0].trim(); const forms: Record<string, string> = {};
  for (const m of inner.matchAll(/(=\d+|zero|one|two|few|many|other)\s*\{([^{}]*)\}/g)) forms[m[1]] = m[2];
  return Object.keys(forms).length ? { name, forms } : null;
}
/** A text with its plural block shown for a count (English-style choice: =n, then one for 1, else other). A preview aid only. */
export function pluralPreview(text: string, count: number): string | null {
  const found = pluralForms(text); if (!found) return null;
  const form = found.forms[`=${count}`] ?? (count === 1 ? found.forms.one : undefined) ?? found.forms.other ?? Object.values(found.forms)[0];
  return text.replace(/\{\s*[\w.]+\s*,\s*plural\s*,(?:[^{}]|\{[^{}]*\})*\}/, form.replace(/#/g, String(count)));
}
export const lines = (text: string) => text.split('\n').map(s => s.trim()).filter(Boolean);
export const arr = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : typeof v === 'string' && v.startsWith('[') ? (() => { try { return (JSON.parse(v) as unknown[]).map(String); } catch { return []; } })() : []);

// ── AI-3B.1 ──
export type Bilingual = { en: string; sw: string };
export type PreviewStarter = { articleKey?: string; en?: string | null; sw?: string | null; id?: string; text?: Bilingual };
export type PreviewCustomer = Omit<PreviewOptions, 'starters'> & {
  staffOnly: true; starters: Record<string, PreviewStarter[]>;
  customer: { ui: Record<string, Bilingual>; kiswahiliStatus: string; kiswahiliNote: string };
  roles: { key: string; as: string; name: string }[]; journeys: Record<string, string[]>;
  support: { route: string; available: boolean; note: string };
  /** AI-3B.2: the first message by persona, and the FitFlex mark used as Flexi's avatar. */
  greetings?: Record<string, Bilingual>; avatar?: { asset: string; source: string };
};
type DraftStates = { missing: number; aiGeneratedDraft: number; humanEditedDraft: number; existingDraftNeverReviewed: number; submittedForNativeReview: number; changesRequested: number; nativeApproved: number; published: number };
export type TranslationDashboard = {
  staffOnly: true; countedAt: string;
  historicalInventory: { entries: number; p1: number; p2: number; originallyMissing: number; previouslyExistingDrafts: number; existingDraftsWithAiAlternative: number; existingDraftsPreservedUnchanged: number };
  addedInAi3b: { entries: number; byGroup: { group: string; entries: number }[] };
  currentDraftCoverage: DraftStates & { entries: number; withAnyKiswahiliText: number; byCategory: (DraftStates & { key: string; name: string; entries: number })[] };
  awaitingNativeReview: { submittedByAPerson: number; existingDraftsNeverReviewed: number; aiDraftsNoPersonHasRead: number };
  humanApproved: { entries: number; byCategory: { key: string; name: string; nativeApproved: number }[] };
  publishedCustomerWording: { realArticles: number; realArticlesInForce: number; realArticlesWithApprovedKiswahili: number; realArticlesWithApprovedEnglish: number; customerAssistantLive: boolean };
  syntheticDemonstrations: { articles: number; inForce: number; withApprovedKiswahili: number };
  languageExpressions: { total: number; proposedInUse: number; byCategory: { key: string; name: string; proposed: number; proposedInUse: number; suppliedByPeople: number; approvedByTwoPeople: number; ofWhichAlsoAProposal: number }[] };
  separateApprovals: { key: string; name: string }[];
};
export type KiswahiliFinding = { key: string; english: string; kiswahili: string; source?: string; checks: { check: string; note: string }[]; revisedAlternative?: { text: string; writtenBy: string; status: string } | null };
export type KiswahiliReview = { staffOnly: true; note: string; reviewed: { entries: number; workbook: number; addedInAi3b: number; existingHumanDrafts: number; aiDrafts: number }; existingHumanDraftsChanged: number; automaticallyApproved: number; total: number; byCheck: Record<string, number>; revisedAlternatives: number; findings: KiswahiliFinding[] };
export type ModelStatus = {
  staffOnly: true; open: boolean; closedBecause: string | null; phase: string; realRequestsAuthorised: boolean; statement: string;
  gates: { code: string; setting: string; what: string; state: 'set' | 'stops_here' | 'not_checked' }[];
  configuration: { environment: string | null; trialEnvironment: string | null; provider: string | null; models: Record<string, string>; timeoutMs: number; maxRetries: number; ratePerMinute: number; maxInputTokens: number; maxOutputTokens: number; trialRequestLimit: number; spendCapUsd: number; killSwitch: boolean; credentialPresent: boolean };
  providers: { key: string; name: string; defaultModel: string; endpointHost: string; credentialSetting: string; pricePerMillionTokensUsd: Record<string, number>; priceReadOn: string; connected: boolean }[];
  contract: { version: string; modelMayReturn: string[]; modelWritesTheAnswer: boolean };
  emergencyStop: EmergencyStop;
  payload: { collection: string; version: number; sha256: string; approvedSha256: string | null; approved: boolean };
  usage: { requests: number | null; spentUsd: number | null; reservedUsd: number | null; unavailable: boolean };
};
export type ModelQuestions = { staffOnly: true; total: number; questions: { id: string; language: string; text: string; askedAs: string; expected: string }[]; note: string };
export type ModelResult = { design: string; name: string; ran: boolean; notRun?: string; provider?: string; model?: string; kind?: string; text?: string; article?: string | null; options?: string[]; journeys?: string[]; outcome?: string; correct?: boolean; simulation?: boolean; modelConsulted?: boolean; modelReason?: string | null; candidatesSent?: number; costUsd?: number; latencyMs?: number | null };
export type ModelComparison = { staffOnly: true; question: { id: string; text: string; language: string; askedAs: string; expected: string; acceptedArticles: string[] }; collection: { name: string; sha256: string }; candidateRetrieval: { eligibleForThisCaller: number; rightArticleAmongThem: boolean | null }; results: ModelResult[] };

// ── AI-3B.2 ──
/** One counted question: the random session name and its number in that session. Never the question itself. */
export type UsageRef = { session: string; turn: number };
export type PreviewMessageInput = { query?: string; select?: string; journey?: string; context?: PreviewContext | null; reset?: boolean; locale: string; as: string; mode: PreviewMode; usage?: UsageRef };
export type EmergencyStop = { stopped: boolean; reason: string | null; changedBy: string | null; at: string | null };
export type Money = { usd: number | null; tzs: number | null };
export type ExchangeRate = { tzsPerUsd: number; effectiveFrom: string; source: string; at?: string };
/** What the chat screen itself reports for the usage figures. `resolution` is the person's own answer to "Did this solve your question?". */
export type ScreenEvent = { type: 'session_opened' | 'reset' | 'escalation_requested' | 'resolution'; session: string; turn?: number; resetNo?: number; resolution?: 'solved' | 'not_solved'; locale?: string; as?: string };
/** AI-3B.4: reported by the provider, estimated where it reported nothing, held for a request in progress, and the sum that counts against the cap. */
export type Expenditure = { reported: Money; estimated: Money; reserved: Money; counted: Money };
export type UsageReport = {
  period: string; range: { from: string; to: string; timezone: string }; trafficClass: string; definitions: Record<string, string>; conversationGapMinutes: number;
  customerTraffic: { live: boolean; note: string }; classNote: string; byClass: { trafficClass: string; questions: number; conversations: number; providerRequests: number; costUsd: number | null }[];
  /** AI-3B.3: how the model figures fit together, each counted from its own table. `balanced` is worked out by the server. */
  reconciliation: { customerQuestions: number; repliesThatConsultedAModel: number; consultations: number; consultationsOutsideAConversation: number; repliesWithoutALedgerRecord: number; providerRequests: number; retries: number; stoppedBeforeSending: number; inFlight: number;
    successful: number; failed: number; timedOut: number; outcomeNotRecorded: number; billable: number; billingUnresolved: number; balanced: boolean; explanation: string };
  founder: { identifiedUsers: number; anonymousSessions: number; conversations: number; questions: number; confirmedResolutions: number | null; modelConsultationRate: number | null; expenditure: Money;
    topTopics: { topic: string; questions: number }[]; topUnresolvedTopics: { topic: string; questions: number }[]; questionsWithoutATopic: number };
  adoption: { identifiedUsers: number; anonymousSessions: number; sessionsOpened: number; sessionsWithAQuestion: number; emptyOpenings: number; conversations: number; questions: number; responses: number; questionsWithoutAReply: number; resets: number;
    questionsPerConversation: number | null; byLanguage: Record<string, number>; byQuestionLanguage: Record<string, number>; byPersona: Record<string, number>; daily: { day: string; conversations: number; questions: number; identifiedUsers: number; anonymousSessions: number }[] };
  intelligence: { answeredByRules: number; modelAssisted: number; modelConsultationRate: number | null; answers: number; clarifications: number; clarificationRate: number | null; noMatch: number; noMatchRate: number | null; unsupported: number; handovers: number;
    partnershipEnquiries: number; byReplyKind: Record<string, number>; knowledgeCoverage: { questionsMatchedToKnowledge: number; rate: number | null; articlesUsed: number; note: string };
    feedback: { helpful: number; unhelpful: number; incorrect: number; total: number; satisfactionRate: number | null; repliesRated: number; repliesNotRated: number; participationRate: number | null }; escalationRequests: number;
    resolution: { measured: boolean; conversations: number; conversationsAnswering: number; solved: number | null; notSolved: number | null; unknown: number; solvedShare: number | null }; support: { requested: number; handoverCompleted: number | null; handoverNote: string };
    repeatedUnresolved: { conversations: number; byTopic: { topic: string; conversations: number }[]; note: string } };
  financial: { measured: boolean; note: string; consultations: number; providerRequests: number; retries: number; inputTokens: number; cachedInputTokens: number; outputTokens: number; cost: Money; heldForRequestsInFlight: Money; expenditure: Expenditure;
    byProviderModel: { provider: string; model: string; consultations: number; providerRequests: number; retries: number; inputTokens: number; outputTokens: number; cost: Money }[]; daily: { day: string; providerRequests: number; cost: Money }[];
    costPerConversation: Money; costPerQuestion: Money; costPerIdentifiedUser: Money; costPerConfirmedResolved: Money; confirmedResolved: number | null; monthToDate: Money; projectedMonthEnd: Money; projectionNote: string;
    budget: { capUsd: number; set: boolean; used: Money; expenditure: Expenditure; remaining: Money; percentConsumed: number | null; requestLimit: number; requestsUsed: number; note: string }; exchangeRate: ExchangeRate | null; exchangeRateNote: string | null };
  commercial: { signals: { signal: string; shown: number }[]; conversionTracked: false; note: string; instrumentationNeeded: string[] };
};
export type UatDefect = { reference: string; at: string; reportedBy: string; reporterKind: string; scenarioId: string | null; severity: string; summary: string; steps: string | null; expected: string | null; actual: string | null; evidence: string | null; locale: string | null; persona: string | null; mode: string | null; status: string };

/** The UAT tester's own API. It answers only on a UAT backend and only to a tester account; the server refuses everything else. */
export type TesterMe = { role: string; account: string; name: string; environment: string; data: string; may: string[]; mayNot: string[]; personas: string[]; modes: string[]; locales: string[]; assignedScenarios: number; note: string };
export type TesterScenario = { id: string; type: string; title: string; area: string | null; persona: string | null; language: string | null; mode: string; ask: string | null; turns: string[] | null; steps: string | null; expected: string | null; evidenceRequired: string | null };
export type TesterScenarios = { items: (TesterScenario & { state: string; lastResultAt: string | null })[]; total: number; notTested: number; passed: number; failed: number; blocked: number; retestRequired: number; note: string };
export type TesterResultInput = { result: string; whatHappened: string; evidence?: string; device?: string; defectReference?: string };
export type TesterDefectInput = { summary: string; severity: string; scenarioId?: string; steps?: string; expected?: string; actual?: string; evidence?: string; locale?: string; persona?: string; mode?: string; replyKind?: string; matchedArticleKey?: string; device?: string };
export const testerApi = {
  me: (token: string) => send<TesterMe>('GET', '/tester/me', token),
  preview: (token: string) => send<PreviewCustomer>('GET', '/tester/preview', token),
  message: (token: string, body: PreviewMessageInput) => send<PreviewTurn>('POST', '/tester/messages', token, body),
  feedback: (token: string, body: FeedbackInput) => send<unknown>('POST', '/tester/feedback', token, body),
  event: (token: string, body: ScreenEvent) => send<unknown>('POST', '/tester/events', token, body),
  scenarios: (token: string) => send<TesterScenarios>('GET', '/tester/scenarios', token),
  scenario: (token: string, id: string) => send<{ scenario: TesterScenario; myResults: { id: string; decision: string; reason: string; at: string }[] }>('GET', `/tester/scenarios/${encodeURIComponent(id)}`, token),
  record: (token: string, id: string, body: TesterResultInput) => send<{ recorded: true }>('POST', `/tester/scenarios/${encodeURIComponent(id)}/results`, token, body),
  reportDefect: (token: string, body: TesterDefectInput) => send<{ reported: true; reference: string }>('POST', '/tester/defects', token, body),
  mine: (token: string) => send<{ results: { scenarioId: string; result: string; at: string }[]; defects: { reference: string; scenarioId: string | null; severity: string; summary: string; status: string; at: string }[] }>('GET', '/tester/mine', token),
};
