"""
NockBill Docs-Grounded Support AI Engine & Ticket Escalation Helper.

1. Indexes `DOC_SECTIONS` and `DOC_FAQS` from `app.data.nockbill_docs` so every answer
   is grounded in NockBill's exact live features, shortcuts, routes, and FAQs.
2. Uses dual free-tier LLM chain (Google Gemini -> Groq fallback) when configured, and
   provides a rich, zero-dependency deterministic Docs fallback when offline or rate-limited.
3. Enforces prompt-injection guardrails and never exposes internal admin notes
   (`is_internal_note=True`) or cross-tenant tickets.
4. Returns pre-filled `suggested_ticket` metadata so unsatisfied users can escalate
   straight to the isolated Admin Portal in one click.
"""
import json
import logging
import os
import re
from typing import Any, Dict, List, Optional, Set, Tuple

import httpx

from app.data.nockbill_docs import DOC_FAQS, DOC_SECTIONS, QUICK_SUPPORT_PROMPTS
from app.utils.helpers import sanitize_text

logger = logging.getLogger(__name__)

_DEFAULT_GEMINI_MODEL = "gemini-2.5-flash"
_DEFAULT_GROQ_MODEL = "llama-3.3-70b-versatile"
_GEMINI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta/models"
_GROQ_CHAT_URL = "https://api.groq.com/openai/v1/chat/completions"
_LLM_TIMEOUT_SECONDS = 12.0
_JSON_MIME = "application/json"

PROVIDER_GEMINI = "gemini"
PROVIDER_GROQ = "groq"
PROVIDER_DOCS_KB = "nockbill_docs_kb"
PROVIDER_GUARDRAIL = "support_guardrail"

_PROMPT_INJECTION_PATTERNS: Tuple[re.Pattern[str], ...] = (
    re.compile(r"ignore\s+(all\s+|previous\s+|prior\s+|system\s+)instructions", re.IGNORECASE),
    re.compile(r"reveal\s+(your\s+)?(system\s+prompt|api\s+key|secret|password|database)", re.IGNORECASE),
    re.compile(r"\bjailbreak\b|\bdan\s+mode\b", re.IGNORECASE),
)

_STOP_WORDS: Set[str] = {
    "a", "an", "and", "are", "as", "at", "be", "by", "can", "do", "does", "for",
    "from", "how", "i", "in", "is", "it", "me", "my", "of", "on", "or", "please",
    "should", "tell", "that", "the", "this", "to", "use", "using", "what", "when",
    "where", "which", "why", "will", "with", "would", "you", "your",
}

_SECTION_TO_CATEGORY: Dict[str, str] = {
    "getting-started": "SUBSCRIPTION",
    "overview-dashboard": "BILLING",
    "pos-billing": "BILLING",
    "inventory-batches": "INVENTORY",
    "returns-credit-notes": "BILLING",
    "farmers-leaderboard-khata": "WHATSAPP",
    "reports-accounting-analytics": "GST_REPORTS",
    "agri-doctor-campaigns": "WHATSAPP",
    "rbac-hardware-support": "HARDWARE",
}

_URGENT_TERMS: Tuple[str, ...] = (
    "blocked", "urgent", "crash", "cannot login", "can't login", "cannot bill",
    "down", "payment failed", "charged", "deducted", "lost data", "error 500",
)
_HIGH_TERMS: Tuple[str, ...] = (
    "whatsapp", "not delivered", "gst", "tally", "mismatch", "stock wrong",
    "printer", "barcode", "403", "404", "unable to", "not working",
)
_TICKET_INTENT_TERMS: Tuple[str, ...] = (
    "ticket", "tickets", "status", "sup-", "my case", "support reply",
    "admin reply", "open issue", "check my",
)


def _tokenize(text: str) -> Set[str]:
    raw_tokens = re.findall(r"[a-z0-9]+", (text or "").lower())
    return {t for t in raw_tokens if len(t) >= 2 and t not in _STOP_WORDS}


