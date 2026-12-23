/**
 * Client for the AI support chat (#570). Backed by
 * backend/src/modules/support (POST /support/chat/*).
 */

import { apiClient } from '@/lib/api-client';

export interface SupportChatLink {
  label: string;
  href: string;
}

export interface SupportChatEntry {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  /** Server id of an assistant answer, used for ratings. */
  messageId?: string;
  links?: SupportChatLink[];
  suggestEscalation?: boolean;
  helpful?: boolean | null;
  createdAt: string;
}

export interface SupportChatReply {
  messageId: string;
  answer: string;
  source: 'knowledge_base' | 'ai' | 'fallback' | 'escalation';
  topic: string | null;
  confidence: number;
  links: SupportChatLink[];
  suggestEscalation: boolean;
}

export const SUPPORT_CHAT_SUGGESTIONS = [
  'How does escrow work?',
  'How do I open a dispute?',
  'What fees do you charge?',
  'How do I add a co-signer?',
];

const SESSION_KEY = 'arbitra_support_chat_session';
const HISTORY_KEY = 'arbitra_support_chat_history';
const MAX_STORED_ENTRIES = 50;

function randomId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

/** Chat session id kept for the browser tab session. */
export function getSupportSessionId(): string {
  if (typeof window === 'undefined') return randomId();
  try {
    const existing = sessionStorage.getItem(SESSION_KEY);
    if (existing) return existing;
    const created = randomId();
    sessionStorage.setItem(SESSION_KEY, created);
    return created;
  } catch {
    return randomId();
  }
}

export function loadSupportHistory(): SupportChatEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = sessionStorage.getItem(HISTORY_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? (parsed as SupportChatEntry[]) : [];
  } catch {
    return [];
  }
}

export function saveSupportHistory(entries: SupportChatEntry[]): void {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.setItem(
      HISTORY_KEY,
      JSON.stringify(entries.slice(-MAX_STORED_ENTRIES)),
    );
  } catch {
    // Storage full or disabled: the chat still works for this page view.
  }
}

export function createEntry(
  role: SupportChatEntry['role'],
  content: string,
  extra: Partial<SupportChatEntry> = {},
): SupportChatEntry {
  return {
    id: randomId(),
    role,
    content,
    createdAt: new Date().toISOString(),
    ...extra,
  };
}

export async function askSupport(
  sessionId: string,
  message: string,
  history: SupportChatEntry[],
): Promise<SupportChatReply> {
  const { data } = await apiClient.post<SupportChatReply>(
    '/support/chat/messages',
    {
      sessionId,
      message,
      history: history.slice(-6).map((entry) => ({
        role: entry.role,
        content: entry.content.slice(0, 2000),
      })),
    },
  );
  return data;
}

export async function rateSupportAnswer(
  sessionId: string,
  messageId: string,
  helpful: boolean,
): Promise<void> {
  await apiClient.post('/support/chat/feedback', {
    sessionId,
    messageId,
    helpful,
  });
}

export async function escalateToSupport(
  sessionId: string,
  question: string,
  email?: string,
): Promise<{ ticketId: string; message: string }> {
  const { data } = await apiClient.post<{ ticketId: string; message: string }>(
    '/support/chat/escalate',
    {
      sessionId,
      question,
      email: email || undefined,
      pageUrl:
        typeof window !== 'undefined'
          ? window.location.pathname.slice(0, 255)
          : undefined,
    },
  );
  return data;
}
