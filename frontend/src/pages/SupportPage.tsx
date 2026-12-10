import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  BookOpen,
  Bot,
  CheckCircle2,
  Clock,
  LifeBuoy,
  MessageSquare,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  ThumbsUp,
  X,
} from 'lucide-react';
import { getErrorMessage, supportApi } from '../api';
import { useAuth } from '../context/AuthContext';
import { useShop } from '../context/ShopContext';
import { useToast } from '../context/ToastContext';
import {
  SupportAssistantResponse,
  SupportAssistantSuggestedTicket,
  SupportAssistantTurn,
  SupportTicket,
} from '../types';
import { sanitizePhoneInput } from '../utils/formatters';

interface ChatMessageItem {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  response?: SupportAssistantResponse;
  satisfaction?: 'solved' | 'escalated';
}

type TicketStatusFilter = 'ALL' | 'OPEN' | 'IN_PROGRESS' | 'WAITING_ON_CUSTOMER' | 'RESOLVED';

const STATUS_BADGES: Record<string, { label: string; cls: string }> = {
  OPEN: {
    label: 'Open',
    cls: 'bg-sky-100 text-sky-800 dark:bg-sky-950/70 dark:text-sky-300 border-sky-300/70 dark:border-sky-800',
  },
  IN_PROGRESS: {
    label: 'In Progress',
    cls: 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300 border-amber-300/70 dark:border-amber-800',
  },
  WAITING_ON_CUSTOMER: {
    label: 'Reply Needed',
    cls: 'bg-purple-100 text-purple-800 dark:bg-purple-950/70 dark:text-purple-300 border-purple-300/70 dark:border-purple-800',
  },
  RESOLVED: {
    label: 'Resolved',
    cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300 border-emerald-300/70 dark:border-emerald-800',
  },
  CLOSED: {
    label: 'Closed',
    cls: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border-slate-200 dark:border-slate-700',
  },
};

const CATEGORY_OPTIONS = [
  { value: 'BILLING', label: 'POS Billing & Invoices' },
  { value: 'GST_REPORTS', label: 'GST Reports & Tally Export' },
  { value: 'WHATSAPP', label: 'WhatsApp Integration & PDF' },
  { value: 'INVENTORY', label: 'Inventory, Batches & Barcodes' },
  { value: 'SUBSCRIPTION', label: 'Plan & Subscription Renewal' },
  { value: 'HARDWARE', label: 'Printer & Scanner Setup' },
  { value: 'OTHER', label: 'Other Assistance' },
];

const PRIORITY_OPTIONS = [
  { value: 'LOW', label: 'Low' },
  { value: 'MEDIUM', label: 'Medium' },
  { value: 'HIGH', label: 'High' },
  { value: 'URGENT', label: 'Urgent (Counter Blocked)' },
];

const CONTACT_OPTIONS = [
  { value: 'WHATSAPP', label: 'WhatsApp Callback' },
  { value: 'CALL', label: 'Phone Call' },
  { value: 'IN_APP', label: 'In-App Reply Only' },
  { value: 'EMAIL', label: 'Email' },
];