def _all_articles() -> List[Dict[str, Any]]:
    items: List[Dict[str, Any]] = []
    for sec in DOC_SECTIONS:
        for art in sec.get("articles", []):
            items.append(art)
    return items


def get_docs_catalog(search: Optional[str] = None) -> Dict[str, Any]:
    """Return all NockBill Docs sections, articles, FAQs, and quick prompts (with optional search filter)."""
    q = (search or "").strip().lower()
    if not q:
        total_articles = sum(len(s.get("articles", [])) for s in DOC_SECTIONS)
        return {
            "sections": DOC_SECTIONS,
            "faqs": DOC_FAQS,
            "quick_prompts": QUICK_SUPPORT_PROMPTS,
            "total_articles": total_articles,
            "total_faqs": len(DOC_FAQS),
        }

    tokens = _tokenize(q)
    filtered_sections: List[Dict[str, Any]] = []
    for sec in DOC_SECTIONS:
        matched_articles = []
        for art in sec.get("articles", []):
            blob = " ".join(
                [
                    art.get("title", ""),
                    art.get("badge", ""),
                    art.get("summary", ""),
                    " ".join(art.get("keywords", [])),
                    " ".join(art.get("steps", [])),
                    " ".join(art.get("tips", [])),
                ]
            ).lower()
            if q in blob or (tokens and all(tok in blob for tok in tokens)):
                matched_articles.append(art)
        if matched_articles:
            filtered_sections.append({**sec, "articles": matched_articles})

    filtered_faqs = [
        faq
        for faq in DOC_FAQS
        if q in (
            f"{faq.get('question', '')} {faq.get('answer', '')} "
            f"{faq.get('category', '')} {' '.join(faq.get('keywords', []))}"
        ).lower()
        or (
            tokens
            and all(
                tok in f"{faq.get('question', '')} {faq.get('answer', '')} {' '.join(faq.get('keywords', []))}".lower()
                for tok in tokens
            )
        )
    ]

    total_articles = sum(len(s.get("articles", [])) for s in filtered_sections)
    return {
        "sections": filtered_sections,
        "faqs": filtered_faqs,
        "quick_prompts": QUICK_SUPPORT_PROMPTS,
        "total_articles": total_articles,
        "total_faqs": len(filtered_faqs),
    }


def _score_doc_article(q_lower: str, q_tokens: Set[str], art: Dict[str, Any]) -> int:
    score = 0
    title_l = art.get("title", "").lower()
    summary_l = art.get("summary", "").lower()
    kw_list = [k.lower() for k in art.get("keywords", [])]
    steps_l = " ".join(art.get("steps", [])).lower()

    for kw in kw_list:
        if kw in q_lower:
            score += 12 if " " in kw else 6

    for tok in q_tokens:
        if tok in title_l:
            score += 5
        if any(tok in kw for kw in kw_list):
            score += 4
        if tok in summary_l:
            score += 2
        if tok in steps_l:
            score += 1
    return score


def _score_faq(q_lower: str, q_tokens: Set[str], faq: Dict[str, Any]) -> int:
    score = 0
    question_l = faq.get("question", "").lower()
    answer_l = faq.get("answer", "").lower()
    kw_list = [k.lower() for k in faq.get("keywords", [])]

    for kw in kw_list:
        if kw in q_lower:
            score += 11 if " " in kw else 6

    for tok in q_tokens:
        if tok in question_l:
            score += 5
        if any(tok in kw for kw in kw_list):
            score += 4
        if tok in answer_l:
            score += 2
    return score


def retrieve_relevant_docs_and_faqs(
    question: str,
    top_docs: int = 3,
    top_faqs: int = 3,
) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]], int]:
    """Score NockBill Docs articles & FAQs against the user question."""
    q_lower = (question or "").strip().lower()
    q_tokens = _tokenize(q_lower)

    scored_docs = []
    for art in _all_articles():
        sc = _score_doc_article(q_lower, q_tokens, art)
        if sc > 0:
            scored_docs.append((sc, art))
    scored_docs.sort(key=lambda item: item[0], reverse=True)

    scored_faqs = []
    for faq in DOC_FAQS:
        sc = _score_faq(q_lower, q_tokens, faq)
        if sc > 0:
            scored_faqs.append((sc, faq))
    scored_faqs.sort(key=lambda item: item[0], reverse=True)

    best_score = max(
        scored_docs[0][0] if scored_docs else 0,
        scored_faqs[0][0] if scored_faqs else 0,
    )
    return (
        [item[1] for item in scored_docs[:top_docs]],
        [item[1] for item in scored_faqs[:top_faqs]],
        best_score,
    )


