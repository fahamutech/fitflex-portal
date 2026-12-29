'use client';
import { AssistantTester } from '@/components/assistant-knowledge/tester';
import { FITFLEX_ENV } from '@/lib/api';
import { AI_KNOWLEDGE_ADMIN } from '@/lib/flags';
import { uatSignInAllowed } from '@/lib/uat-sign-in';
import NotFound from '../not-found';

// Flexi · the UAT tester's workspace (AI-3B.2). In a build that is not UAT, test or development, or without
// NEXT_PUBLIC_AI_KNOWLEDGE_ADMIN=true, the page is the portal's not-found page and makes no request. With both, the server
// still decides: it answers only on a UAT backend, only to a tester account, and refuses every other staff route to one.
export default function AssistantTesterPage() {
  if (!AI_KNOWLEDGE_ADMIN || !uatSignInAllowed(FITFLEX_ENV)) return <NotFound />;
  return <AssistantTester />;
}
