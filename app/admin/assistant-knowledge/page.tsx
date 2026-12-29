'use client';
import { AssistantKnowledge } from '@/components/assistant-knowledge';
import { AI_KNOWLEDGE_ADMIN } from '@/lib/flags';
import NotFound from '../../not-found';

// Flexi · AI Assistant Management for FitFlex staff (AI-2C). Without NEXT_PUBLIC_AI_KNOWLEDGE_ADMIN=true at build time the
// page is the portal's not-found page and makes no request. With it, the server still decides: a person without a knowledge
// permission granted by name sees "no access" (administrators and super-admins included) and no knowledge is requested.
export default function AdminAssistantKnowledgePage() {
  if (!AI_KNOWLEDGE_ADMIN) return <NotFound />;
  return <AssistantKnowledge />;
}