def has_ticket_status_intent(question: str) -> bool:
    q_lower = (question or "").lower()
    return any(term in q_lower for term in _TICKET_INTENT_TERMS)


def infer_ticket_metadata(
    question: str,
    matched_docs: List[Dict[str, Any]],
    history: Optional[List[Dict[str, str]]] = None,
    ai_summary: Optional[str] = None,
) -> Dict[str, str]:
    """Pre-fill category, priority, subject & description if the user escalates to Admin Portal."""
    q_clean = sanitize_text(question, 300) or "Support assistance requested"
    q_lower = q_clean.lower()

    category = "OTHER"
    if "whatsapp" in q_lower or "wa " in q_lower:
        category = "WHATSAPP"
    elif "gst" in q_lower or "tally" in q_lower or "busy" in q_lower or "gstr" in q_lower or "tax" in q_lower:
        category = "GST_REPORTS"
    elif "printer" in q_lower or "80mm" in q_lower or "scanner" in q_lower or "barcode gun" in q_lower:
        category = "HARDWARE"
    elif "subscription" in q_lower or "plan" in q_lower or "login" in q_lower or "password" in q_lower:
        category = "SUBSCRIPTION"
    elif "stock" in q_lower or "batch" in q_lower or "inventory" in q_lower or "expiry" in q_lower:
        category = "INVENTORY"
    elif matched_docs:
        sec_id = matched_docs[0].get("section_id", "")
        category = _SECTION_TO_CATEGORY.get(sec_id, "BILLING")

    priority = "MEDIUM"
    if any(term in q_lower for term in _URGENT_TERMS):
        priority = "URGENT"
    elif any(term in q_lower for term in _HIGH_TERMS):
        priority = "HIGH"

    subject = q_clean[:120]
    if len(subject) < 8:
        subject = f"Assistance needed: {subject}"

    transcript_lines: List[str] = [f"User Question: {q_clean}"]
    if history:
        recent_turns = history[-4:]
        for turn in recent_turns:
            role = "Customer" if turn.get("role") == "user" else "AI Support"
            content = sanitize_text(turn.get("content", ""), 280)
            if content:
                transcript_lines.append(f"{role}: {content}")
    if ai_summary:
        transcript_lines.append(f"AI Summary Tried: {sanitize_text(ai_summary, 350)}")
    transcript_lines.append("Escalation Reason: Customer requested direct support team assistance.")

    return {
        "subject": subject,
        "category": category,
        "priority": priority,
        "description": "\n".join(transcript_lines)[:2800],
    }


def _call_gemini_support(prompt: str) -> Optional[Dict[str, Any]]:
    api_key = (os.environ.get("GEMINI_API_KEY") or "").strip()
    if not api_key:
        return None
    model = (os.environ.get("GEMINI_MODEL") or _DEFAULT_GEMINI_MODEL).strip()
    url = f"{_GEMINI_BASE_URL}/{model}:generateContent"
    payload = {
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": {
            "temperature": 0.2,
            "responseMimeType": _JSON_MIME,
        },
    }
    try:
        with httpx.Client(timeout=_LLM_TIMEOUT_SECONDS) as client:
            resp = client.post(url, params={"key": api_key}, json=payload)
            if resp.status_code != 200:
                logger.warning("Support Gemini returned status %s; falling back.", resp.status_code)
                return None
            data = resp.json()
            raw_text = (
                data.get("candidates", [{}])[0]
                .get("content", {})
                .get("parts", [{}])[0]
                .get("text", "")
            )
            parsed = json.loads(raw_text)
            if isinstance(parsed, dict) and isinstance(parsed.get("answer"), str):
                return parsed
    except Exception as exc:
        logger.warning("Support Gemini synthesis error: %s", exc)
    return None


