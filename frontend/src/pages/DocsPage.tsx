import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  HelpCircle,
  LifeBuoy,
  Lightbulb,
  RefreshCw,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { getErrorMessage, supportApi } from '../api';
import { DocFaq, DocSection } from '../types';

export const DocsPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const targetSection = searchParams.get('section') || '';
  const targetArticle = searchParams.get('article') || '';

  const [sections, setSections] = useState<DocSection[]>([]);
  const [faqs, setFaqs] = useState<DocFaq[]>([]);
  const [totalArticles, setTotalArticles] = useState(0);
  const [totalFaqs, setTotalFaqs] = useState(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSectionId, setSelectedSectionId] = useState<string>('ALL');
  const [selectedFaqCategory, setSelectedFaqCategory] = useState<string>('ALL');
  const [expandedFaqIds, setExpandedFaqIds] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDocs = useCallback(async (q?: string) => {
    setLoading(true);
    setError(null);
    try {
      const data = await supportApi.getDocs(q?.trim() || undefined);
      setSections(Array.isArray(data.sections) ? data.sections : []);
      setFaqs(Array.isArray(data.faqs) ? data.faqs : []);
      setTotalArticles(data.total_articles || 0);
      setTotalFaqs(data.total_faqs || 0);
    } catch (err) {
      setError(getErrorMessage(err, 'Unable to load NockBill documentation.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadDocs(searchQuery);
    }, 180);
    return () => clearTimeout(timer);
  }, [searchQuery, loadDocs]);

  useEffect(() => {
    if (targetSection) {
      setSelectedSectionId(targetSection);
    }
  }, [targetSection]);

  useEffect(() => {
    if (loading || !targetArticle) return;
    const el = document.getElementById(`doc-article-${targetArticle}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [loading, targetArticle]);

  const faqCategories = useMemo(() => {
    const cats = Array.from(new Set(faqs.map((f) => f.category)));
    return ['ALL', ...cats];
  }, [faqs]);

  const visibleSections = useMemo(() => {
    if (selectedSectionId === 'ALL' || selectedSectionId === 'FAQS') {
      return selectedSectionId === 'FAQS' ? [] : sections;
    }
    return sections.filter((s) => s.id === selectedSectionId);
  }, [sections, selectedSectionId]);

  const visibleFaqs = useMemo(() => {
    if (selectedFaqCategory === 'ALL') return faqs;
    return faqs.filter((f) => f.category === selectedFaqCategory);
  }, [faqs, selectedFaqCategory]);

  const toggleFaq = (faqId: string) => {
    setExpandedFaqIds((prev) => ({ ...prev, [faqId]: !prev[faqId] }));
  };

  return (
    <div className="max-w-[1380px] mx-auto px-3 sm:px-6 py-4 sm:py-6 space-y-5">
      {/* Hero Header */}
      <div className="rounded-3xl bg-gradient-to-r from-emerald-950 via-emerald-900 to-slate-900 text-white p-5 sm:p-7 border border-emerald-800/60 shadow-lg">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 px-2.5 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/35 text-[10px] font-mono font-bold uppercase tracking-wider text-emerald-200">
              <BookOpen className="w-3.5 h-3.5" />
              <span>NockBill Knowledge Base • {totalArticles} Guides &amp; {totalFaqs} FAQs</span>
            </div>
            <h1 className="text-xl sm:text-2xl font-black tracking-tight">
              Complete Store Documentation &amp; How-To Guides
            </h1>
            <p className="text-xs sm:text-sm text-emerald-100/85 max-w-2xl">
              Step-by-step instructions for every NockBill workflow — from Split Payments, FEFO Batch Selection &amp; WhatsApp PDFs to GST Reports, Tally Exports, and Staff Permissions.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Link
              to="/support"
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white text-emerald-950 hover:bg-emerald-50 font-black text-xs shadow-md transition-all"
            >
              <Sparkles className="w-4 h-4 text-emerald-700" />
              <span>Ask AI Support Chatbot</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>

        {/* Search Docs & FAQs */}
        <div className="mt-4 relative max-w-2xl">
          <label htmlFor="docs-search-input" className="sr-only">
            Search documentation, how-to guides, shortcuts, and FAQs
          </label>
          <Search className="w-4 h-4 text-emerald-300 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            id="docs-search-input"
            type="search"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setSelectedSectionId('ALL');
            }}
            placeholder="Search any feature, shortcut, or issue (e.g. Split Payment, F9, Tally XML, FEFO batch, Form O)..."
            className="w-full h-10 pl-10 pr-10 rounded-xl bg-slate-950/70 border border-emerald-500/40 text-xs sm:text-sm text-white placeholder:text-emerald-200/50 focus:outline-none focus:ring-2 focus:ring-emerald-400"
          />
          {searchQuery && (
            <button
              type="button"
              aria-label="Clear documentation search"
              onClick={() => setSearchQuery('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-emerald-300 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Error State */}
      {error && (
        <div role="alert" className="rounded-2xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/50 p-4 flex items-center justify-between gap-3 text-xs text-rose-800 dark:text-rose-200">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void loadDocs(searchQuery)}
            className="px-3 py-1.5 rounded-lg bg-rose-600 text-white font-bold flex items-center gap-1 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Retry</span>
          </button>
        </div>
      )}

      {/* Main Content Layout: Section Navigator + Docs Articles & FAQs */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Sticky Navigator */}
        <aside className="lg:col-span-3 lg:sticky lg:top-20 space-y-2">
          <div className="rounded-2xl border border-outline-variant/30 dark:border-slate-800 bg-surface-container-lowest dark:bg-slate-900 p-3 shadow-xs">
            <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-on-surface-variant dark:text-slate-400 px-2 block mb-2">
              Documentation Modules
            </span>
            <nav className="mobile-tab-strip lg:flex-col gap-1">
              <button
                type="button"
                onClick={() => setSelectedSectionId('ALL')}
                className={`w-full text-left px-3 py-2 rounded-xl text-xs font-bold transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                  selectedSectionId === 'ALL'
                    ? 'bg-emerald-700 text-white shadow-xs'
                    : 'text-on-surface dark:text-slate-200 hover:bg-surface-container-low dark:hover:bg-slate-800'
                }`}
              >
                <span className="truncate">All Docs &amp; FAQs</span>
                <span className="text-[10px] font-mono opacity-80">{totalArticles}</span>
              </button>
              {sections.map((sec) => (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => setSelectedSectionId(sec.id)}
                  className={`w-full text-left px-3 py-2 rounded-xl text-xs font-semibold transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                    selectedSectionId === sec.id
                      ? 'bg-emerald-700 text-white shadow-xs font-bold'
                      : 'text-on-surface-variant dark:text-slate-300 hover:bg-surface-container-low dark:hover:bg-slate-800'
                  }`}
                >
                  <span className="truncate">{sec.title}</span>
                  <span className="text-[10px] font-mono opacity-75 shrink-0">{sec.articles.length}</span>
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  setSelectedSectionId('FAQS');
                  const faqEl = document.getElementById('docs-faqs-section');
                  if (faqEl) faqEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }}
                className={`w-full text-left px-3 py-2 rounded-xl text-xs font-bold transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                  selectedSectionId === 'FAQS'
                    ? 'bg-amber-600 text-white shadow-xs'
                    : 'text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40'
                }`}
              >
                <span className="flex items-center gap-1.5 truncate">
                  <HelpCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>FAQs ({totalFaqs})</span>
                </span>
                <ChevronRight className="w-3.5 h-3.5 shrink-0" />
              </button>
            </nav>
          </div>
        </aside>

        {/* Right Documentation Cards + FAQs */}
        <div className="lg:col-span-9 space-y-6">
          {loading ? (
            <div className="space-y-4">
              {[1, 2, 3].map((idx) => (
                <div
                  key={`doc-skel-${idx}`}
                  className="rounded-2xl border border-outline-variant/30 dark:border-slate-800 bg-surface-container-lowest dark:bg-slate-900 p-5 space-y-3"
                >
                  <div className="skeleton-shimmer h-5 w-64 rounded-lg" />
                  <div className="skeleton-shimmer h-4 w-full rounded-lg" />
                  <div className="skeleton-shimmer h-20 w-full rounded-xl" />
                </div>
              ))}
            </div>
          ) : (
            <>
              {visibleSections.map((section) => (
                <section key={section.id} className="space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-outline-variant/30 dark:border-slate-800 pb-2">
                    <div>
                      <h2 className="text-base sm:text-lg font-black text-on-surface dark:text-white">
                        {section.title}
                      </h2>
                      <p className="text-xs text-on-surface-variant dark:text-slate-400">
                        {section.subtitle}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => navigate(section.route)}
                      className="self-start sm:self-auto px-3 py-1.5 rounded-lg border border-emerald-300 dark:border-emerald-700 text-[11px] font-bold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <span>Go to Module</span>
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  </div>

                  <div className="space-y-4">
                    {section.articles.map((article) => {
                      const isHighlighted = targetArticle === article.id;
                      return (
                        <article
                          key={article.id}
                          id={`doc-article-${article.id}`}
                          className={`rounded-2xl border bg-surface-container-lowest dark:bg-slate-900 p-4 sm:p-5 space-y-3 shadow-xs transition-all ${
                            isHighlighted
                              ? 'border-emerald-500 ring-2 ring-emerald-500/35'
                              : 'border-outline-variant/30 dark:border-slate-800'
                          }`}
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="space-y-1">
                              <span className="inline-block px-2 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                                {article.badge}
                              </span>
                              <h3 className="text-sm sm:text-base font-black text-on-surface dark:text-white">
                                {article.title}
                              </h3>
                            </div>
                            <button
                              type="button"
                              onClick={() => navigate(article.route)}
                              className="px-2.5 py-1 rounded-lg bg-surface-container-low dark:bg-slate-800 border border-outline-variant/30 dark:border-slate-700 text-[11px] font-bold text-emerald-700 dark:text-emerald-300 hover:border-emerald-500 inline-flex items-center gap-1 cursor-pointer shrink-0"
                            >
                              <span>Open Screen</span>
                              <ArrowRight className="w-3 h-3" />
                            </button>
                          </div>

                          <p className="text-xs sm:text-[13px] text-on-surface-variant dark:text-slate-300 leading-relaxed">
                            {article.summary}
                          </p>

                          {article.steps && article.steps.length > 0 && (
                            <div className="rounded-xl bg-surface-container-low dark:bg-slate-800/70 border border-outline-variant/25 dark:border-slate-700/70 p-3.5 space-y-2">
                              <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-300 block">
                                How To Do It (Step-By-Step)
                              </span>
                              <ol className="space-y-1.5 text-xs text-on-surface dark:text-slate-200 list-decimal list-inside">
                                {article.steps.map((step, idx) => (
                                  <li key={`${article.id}-step-${idx}`} className="leading-relaxed">
                                    <span>{step}</span>
                                  </li>
                                ))}
                              </ol>
                            </div>
                          )}

                          {article.tips && article.tips.length > 0 && (
                            <div className="rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/60 p-3 flex items-start gap-2 text-xs text-amber-950 dark:text-amber-200">
                              <Lightbulb className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                              <div className="space-y-1">
                                {article.tips.map((tip, tIdx) => (
                                  <p key={`${article.id}-tip-${tIdx}`} className="leading-snug">
                                    {tip}
                                  </p>
                                ))}
                              </div>
                            </div>
                          )}
                        </article>
                      );
                    })}
                  </div>
                </section>
              ))}

              {/* Dedicated FAQs Section */}
              {(selectedSectionId === 'ALL' || selectedSectionId === 'FAQS') && (
                <section id="docs-faqs-section" className="space-y-4 pt-2">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-outline-variant/30 dark:border-slate-800 pb-2">
                    <div className="flex items-center gap-2">
                      <HelpCircle className="w-5 h-5 text-amber-600 dark:text-amber-400" />
                      <div>
                        <h2 className="text-base sm:text-lg font-black text-on-surface dark:text-white">
                          Frequently Asked Questions (FAQs)
                        </h2>
                        <p className="text-xs text-on-surface-variant dark:text-slate-400">
                          Quick answers to common counter billing, GST, WhatsApp, batch, and staff access questions.
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* FAQ Category Pills */}
                  <div className="flex flex-wrap gap-1.5">
                    {faqCategories.map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setSelectedFaqCategory(cat)}
                        className={`px-3 py-1 rounded-full text-[11px] font-bold cursor-pointer transition-colors ${
                          selectedFaqCategory === cat
                            ? 'bg-emerald-700 text-white'
                            : 'bg-surface-container-low dark:bg-slate-800 text-on-surface-variant dark:text-slate-300 border border-outline-variant/30 dark:border-slate-700'
                        }`}
                      >
                        {cat === 'ALL' ? 'All Questions' : cat}
                      </button>
                    ))}
                  </div>

                  {visibleFaqs.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-outline-variant/40 dark:border-slate-700 p-6 text-center text-xs text-on-surface-variant dark:text-slate-400">
                      No FAQs matched &ldquo;{searchQuery}&rdquo;. Try clearing your search or ask our AI Support Assistant on `/support`.
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {visibleFaqs.map((faq) => {
                        const isOpen = expandedFaqIds[faq.id] !== false;
                        return (
                          <div
                            key={faq.id}
                            className="rounded-2xl border border-outline-variant/30 dark:border-slate-800 bg-surface-container-lowest dark:bg-slate-900 overflow-hidden"
                          >
                            <button
                              type="button"
                              onClick={() => toggleFaq(faq.id)}
                              aria-expanded={isOpen}
                              className="w-full px-4 py-3 text-left flex items-center justify-between gap-3 hover:bg-surface-container-low dark:hover:bg-slate-800/60 transition-colors cursor-pointer"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <span className="px-2 py-0.5 rounded-full text-[9px] font-mono font-bold uppercase bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 shrink-0">
                                  {faq.category}
                                </span>
                                <span className="text-xs sm:text-sm font-bold text-on-surface dark:text-white">
                                  {faq.question}
                                </span>
                              </div>
                              <ChevronDown
                                className={`w-4 h-4 text-on-surface-variant dark:text-slate-400 shrink-0 transition-transform ${
                                  isOpen ? 'rotate-180' : ''
                                }`}
                              />
                            </button>
                            {isOpen && (
                              <div className="px-4 pb-3.5 pt-1 border-t border-outline-variant/20 dark:border-slate-800/80 space-y-2">
                                <p className="text-xs sm:text-[13px] text-on-surface-variant dark:text-slate-300 leading-relaxed">
                                  {faq.answer}
                                </p>
                                <div className="flex flex-wrap items-center gap-2 pt-1">
                                  <button
                                    type="button"
                                    onClick={() => navigate(faq.route)}
                                    className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    <span>Open Related Feature</span>
                                    <ArrowRight className="w-3 h-3" />
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              )}

              {/* Bottom Escalation Callout */}
              <div className="rounded-2xl border border-emerald-300/70 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/30 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
                  <div>
                    <h3 className="text-xs sm:text-sm font-black text-on-surface dark:text-white">
                      Still need personalized store help?
                    </h3>
                    <p className="text-xs text-on-surface-variant dark:text-slate-300 mt-0.5">
                      Chat with our Docs-grounded AI Support Assistant or send an unresolved ticket straight to the NockBill Admin Portal.
                    </p>
                  </div>
                </div>
                <Link
                  to="/support"
                  className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs shrink-0"
                >
                  <LifeBuoy className="w-4 h-4" />
                  <span>Open Support &amp; AI Chat</span>
                </Link>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