function formatDateTime(iso?: string | null): string {
  if (!iso) return '-';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const SupportPage: React.FC = () => {
  const { user } = useAuth();
  const { settings } = useShop();
  const { showToast } = useToast();

  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [openCount, setOpenCount] = useState(0);
  const [unreadCount, setUnreadCount] = useState(0);
  const [statusFilter, setStatusFilter] = useState<TicketStatusFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [selectedTicketId, setSelectedTicketId] = useState<number | null>(null);

  // Create Ticket Modal state
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('BILLING');
  const [priority, setPriority] = useState('MEDIUM');
  const [preferredContact, setPreferredContact] = useState('WHATSAPP');
  const [requesterPhone, setRequesterPhone] = useState('');
  const [creating, setCreating] = useState(false);

  // Reply state
  const [replyText, setReplyText] = useState('');
  const [sendingReply, setSendingReply] = useState(false);

  // Docs-grounded AI Support Chatbot state
  const [quickPrompts, setQuickPrompts] = useState<string[]>([
    'How do I take Cash + UPI + Partial Khata split payment on one bill?',
    'How does Park / Hold Bill (F9) multi-cart work?',
    'How do automatic WhatsApp invoice PDFs and non-WhatsApp numbers work?',
    'How do I export Tally Prime XML or Busy Excel for my CA?',
  ]);
  const [chatMessages, setChatMessages] = useState<ChatMessageItem[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [askingAi, setAskingAi] = useState(false);
  const chatScrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    supportApi
      .getDocs()
      .then((docs) => {
        if (active && Array.isArray(docs.quick_prompts) && docs.quick_prompts.length > 0) {
          setQuickPrompts(docs.quick_prompts.slice(0, 5));
        }
      })
      .catch(() => {
        // Fallback quick prompts remain active
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [chatMessages, askingAi]);

  const askSupportChatbot = async (rawQuestion: string) => {
    const cleanQ = rawQuestion.trim();
    if (cleanQ.length < 3 || askingAi) {
      if (cleanQ.length < 3) {
        showToast('Please enter at least 3 characters to ask NockBill AI Support.', 'warning');
      }
      return;
    }

    const userMsg: ChatMessageItem = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: cleanQ,
    };
    const historyForApi: SupportAssistantTurn[] = chatMessages.slice(-6).map((m) => ({
      role: m.role,
      content: m.content,
    }));

    setChatMessages((prev) => [...prev, userMsg]);
    setChatInput('');
    setAskingAi(true);

    try {
      const aiRes = await supportApi.askAssistant(cleanQ, historyForApi);
      const botMsg: ChatMessageItem = {
        id: `a-${Date.now()}`,
        role: 'assistant',
        content: aiRes.answer,
        response: aiRes,
      };
      setChatMessages((prev) => [...prev, botMsg]);
    } catch (err) {
      showToast(getErrorMessage(err, 'AI Support Assistant is unavailable right now.'), 'error');
    } finally {
      setAskingAi(false);
    }
  };

  const handleMarkChatSolved = (msgId: string) => {
    setChatMessages((prev) =>
      prev.map((m) => (m.id === msgId ? { ...m, satisfaction: 'solved' } : m))
    );
    showToast('Glad that helped! Let us know anytime if you need anything else.', 'success');
  };

  const handleEscalateFromChat = (msgId: string, suggested?: SupportAssistantSuggestedTicket) => {
    setChatMessages((prev) =>
      prev.map((m) => (m.id === msgId ? { ...m, satisfaction: 'escalated' } : m))
    );
    if (suggested) {
      setSubject(suggested.subject || 'Assistance needed from Support Team');
      setCategory(suggested.category || 'OTHER');
      setPriority(suggested.priority || 'MEDIUM');
      setDescription(suggested.description || '');
    }
    setShowCreateModal(true);
  };

  useEffect(() => {
    const defaultPhone = sanitizePhoneInput(user?.phone || settings.phone || '');
    if (defaultPhone && !requesterPhone) {
      setRequesterPhone(defaultPhone);
    }
  }, [user?.phone, settings.phone, requesterPhone]);

  const loadTickets = useCallback(
    async (preserveId?: number | null) => {
      setLoading(true);
      try {
        const res = await supportApi.list({
          status: statusFilter,
          search: searchQuery.trim() || undefined,
        });
        const list = Array.isArray(res.tickets) ? res.tickets : [];
        setTickets(list);
        setOpenCount(res.open_count || 0);
        setUnreadCount(res.unread_replies_count || 0);
        setSelectedTicketId((prev) => {
          const target = preserveId !== undefined ? preserveId : prev;
          if (target && list.some((t) => t.id === target)) return target;
          return list[0]?.id || null;
        });
      } catch (err) {
        showToast(getErrorMessage(err, 'Failed to load support tickets.'), 'error');
      } finally {
        setLoading(false);
      }
    },
    [statusFilter, searchQuery, showToast]
  );

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadTickets();
    }, 180);
    return () => window.clearTimeout(timer);
  }, [statusFilter, searchQuery, loadTickets]);

  const selectedTicket = useMemo(
    () => tickets.find((t) => t.id === selectedTicketId) || tickets[0] || null,
    [tickets, selectedTicketId]
  );

  const handleSelectTicket = async (ticket: SupportTicket) => {
    setSelectedTicketId(ticket.id);
    if (ticket.unread_by_customer) {
      try {
        const refreshed = await supportApi.get(ticket.id);
        setTickets((prev) => prev.map((t) => (t.id === refreshed.id ? refreshed : t)));
        setUnreadCount((c) => Math.max(0, c - 1));
      } catch {
        // Keep current cached view if mark-read fails
      }
    }
  };

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (subject.trim().length < 4 || description.trim().length < 8) {
      showToast('Please enter a subject and detailed description.', 'warning');
      return;
    }
    setCreating(true);
    try {
      const created = await supportApi.create({
        subject: subject.trim(),
        description: description.trim(),
        category,
        priority,
        preferred_contact: preferredContact,
        requester_phone: requesterPhone.trim() || undefined,
      });
      showToast(`Support ticket ${created.ticket_number} submitted to NockBill team.`, 'success');
      setShowCreateModal(false);
      setSubject('');
      setDescription('');
      await loadTickets(created.id);
    } catch (err) {
      showToast(getErrorMessage(err, 'Unable to submit support ticket.'), 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTicket || replyText.trim().length < 2) return;
    setSendingReply(true);
    try {
      const updated = await supportApi.reply(selectedTicket.id, replyText.trim());
      setTickets((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
      setReplyText('');
      showToast('Reply sent to NockBill support.', 'success');
    } catch (err) {
      showToast(getErrorMessage(err, 'Unable to send reply.'), 'error');
    } finally {
      setSendingReply(false);
    }
  };

  return (
    <div className="max-w-[1380px] mx-auto px-3 sm:px-6 py-4 sm:py-6 space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-emerald-700 text-white flex items-center justify-center shadow-sm">
            <LifeBuoy className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-lg sm:text-2xl font-black text-on-surface dark:text-white tracking-tight">
              Support &amp; Help Desk
            </h1>
            <p className="text-xs text-on-surface-variant dark:text-slate-400">
              Raise a support request to the NockBill Support Team and track updates here.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/docs"
            className="px-3 py-2 rounded-xl border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/50 text-xs font-bold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 flex items-center gap-1.5"
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>Docs &amp; FAQs</span>
          </Link>
          <button
            type="button"
            onClick={() => void loadTickets()}
            disabled={loading}
            className="px-3 py-2 rounded-xl border border-outline-variant/40 dark:border-slate-700 bg-surface-container-lowest dark:bg-slate-900 text-xs font-bold text-on-surface dark:text-slate-200 hover:text-primary flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={() => setShowCreateModal(true)}
            className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Raise Support Ticket</span>
          </button>
        </div>
      </div>

      {/* Docs-Grounded AI Support Chatbot + Escalation Bar */}
      <section
        aria-label="NockBill AI Support Chatbot"
        className="rounded-2xl border border-emerald-300/70 dark:border-emerald-800/70 bg-gradient-to-br from-emerald-50/80 via-white to-slate-50 dark:from-emerald-950/40 dark:via-slate-900 dark:to-slate-950 p-4 sm:p-5 shadow-xs space-y-3.5"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-700 text-white flex items-center justify-center shadow-xs shrink-0">
              <Bot className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm sm:text-base font-black text-on-surface dark:text-white">
                  NockBill AI Support Assistant
                </h2>
                <span className="px-2 py-0.5 rounded-full text-[9px] font-mono font-bold uppercase bg-emerald-100 text-emerald-800 dark:bg-emerald-900/70 dark:text-emerald-200 border border-emerald-300/70 dark:border-emerald-700">
                  Docs &amp; FAQ Grounded
                </span>
              </div>
              <p className="text-[11px] sm:text-xs text-on-surface-variant dark:text-slate-400">
                Ask how any NockBill feature works — if you are still not satisfied, escalate straight to the Admin Portal in 1 click.
              </p>
            </div>
          </div>

          <Link
            to="/docs"
            className="self-start sm:self-auto text-[11px] font-bold text-emerald-700 dark:text-emerald-300 hover:underline inline-flex items-center gap-1 shrink-0"
          >
            <span>Browse Full Docs</span>
            <ArrowRight className="w-3 h-3" />
          </Link>
        </div>

        {/* Quick Question Starter Chips */}
        <div className="flex flex-wrap gap-1.5">
          {quickPrompts.map((prompt) => (
            <button
              key={prompt}
              type="button"
              disabled={askingAi}
              onClick={() => void askSupportChatbot(prompt)}
              className="px-2.5 py-1 rounded-full bg-white dark:bg-slate-800 border border-emerald-200 dark:border-slate-700 text-[11px] font-semibold text-emerald-800 dark:text-emerald-200 hover:border-emerald-500 hover:bg-emerald-50 dark:hover:bg-slate-700 transition-colors cursor-pointer disabled:opacity-50 text-left"
            >
              <Sparkles className="w-3 h-3 inline mr-1 text-emerald-600 dark:text-emerald-400" />
              {prompt}
            </button>
          ))}
        </div>

        {/* Conversation Feed */}
        {chatMessages.length > 0 && (
          <div
            ref={chatScrollRef}
            className="max-h-96 overflow-y-auto space-y-3 rounded-xl bg-white/90 dark:bg-slate-900/90 border border-outline-variant/30 dark:border-slate-800 p-3.5"
          >
            {chatMessages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[92%] sm:max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs space-y-2 ${
                    msg.role === 'user'
                      ? 'bg-emerald-700 text-white shadow-xs'
                      : 'bg-surface-container-low dark:bg-slate-800 border border-outline-variant/25 dark:border-slate-700 text-on-surface dark:text-slate-100'
                  }`}
                >
                  <p className="whitespace-pre-wrap leading-relaxed">{msg.content}</p>

                  {msg.response?.steps && msg.response.steps.length > 0 && (
                    <div className="rounded-xl bg-white/80 dark:bg-slate-900/70 border border-emerald-200/70 dark:border-slate-700 p-2.5 space-y-1">
                      <span className="text-[10px] font-mono font-bold uppercase text-emerald-800 dark:text-emerald-300 block">
                        Step-by-Step Guide
                      </span>
                      <ol className="list-decimal list-inside space-y-1 text-[11px] text-on-surface dark:text-slate-200">
                        {msg.response.steps.map((st, idx) => (
                          <li key={`${msg.id}-s-${idx}`} className="leading-snug">
                            {st}
                          </li>
                        ))}
                      </ol>
                    </div>
                  )}

                  {msg.response?.ticket_status_snapshot && msg.response.ticket_status_snapshot.length > 0 && (
                    <div className="space-y-1.5 pt-1">
                      {msg.response.ticket_status_snapshot.map((tkt) => (
                        <div
                          key={tkt.id}
                          className="rounded-lg bg-white dark:bg-slate-900 border border-outline-variant/30 dark:border-slate-700 px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px]"
                        >
                          <span className="font-mono font-bold text-primary">{tkt.ticket_number}</span>
                          <span className="truncate flex-1">{tkt.subject}</span>
                          <span className="px-2 py-0.5 rounded-full text-[9px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300">
                            {tkt.status}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  {msg.response?.matched_docs && msg.response.matched_docs.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      <span className="text-[10px] font-bold text-on-surface-variant dark:text-slate-400">
                        Related Docs:
                      </span>
                      {msg.response.matched_docs.map((doc) => (
                        <Link
                          key={doc.id}
                          to={`/docs?article=${doc.id}`}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100/80 dark:bg-emerald-950/70 text-[10px] font-bold text-emerald-800 dark:text-emerald-300 hover:underline"
                        >
                          <BookOpen className="w-2.5 h-2.5" />
                          <span>{doc.title}</span>
                        </Link>
                      ))}
                    </div>
                  )}

                  {msg.role === 'assistant' && msg.response && (
                    <div className="pt-2 border-t border-outline-variant/25 dark:border-slate-700/80 flex flex-wrap items-center justify-between gap-2">
                      {msg.satisfaction === 'solved' ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Glad this solved your question!</span>
                        </span>
                      ) : msg.satisfaction === 'escalated' ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-700 dark:text-amber-300">
                          <ShieldAlert className="w-3.5 h-3.5" />
                          <span>Ticket draft opened for NockBill Admin Portal</span>
                        </span>
                      ) : (
                        <>
                          <span className="text-[10px] font-semibold text-on-surface-variant dark:text-slate-400">
                            Did this solve your issue?
                          </span>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleMarkChatSolved(msg.id)}
                              className="px-2.5 py-1 rounded-lg bg-emerald-100 hover:bg-emerald-200 dark:bg-emerald-950/70 dark:hover:bg-emerald-900 text-emerald-900 dark:text-emerald-200 text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <ThumbsUp className="w-3 h-3" />
                              <span>Yes, this solved my issue</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleEscalateFromChat(msg.id, msg.response?.suggested_ticket)}
                              className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer shadow-xs"
                            >
                              <ShieldAlert className="w-3 h-3" />
                              <span>Not Satisfied — Send to Admin Portal</span>
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ))}
            {askingAi && (
              <div className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-300 font-semibold">
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                <span>Searching NockBill Docs &amp; FAQs...</span>
              </div>
            )}
          </div>
        )}

        {/* Chat Question Form */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void askSupportChatbot(chatInput);
          }}
          className="flex flex-col sm:flex-row gap-2"
        >
          <label htmlFor="support-ai-input" className="sr-only">
            Ask NockBill AI Support Assistant a question
          </label>
          <input
            id="support-ai-input"
            type="text"
            maxLength={1000}
            value={chatInput}
            onChange={(e) => setChatInput(e.target.value)}
            placeholder="Ask anything from NockBill Docs (e.g., How to enable auto WhatsApp invoice PDF or Tally export?)..."
            className="flex-1 h-10 px-3.5 rounded-xl border border-emerald-300/80 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-on-surface dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
          />
          <button
            type="submit"
            disabled={askingAi || chatInput.trim().length < 3}
            className="h-10 px-4 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 shrink-0"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{askingAi ? 'Thinking...' : 'Ask AI Support'}</span>
          </button>
        </form>
      </section>

      {/* Summary & Filters */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="p-3.5 rounded-2xl bg-surface-container-lowest dark:bg-slate-900 border border-outline-variant/30 dark:border-slate-800">
          <span className="text-[10px] font-bold uppercase text-on-surface-variant dark:text-slate-400 block">
            Open Tickets
          </span>
          <span className="text-xl font-black font-mono text-on-surface dark:text-white">{openCount}</span>
        </div>
        <div className="p-3.5 rounded-2xl bg-surface-container-lowest dark:bg-slate-900 border border-outline-variant/30 dark:border-slate-800">
          <span className="text-[10px] font-bold uppercase text-purple-700 dark:text-purple-400 block">
            Unread Support Replies
          </span>
          <span className="text-xl font-black font-mono text-purple-700 dark:text-purple-300">{unreadCount}</span>
        </div>
        <div className="p-3.5 rounded-2xl bg-surface-container-lowest dark:bg-slate-900 border border-outline-variant/30 dark:border-slate-800 flex items-center gap-2 text-xs text-emerald-800 dark:text-emerald-300 font-semibold">
          <ShieldCheck className="w-4 h-4 shrink-0" />
          <span>Our support team reviews and resolves every ticket directly.</span>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="bg-surface-container-lowest dark:bg-slate-900 border border-outline-variant/30 dark:border-slate-800 rounded-2xl p-3.5 space-y-3">
        <div className="relative">
          <label htmlFor="support-search-input" className="sr-only">
            Search support tickets
          </label>
          <Search className="w-4 h-4 text-on-surface-variant dark:text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            id="support-search-input"
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by ticket ID (SUP-...), subject, category, or issue..."
            className="w-full h-9 pl-9 pr-3 rounded-xl border border-outline-variant/40 dark:border-slate-700 bg-surface-container-low dark:bg-slate-800 text-xs text-on-surface dark:text-white focus:outline-none focus:ring-2 focus:ring-primary/40"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {(['ALL', 'OPEN', 'IN_PROGRESS', 'WAITING_ON_CUSTOMER', 'RESOLVED'] as TicketStatusFilter[]).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1 rounded-full text-[11px] font-bold cursor-pointer ${
                statusFilter === st
                  ? 'bg-emerald-700 text-white'
                  : 'bg-surface-container-low dark:bg-slate-800 text-on-surface-variant dark:text-slate-300'
              }`}
            >
              {st === 'ALL' ? 'All Tickets' : (STATUS_BADGES[st]?.label || st)}
            </button>
          ))}
        </div>
      </div>

      {/* Main Split View: Ticket List + Thread */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Ticket List */}
        <div className="lg:col-span-5 space-y-2.5">
          {tickets.length === 0 ? (
            <div className="p-8 rounded-2xl bg-surface-container-lowest dark:bg-slate-900 border border-outline-variant/30 dark:border-slate-800 text-center space-y-2">
              <LifeBuoy className="w-8 h-8 text-emerald-600 mx-auto" />
              <p className="text-sm font-bold text-on-surface dark:text-white">No support tickets yet</p>
              <p className="text-xs text-on-surface-variant dark:text-slate-400">
                Click <strong>Raise Support Ticket</strong> above whenever you need help with billing, GST exports, WhatsApp, or printers.
              </p>
            </div>
          ) : (
            tickets.map((t) => {
              const badge = STATUS_BADGES[t.status] || STATUS_BADGES.OPEN;
              const active = selectedTicket?.id === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => void handleSelectTicket(t)}
                  className={`w-full text-left p-3.5 rounded-2xl border transition-all cursor-pointer space-y-1.5 ${
                    active
                      ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-600 shadow-xs'
                      : 'bg-surface-container-lowest dark:bg-slate-900 border-outline-variant/30 dark:border-slate-800 hover:border-emerald-400'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-bold text-primary">
                      {t.ticket_number}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {t.unread_by_customer && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-purple-700 text-white">
                          New Reply
                        </span>
                      )}
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${badge.cls}`}>
                        {badge.label}
                      </span>
                    </div>
                  </div>
                  <p className="text-xs sm:text-sm font-bold text-on-surface dark:text-white line-clamp-1">
                    {t.subject}
                  </p>
                  <div className="flex items-center justify-between text-[10px] text-on-surface-variant dark:text-slate-400">
                    <span>{t.category} • Priority: {t.priority}</span>
                    <span>{formatDateTime(t.last_message_at)}</span>
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Selected Ticket Conversation */}
        <div className="lg:col-span-7">
          {!selectedTicket ? (
            <div className="p-8 rounded-2xl bg-surface-container-lowest dark:bg-slate-900 border border-outline-variant/30 dark:border-slate-800 text-center text-xs text-on-surface-variant dark:text-slate-400">
              Select a ticket to inspect the full conversation thread.
            </div>
          ) : (
            <div className="rounded-2xl bg-surface-container-lowest dark:bg-slate-900 border border-outline-variant/30 dark:border-slate-800 p-4 sm:p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-outline-variant/20 dark:border-slate-800 pb-3">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono text-xs font-black text-primary">
                      {selectedTicket.ticket_number}
                    </span>
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                        (STATUS_BADGES[selectedTicket.status] || STATUS_BADGES.OPEN).cls
                      }`}
                    >
                      {(STATUS_BADGES[selectedTicket.status] || STATUS_BADGES.OPEN).label}
                    </span>
                  </div>
                  <h2 className="text-base font-black text-on-surface dark:text-white mt-1">
                    {selectedTicket.subject}
                  </h2>
                  <p className="text-[11px] text-on-surface-variant dark:text-slate-400 flex flex-wrap items-center gap-3 mt-1">
                    <span className="flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      Created {formatDateTime(selectedTicket.created_at)}
                    </span>
                    {selectedTicket.requester_phone && (
                      <span className="flex items-center gap-1 font-mono">
                        <Phone className="w-3 h-3" />
                        {selectedTicket.requester_phone} ({selectedTicket.preferred_contact})
                      </span>
                    )}
                  </p>
                </div>

                {(selectedTicket.status === 'RESOLVED' || selectedTicket.status === 'CLOSED') && (
                  <span className="px-3 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-300 text-xs font-bold flex items-center gap-1.5 shrink-0">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Resolved by NockBill Support</span>
                  </span>
                )}
              </div>

              {/* Conversation Messages */}
              <div className="space-y-2.5 max-h-96 overflow-y-auto pr-1">
                {selectedTicket.messages.map((m) => {
                  const isAdmin = m.sender_type === 'PLATFORM_ADMIN';
                  return (
                    <div
                      key={m.id}
                      className={`p-3 rounded-xl border text-xs space-y-1 ${
                        isAdmin
                          ? 'bg-emerald-50/80 dark:bg-emerald-950/40 border-emerald-300/80 dark:border-emerald-800'
                          : 'bg-surface-container-low dark:bg-slate-800/60 border-outline-variant/25 dark:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[10px] font-bold">
                        <span className={isAdmin ? 'text-emerald-800 dark:text-emerald-300' : 'text-on-surface-variant dark:text-slate-300'}>
                          {isAdmin ? `NockBill Support (${m.sender_name})` : m.sender_name}
                        </span>
                        <span className="text-slate-400 font-mono">{formatDateTime(m.created_at)}</span>
                      </div>
                      <p className="text-on-surface dark:text-slate-100 whitespace-pre-wrap leading-relaxed">
                        {m.message}
                      </p>
                    </div>
                  );
                })}
              </div>

              {/* Reply Form */}
              <form onSubmit={(e) => void handleSendReply(e)} className="space-y-2 pt-2 border-t border-outline-variant/20 dark:border-slate-800">
                <label htmlFor="support-reply-input" className="block text-[11px] font-bold text-on-surface-variant dark:text-slate-300">
                  Add Follow-Up Reply
                </label>
                <textarea
                  id="support-reply-input"
                  rows={3}
                  maxLength={3000}
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder="Share screenshots details, invoice numbers, or answer the support team..."
                  className="w-full p-2.5 rounded-xl border border-outline-variant/40 dark:border-slate-700 bg-surface-container-low dark:bg-slate-800 text-xs text-on-surface dark:text-white focus:outline-none focus:ring-2 focus:ring-primary/40"
                />
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={sendingReply || replyText.trim().length < 2}
                    className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{sendingReply ? 'Sending...' : 'Send Reply'}</span>
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>
      </div>

      {/* Create Ticket Modal */}
      {showCreateModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-support-ticket-title"
          className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl max-w-lg w-full p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-emerald-600" />
                <h2 id="create-support-ticket-title" className="text-sm font-black text-slate-900 dark:text-white">
                  Raise a NockBill Support Request
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close support request dialog"
                onClick={() => setShowCreateModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleCreateTicket(e)} className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="support-cat" className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Category
                  </label>
                  <select
                    id="support-cat"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
                  >
                    {CATEGORY_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="support-prio" className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Priority
                  </label>
                  <select
                    id="support-prio"
                    value={priority}
                    onChange={(e) => setPriority(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
                  >
                    {PRIORITY_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="support-contact-mode" className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Preferred Contact Mode
                  </label>
                  <select
                    id="support-contact-mode"
                    value={preferredContact}
                    onChange={(e) => setPreferredContact(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
                  >
                    {CONTACT_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="support-phone" className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Callback Mobile Number
                  </label>
                  <input
                    id="support-phone"
                    type="tel"
                    maxLength={15}
                    value={requesterPhone}
                    onChange={(e) => setRequesterPhone(sanitizePhoneInput(e.target.value))}
                    placeholder="10-digit WhatsApp/Call mobile"
                    className="w-full h-9 px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="support-subject" className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Subject
                </label>
                <input
                  id="support-subject"
                  type="text"
                  required
                  minLength={4}
                  maxLength={200}
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="Short summary (e.g., Need help configuring 80mm thermal printer)"
                  className="w-full h-9 px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label htmlFor="support-description" className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Details
                </label>
                <textarea
                  id="support-description"
                  required
                  rows={4}
                  minLength={8}
                  maxLength={3000}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Describe what happened or what support you need..."
                  className="w-full p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 font-bold text-slate-600 dark:text-slate-300 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{creating ? 'Submitting...' : 'Submit Ticket'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