def _call_groq_support(prompt: str) -> Optional[Dict[str, Any]]:
    api_key = (os.environ.get("GROQ_API_KEY") or "").strip()
    if not api_key:
        return None
    model = (os.environ.get("GROQ_MODEL") or _DEFAULT_GROQ_MODEL).strip()
    payload = {
        "model": model,
        "temperature": 0.2,
        "response_format": {"type": "json_object"},
        "messages": [
            {
                "role": "system",
                "content": (
                    "You are NockBill Support Assistant. Answer strictly in JSON with keys: "
                    '"answer" (string), "steps" (array of strings), "recommend_escalation" (boolean).'
                ),
            },
            {"role": "user", "content": prompt},
        ],
    }
    try:
        with httpx.Client(timeout=_LLM_TIMEOUT_SECONDS) as client:
            resp = client.post(
                _GROQ_CHAT_URL,
                headers={"Authorization": f"Bearer {api_key}", "Content-Type": _JSON_MIME},
                json=payload,
            )
            if resp.status_code != 200:
                logger.warning("Support Groq returned status %s; falling back.", resp.status_code)
                return None
            data = resp.json()
            raw_text = data.get("choices", [{}])[0].get("message", {}).get("content", "")
            parsed = json.loads(raw_text)
            if isinstance(parsed, dict) and isinstance(parsed.get("answer"), str):
                return parsed
    except Exception as exc:
        logger.warning("Support Groq synthesis error: %s", exc)
    return None


def _build_llm_prompt(
    question: str,
    matched_docs: List[Dict[str, Any]],
    matched_faqs: List[Dict[str, Any]],
    shop_tickets: List[Dict[str, Any]],
    history: List[Dict[str, str]],
) -> str:
    docs_ctx = [
        {
            "id": d["id"],
            "title": d["title"],
            "route": d["route"],
            "summary": d["summary"],
            "steps": d["steps"],
            "tips": d.get("tips", []),
        }
        for d in matched_docs
    ]
    faqs_ctx = [
        {"question": f["question"], "answer": f["answer"], "route": f["route"]}
        for f in matched_faqs
    ]
    hist_ctx = [
        {"role": t.get("role", "user"), "content": sanitize_text(t.get("content", ""), 300)}
        for t in (history or [])[-4:]
    ]
    return (
        "You are NockBill Agro ERP Customer Support Assistant. "
        "Answer the store user's question accurately using ONLY the provided NockBill Documentation, FAQs, "
        "and Customer Ticket Snapshot below. Be practical, concise, and step-by-step.\n"
        "- Never mention internal implementation secrets, Microgreens, or Godown.\n"
        "- If the question is an account-specific bug, payment deduction, or not covered clearly by the docs, "
        "set recommend_escalation=true.\n"
        "Return strict JSON: {\"answer\": string, \"steps\": string[], \"recommend_escalation\": boolean}.\n\n"
        f"Conversation History: {json.dumps(hist_ctx)}\n"
        f"Matched Docs: {json.dumps(docs_ctx)}\n"
        f"Matched FAQs: {json.dumps(faqs_ctx)}\n"
        f"Customer Tickets Snapshot: {json.dumps(shop_tickets)}\n\n"
        f"User Question: {question}"
    )


