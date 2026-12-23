'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  MessageCircle,
  Send,
  ThumbsDown,
  ThumbsUp,
  UserRound,
  X,
} from 'lucide-react';
import {
  SUPPORT_CHAT_SUGGESTIONS,
  askSupport,
  createEntry,
  escalateToSupport,
  getSupportSessionId,
  loadSupportHistory,
  rateSupportAnswer,
  saveSupportHistory,
  type SupportChatEntry,
} from '@/lib/support-chat';

const GREETING =
  'Hi! I’m the Arbitra assistant. Ask me about escrow, disputes, payments, fees or your account.';

/**
 * AI support chat (#570): a launcher in the corner of every page that opens a
 * chat panel. Answers come from the support assistant; any conversation can
 * be handed over to the human support team.
 */
export function SupportChatWidget() {
  const [open, setOpen] = useState(false);
  const [entries, setEntries] = useState<SupportChatEntry[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [escalating, setEscalating] = useState(false);
  const [escalationEmail, setEscalationEmail] = useState('');
  const [escalationBusy, setEscalationBusy] = useState(false);
  const [error, setError] = useState('');
  const sessionRef = useRef<string>('');
  const listRef = useRef<HTMLOListElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const launcherRef = useRef<HTMLButtonElement>(null);
  const loadedRef = useRef(false);

  const openChat = () => {
    if (!loadedRef.current) {
      loadedRef.current = true;
      sessionRef.current = getSupportSessionId();
      setEntries(loadSupportHistory());
    }
    setOpen(true);
  };

  const closeChat = () => {
    setOpen(false);
    launcherRef.current?.focus();
  };

  useEffect(() => {
    if (loadedRef.current) saveSupportHistory(entries);
  }, [entries]);

  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        launcherRef.current?.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open]);

  useEffect(() => {
    listRef.current?.lastElementChild?.scrollIntoView({ block: 'end' });
  }, [entries, open, escalating]);

  const lastQuestion =
    [...entries].reverse().find((entry) => entry.role === 'user')?.content ??
    '';

  const send = async (text: string) => {
    const message = text.trim();
    if (!message || sending) return;
    const userEntry = createEntry('user', message);
    const history = entries;
    setEntries((current) => [...current, userEntry]);
    setInput('');
    setError('');
    setSending(true);
    try {
      const reply = await askSupport(sessionRef.current, message, history);
      setEntries((current) => [
        ...current,
        createEntry('assistant', reply.answer, {
          messageId: reply.messageId,
          links: reply.links,
          suggestEscalation: reply.suggestEscalation,
          helpful: null,
        }),
      ]);
    } catch {
      setError(
        'The assistant is unavailable right now. You can still contact our support team.',
      );
    } finally {
      setSending(false);
    }
  };

  const rate = async (entry: SupportChatEntry, helpful: boolean) => {
    if (!entry.messageId || entry.helpful != null) return;
    setEntries((current) =>
      current.map((item) => (item.id === entry.id ? { ...item, helpful } : item)),
    );
    try {
      await rateSupportAnswer(sessionRef.current, entry.messageId, helpful);
    } catch {
      // Ratings are best-effort; the answer stays rated locally.
    }
    if (!helpful) setEscalating(true);
  };

  const escalate = async (event: React.FormEvent) => {
    event.preventDefault();
    const question =
      lastQuestion || 'The user asked to talk to the support team.';
    setEscalationBusy(true);
    setError('');
    try {
      const result = await escalateToSupport(
        sessionRef.current,
        question,
        escalationEmail.trim() || undefined,
      );
      setEntries((current) => [
        ...current,
        createEntry('assistant', result.message),
      ]);
      setEscalating(false);
      setEscalationEmail('');
    } catch {
      setError(
        'We couldn’t reach the support team. Please try again in a moment.',
      );
    } finally {
      setEscalationBusy(false);
    }
  };

  return (
    <div className="fixed bottom-4 left-4 z-40 print:hidden">
      {open && (
        <section
          role="dialog"
          aria-modal="false"
          aria-labelledby="support-chat-title"
          className="mb-3 flex h-[min(560px,calc(100vh-6rem))] w-[min(380px,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-white/10 bg-slate-900 text-white shadow-2xl"
        >
          <header className="flex items-center justify-between border-b border-white/10 px-4 py-3">
            <div>
              <h2 id="support-chat-title" className="font-semibold">
                Arbitra support
              </h2>
              <p className="text-xs text-white/60">
                AI assistant · a human is one tap away
              </p>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setEscalating(true)}
                disabled={escalating}
                className="rounded-lg px-2 py-1 text-xs text-white/80 hover:bg-white/10 disabled:opacity-50"
              >
                Talk to a human
              </button>
              <button
                type="button"
                onClick={closeChat}
                aria-label="Close support chat"
                className="rounded-lg p-1.5 hover:bg-white/10"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </header>

          <ol
            ref={listRef}
            aria-live="polite"
            aria-label="Conversation"
            className="flex-1 space-y-3 overflow-y-auto px-4 py-3 text-sm"
          >
            <li className="max-w-[85%] rounded-2xl rounded-tl-sm bg-white/10 px-3 py-2">
              {GREETING}
            </li>
            {entries.map((entry) =>
              entry.role === 'user' ? (
                <li
                  key={entry.id}
                  className="ml-auto max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-tr-sm bg-brand-blue px-3 py-2"
                >
                  <span className="sr-only">You: </span>
                  {entry.content}
                </li>
              ) : (
                <li key={entry.id} className="max-w-[85%]">
                  <div className="whitespace-pre-wrap rounded-2xl rounded-tl-sm bg-white/10 px-3 py-2">
                    <span className="sr-only">Assistant: </span>
                    {entry.content}
                  </div>
                  {entry.links && entry.links.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {entry.links.map((link) => (
                        <Link
                          key={link.href}
                          href={link.href}
                          className="rounded-full border border-white/15 px-2.5 py-0.5 text-xs text-white/80 hover:bg-white/10"
                        >
                          {link.label}
                        </Link>
                      ))}
                    </div>
                  )}
                  {entry.messageId && (
                    <div className="mt-1 flex items-center gap-1 text-xs text-white/50">
                      {entry.helpful == null ? (
                        <>
                          <span>Helpful?</span>
                          <button
                            type="button"
                            onClick={() => void rate(entry, true)}
                            aria-label="This answer was helpful"
                            className="rounded p-1 hover:bg-white/10"
                          >
                            <ThumbsUp className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void rate(entry, false)}
                            aria-label="This answer was not helpful"
                            className="rounded p-1 hover:bg-white/10"
                          >
                            <ThumbsDown
                              className="h-3.5 w-3.5"
                              aria-hidden="true"
                            />
                          </button>
                        </>
                      ) : (
                        <span>Thanks for the feedback.</span>
                      )}
                    </div>
                  )}
                  {entry.suggestEscalation && !escalating && (
                    <button
                      type="button"
                      onClick={() => setEscalating(true)}
                      className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-brand-accent px-3 py-1 text-xs font-semibold text-white"
                    >
                      <UserRound className="h-3.5 w-3.5" aria-hidden="true" />
                      Talk to a human
                    </button>
                  )}
                </li>
              ),
            )}
            {sending && (
              <li role="status" className="text-xs text-white/60">
                Assistant is typing…
              </li>
            )}
          </ol>

          {entries.length === 0 && (
            <div className="flex flex-wrap gap-1.5 px-4 pb-2">
              {SUPPORT_CHAT_SUGGESTIONS.map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  onClick={() => void send(suggestion)}
                  disabled={sending}
                  className="rounded-full border border-white/15 px-3 py-1 text-xs text-white/80 hover:bg-white/10"
                >
                  {suggestion}
                </button>
              ))}
            </div>
          )}

          {error && (
            <p role="alert" className="px-4 pb-2 text-xs text-red-300">
              {error}
            </p>
          )}

          {escalating ? (
            <form
              onSubmit={escalate}
              className="space-y-2 border-t border-white/10 px-4 py-3"
            >
              <p className="text-xs text-white/70">
                We’ll send this conversation to our support team. Leave an
                email if you’d like a reply there.
              </p>
              <label className="block text-xs text-white/70">
                Email (optional)
                <input
                  type="email"
                  value={escalationEmail}
                  onChange={(e) => setEscalationEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="mt-1 w-full rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-sm text-white"
                />
              </label>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setEscalating(false)}
                  className="flex-1 rounded-lg border border-white/15 px-3 py-2 text-sm"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={escalationBusy}
                  className="flex-1 rounded-lg bg-brand-accent px-3 py-2 text-sm font-semibold disabled:opacity-60"
                >
                  {escalationBusy ? 'Sending…' : 'Contact support'}
                </button>
              </div>
            </form>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void send(input);
              }}
              className="flex items-end gap-2 border-t border-white/10 px-3 py-3"
            >
              <label htmlFor="support-chat-input" className="sr-only">
                Your question
              </label>
              <textarea
                id="support-chat-input"
                ref={inputRef}
                rows={1}
                maxLength={1000}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void send(input);
                  }
                }}
                placeholder="Ask a question…"
                className="max-h-28 flex-1 resize-none rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-sm text-white placeholder:text-white/40"
              />
              <button
                type="submit"
                disabled={sending || input.trim().length < 2}
                aria-label="Send"
                className="rounded-xl bg-brand-blue p-2.5 disabled:opacity-50"
              >
                <Send className="h-4 w-4" aria-hidden="true" />
              </button>
            </form>
          )}
          <p className="px-4 pb-2 text-[10px] text-white/40">
            Conversations are saved to improve our answers. Never share
            passwords or wallet secret keys.
          </p>
        </section>
      )}

      <button
        ref={launcherRef}
        type="button"
        onClick={() => (open ? closeChat() : openChat())}
        aria-expanded={open}
        aria-label={open ? 'Close support chat' : 'Open support chat'}
        className="flex h-12 w-12 items-center justify-center rounded-full bg-brand-accent text-white shadow-lg hover:opacity-90"
      >
        {open ? (
          <X className="h-5 w-5" aria-hidden="true" />
        ) : (
          <MessageCircle className="h-5 w-5" aria-hidden="true" />
        )}
      </button>
    </div>
  );
}