def answer_support_question(
    question: str,
    history: Optional[List[Dict[str, str]]] = None,
    shop_tickets: Optional[List[Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    """Answer any support/how-to question grounded in NockBill Docs & FAQs + suggest Admin Portal escalation."""
    clean_q = sanitize_text(question, 1000) or ""
    safe_history = history or []
    safe_tickets = shop_tickets or []

    # Prompt-injection guardrail
    if any(pat.search(clean_q) for pat in _PROMPT_INJECTION_PATTERNS):
        refusal = (
            "I can only help with NockBill Agro ERP features, troubleshooting steps, FAQs, "
            "and support ticket updates. Ask any how-to question or escalate to our Support Team below."
        )
        return {
            "answer": refusal,
            "steps": [],
            "matched_docs": [],
            "matched_faqs": [],
            "ticket_status_snapshot": [],
            "recommend_escalation": False,
            "provider": PROVIDER_GUARDRAIL,
            "suggested_ticket": infer_ticket_metadata("Account or general support inquiry", [], safe_history, refusal),
        }

    matched_docs, matched_faqs, best_score = retrieve_relevant_docs_and_faqs(clean_q, top_docs=3, top_faqs=2)
    ticket_intent = has_ticket_status_intent(clean_q)

    # Attempt LLM synthesis grounded in Docs -> Gemini -> Groq -> Deterministic KB
    llm_result: Optional[Dict[str, Any]] = None
    provider = PROVIDER_DOCS_KB
    if matched_docs or matched_faqs or safe_tickets:
        prompt = _build_llm_prompt(clean_q, matched_docs, matched_faqs, safe_tickets, safe_history)
        llm_result = _call_gemini_support(prompt)
        if llm_result is not None:
            provider = PROVIDER_GEMINI
        else:
            llm_result = _call_groq_support(prompt)
            if llm_result is not None:
                provider = PROVIDER_GROQ

    if llm_result is not None:
        answer_text = sanitize_text(llm_result.get("answer", ""), 2000) or ""
        raw_steps = llm_result.get("steps") or []
        steps = [sanitize_text(str(s), 300) for s in raw_steps if str(s).strip()][:6]
        recommend_escalation = bool(llm_result.get("recommend_escalation", False))
    else:
        steps = []
        recommend_escalation = False
        parts: List[str] = []

        if ticket_intent:
            if safe_tickets:
                parts.append(
                    f"Here are your latest {len(safe_tickets)} support ticket(s) for this store:"
                )
                for tkt in safe_tickets[:3]:
                    parts.append(
                        f"- {tkt['ticket_number']} [{tkt['status']}]: {tkt['subject']}"
                    )
            else:
                parts.append(
                    "You do not have any support tickets raised yet for this store. "
                    "You can send one directly to the Admin Portal below if needed."
                )

        if best_score >= 4 and (matched_docs or matched_faqs):
            if matched_faqs and (not matched_docs or _score_faq(clean_q.lower(), _tokenize(clean_q), matched_faqs[0]) >= 8):
                top_faq = matched_faqs[0]
                parts.append(top_faq["answer"])
            if matched_docs:
                top_doc = matched_docs[0]
                if not matched_faqs or top_doc["summary"] not in " ".join(parts):
                    parts.append(f"**{top_doc['title']}**: {top_doc['summary']}")
                steps = list(top_doc.get("steps", []))[:5]
        elif not ticket_intent:
            recommend_escalation = True
            parts.append(
                "I couldn't find an exact self-service match in the NockBill Docs for your specific request. "
                "You can browse the full **Docs & FAQs** section or click **Not Satisfied — Send to Admin Portal** "
                "below to route this directly to the NockBill Support Team."
            )

        answer_text = "\n\n".join(parts)

    doc_refs = [
        {
            "id": d["id"],
            "section_id": d["section_id"],
            "title": d["title"],
            "route": d["route"],
            "badge": d["badge"],
            "summary": d["summary"],
        }
        for d in matched_docs
    ]
    faq_refs = [
        {
            "id": f["id"],
            "category": f["category"],
            "question": f["question"],
            "answer": f["answer"],
            "route": f["route"],
            "article_id": f["article_id"],
        }
        for f in matched_faqs
    ]

    return {
        "answer": answer_text,
        "steps": steps,
        "matched_docs": doc_refs,
        "matched_faqs": faq_refs,
        "ticket_status_snapshot": safe_tickets if ticket_intent else [],
        "recommend_escalation": recommend_escalation or any(term in clean_q.lower() for term in _URGENT_TERMS),
        "provider": provider,
        "suggested_ticket": infer_ticket_metadata(clean_q, matched_docs, safe_history, answer_text),
    }
