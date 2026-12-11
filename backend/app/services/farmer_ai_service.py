"""
Farmer Purchase Analysis & AI Prediction Engine.

Analyzes a farmer's purchase cadence, crop profile, active chemical history, and Khata ledger
to predict upcoming agronomic & reorder needs and match verified in-stock shop SKUs.
Uses Gemini / Groq JSON enrichment when API keys are configured (sending zero PII — no phone,
name, Aadhaar, or address), with a deterministic agronomic prediction engine always available offline.
"""
from datetime import datetime, timedelta, timezone
from decimal import Decimal
import json
import logging
from typing import Any, Dict, List, Optional, Tuple

from app.models.models import Product, Sale
from app.services.agri_doctor_ai import (
    PROVIDER_GEMINI,
    PROVIDER_GROQ,
    _call_gemini_json,
    _call_groq_json,
)
from app.utils.stock_sync import normalize_category_name

logger = logging.getLogger(__name__)

_PROVIDER_AGRONOMIC = "agronomic_engine"
_TIER_TOP = "Top Buyer"
_TIER_REGULAR = "Regular Grower"
_TIER_SEASONAL = "Seasonal Buyer"
_TIER_NEW = "New Farmer"

_URGENCY_DUE_NOW = "DUE_NOW"
_URGENCY_UPCOMING = "UPCOMING"
_URGENCY_AT_RISK = "AT_RISK"
_URGENCY_ACTIVE = "ACTIVE"
_URGENCY_NEW = "NEW_FARMER"

_CONFIDENCE_HIGH = "HIGH"
_CONFIDENCE_MEDIUM = "MEDIUM"


def _to_utc_aware(dt: Optional[datetime], fallback: datetime) -> datetime:
    if dt is None:
        return fallback
    return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt


def _classify_loyalty_tier(total_spend: Decimal, bill_count: int) -> str:
    if total_spend >= Decimal("10000") or bill_count >= 5:
        return _TIER_TOP
    if bill_count >= 3 or total_spend >= Decimal("4000"):
        return _TIER_REGULAR
    if bill_count == 2:
        return _TIER_SEASONAL
    return _TIER_NEW


def _classify_visit_urgency(
    bill_count: int,
    days_since_last: int,
    avg_gap: Optional[int],
) -> Tuple[str, Optional[int]]:
    if bill_count <= 1 or avg_gap is None:
        expected_gap = 21 if bill_count == 1 else None
        if bill_count == 1 and days_since_last >= 45:
            return _URGENCY_AT_RISK, expected_gap
        if bill_count == 1 and days_since_last >= 18:
            return _URGENCY_UPCOMING, expected_gap
        return _URGENCY_NEW, expected_gap

    ratio = days_since_last / max(1, avg_gap)
    if ratio >= 2.0 or days_since_last >= 60:
        return _URGENCY_AT_RISK, avg_gap
    if ratio >= 0.85:
        return _URGENCY_DUE_NOW, avg_gap
    if ratio >= 0.60:
        return _URGENCY_UPCOMING, avg_gap
    return _URGENCY_ACTIVE, avg_gap


def compute_farmer_cadence_and_quick_prediction(
    sales: List[Sale],
    crops: List[str],
    used_molecules: List[Dict[str, Any]],
    outstanding_balance: Decimal,
    total_spend: Decimal,
) -> Dict[str, Any]:
    """Compute fast deterministic purchase cadence metrics and a hover-ready quick prediction."""
    now_utc = datetime.now(timezone.utc)
    sale_dates = sorted(
        _to_utc_aware(s.sale_date, now_utc) for s in sales
    )
    bill_count = len(sale_dates)
    last_dt = sale_dates[-1] if sale_dates else now_utc
    days_since_last = max(0, (now_utc - last_dt).days)

    avg_gap: Optional[int] = None
    if bill_count >= 2:
        total_span = max(1, (sale_dates[-1] - sale_dates[0]).days)
        avg_gap = max(7, round(total_span / (bill_count - 1)))

    urgency, ref_gap = _classify_visit_urgency(bill_count, days_since_last, avg_gap)
    tier = _classify_loyalty_tier(total_spend, bill_count)

    predicted_next_iso: Optional[str] = None
    if ref_gap is not None:
        predicted_dt = last_dt + timedelta(days=ref_gap)
        if predicted_dt < now_utc:
            predicted_dt = now_utc + timedelta(days=3)
        predicted_next_iso = predicted_dt.strftime("%Y-%m-%d")

    avg_basket = (total_spend / bill_count).quantize(Decimal("0.01")) if bill_count > 0 else Decimal("0.00")

    # Quick agronomic/reorder headline for hover tooltips
    crop_label = crops[0] if crops else "field crops"
    resistance_risks = [m for m in used_molecules if m.get("resistance_risk")]
    if resistance_risks:
        quick_prediction = (
            f"Rotate away from {resistance_risks[0]['molecule']} ({crop_label}); "
            "suggest alternate mode-of-action crop protection."
        )
    elif urgency == _URGENCY_DUE_NOW:
        quick_prediction = (
            f"Reorder window open (~{ref_gap}d cycle for {crop_label}); "
            "recommend next nutrition / protection round."
        )
    elif urgency == _URGENCY_AT_RISK:
        quick_prediction = (
            f"Last visited {days_since_last}d ago; send {crop_label} seasonal check-in on WhatsApp."
        )
    elif outstanding_balance > Decimal("0"):
        quick_prediction = (
            f"Follow up on Rs.{outstanding_balance:,.2f} Khata due & bundle {crop_label} refill."
        )
    else:
        quick_prediction = (
            f"Active {tier.lower()} ({crop_label}); suggest foliar micronutrients or bio-stimulant upgrade."
        )

    return {
        "loyalty_tier": tier,
        "visit_urgency": urgency,
        "days_since_last_visit": days_since_last,
        "avg_days_between_visits": avg_gap,
        "predicted_next_visit_date": predicted_next_iso,
        "estimated_next_basket_value": float(avg_basket),
        "quick_prediction": quick_prediction,
    }


def _collect_category_and_item_stats(
    sales: List[Sale],
    products_by_id: Dict[int, Product],
) -> Tuple[Dict[str, int], Dict[str, Dict[str, Any]]]:
    category_counts: Dict[str, int] = {}
    item_stats: Dict[str, Dict[str, Any]] = {}

    for s in sales:
        for it in (s.items or []):
            prod = products_by_id.get(it.product_id) if it.product_id else None
            cat = normalize_category_name(getattr(prod, "category", None) if prod else None)
            category_counts[cat] = category_counts.get(cat, 0) + 1

            key = (it.product_name or "").strip().lower()
            if not key:
                continue
            qty_val = float(it.quantity or 0)
            if key not in item_stats:
                item_stats[key] = {
                    "product_id": it.product_id,
                    "product_name": it.product_name,
                    "category": cat,
                    "purchase_count": 1,
                    "total_qty": qty_val,
                }
            else:
                item_stats[key]["purchase_count"] += 1
                item_stats[key]["total_qty"] += qty_val
    return category_counts, item_stats


def _build_deterministic_predictions(
    farmer_entry: Dict[str, Any],
    category_counts: Dict[str, int],
    item_stats: Dict[str, Dict[str, Any]],
) -> Tuple[List[Dict[str, Any]], List[str], List[str]]:
    predictions: List[Dict[str, Any]] = []
    resistance_alerts: List[str] = []
    agronomic_tips: List[str] = []

    crops = farmer_entry.get("crops") or []
    crop_label = ", ".join(crops[:3]) if crops else "standing crop"
    used_molecules = farmer_entry.get("used_molecules") or []
    recent_pesticides = [m for m in used_molecules if m.get("resistance_risk")]

    # 1. Chemical resistance rotation priority
    if recent_pesticides:
        mol = recent_pesticides[0]
        mol_name = str(mol.get("molecule") or mol.get("product_name") or "prior pesticide")
        days_ago = int(mol.get("days_since_last_use") or 0)
        resistance_alerts.append(
            f"{mol_name} was purchased {days_ago} day(s) ago — rotate active molecule to avoid pest resistance."
        )
        predictions.append({
            "item_or_category": "Alternate Mode-of-Action Crop Protection",
            "category": "Pesticide",
            "confidence": _CONFIDENCE_HIGH,
            "reason": f"Follow-up spray after {mol_name} ({days_ago}d ago) on {crop_label} requires IRAC/FRAC rotation.",
            "suggested_timing": "Next 5–10 days",
        })

    # 2. Crop stage progression based on category purchase mix
    if category_counts.get("Seeds", 0) > 0 and category_counts.get("Fertilizer", 0) == 0:
        predictions.append({
            "item_or_category": "Basal NPK / DAP & Micronutrient Starter",
            "category": "Fertilizer",
            "confidence": _CONFIDENCE_HIGH,
            "reason": f"Purchased seeds for {crop_label} recently; root establishment requires balanced N-P-K and Zinc.",
            "suggested_timing": "At sowing or within 10 days",
        })
        agronomic_tips.append(
            f"Pair {crop_label} seed establishment with Zinc + Sulphur micronutrients for uniform early vigor."
        )
    elif category_counts.get("Fertilizer", 0) > 0:
        predictions.append({
            "item_or_category": "Chelated Micronutrients / Bio-Stimulant",
            "category": "Micronutrients",
            "confidence": _CONFIDENCE_MEDIUM,
            "reason": f"Frequent fertilizer usage on {crop_label} increases demand for Zinc, Boron & Humic bio-boosters.",
            "suggested_timing": "Next vegetative / flowering stage (7–15 days)",
        })
        agronomic_tips.append(
            "Avoid excess straight Urea top-dressing alone; balance with Zinc/Boron foliar spray at pre-flowering."
        )

    # 3. Repeat SKU reorder predictions
    sorted_items = sorted(
        item_stats.values(),
        key=lambda r: (-r["purchase_count"], -r["total_qty"]),
    )
    for row in sorted_items[:2]:
        predictions.append({
            "item_or_category": f"{row['product_name']} (Repeat Reorder)",
            "category": row["category"],
            "confidence": _CONFIDENCE_HIGH if row["purchase_count"] >= 2 else _CONFIDENCE_MEDIUM,
            "reason": f"Bought {row['purchase_count']} time(s) totaling {row['total_qty']:.1f} units across past bills.",
            "suggested_timing": farmer_entry.get("predicted_next_visit_date") or "Within 14 days",
        })

    if not predictions:
        predictions.append({
            "item_or_category": "Preventive Bio-Fertilizer & Soil Conditioner",
            "category": "Bio-Fertilizer",
            "confidence": _CONFIDENCE_MEDIUM,
            "reason": f"Balanced soil nutrition keeps {crop_label} resilient against moisture and pest stress.",
            "suggested_timing": "Next store visit",
        })

    if not agronomic_tips:
        agronomic_tips.append(
            f"Review field moisture and leaf-underside pest scouting on {crop_label} before next spray."
        )

    return predictions[:4], resistance_alerts, agronomic_tips[:3]


def _match_in_stock_recommendations(
    predictions: List[Dict[str, Any]],
    in_stock_products: List[Product],
    recent_pesticide_names: set[str],
    db_products_sorted_hint: bool = True,
) -> List[Dict[str, Any]]:
    del db_products_sorted_hint
    today_iso = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    target_cats = [str(p.get("category") or "") for p in predictions if p.get("category")]

    scored: List[Tuple[int, float, Product]] = []
    for p in in_stock_products:
        stock_val = float(p.current_stock or 0)
        if stock_val <= 0 or not getattr(p, "is_active", True):
            continue
        p_exp = (p.expiry_date or "").strip()[:10]
        if p_exp and p_exp < today_iso:
            continue

        cat = normalize_category_name(p.category)
        mol_label = ((p.trade_name or "") or p.product_name or "").strip().lower()
        # Avoid recommending an exact pesticide molecule purchased in the last 45d when rotating
        if cat == "Pesticide" and mol_label in recent_pesticide_names:
            continue

        score = 0
        if cat in target_cats:
            score += 3 - min(2, target_cats.index(cat))
        elif cat in ("Micronutrients", "Bio-Fertilizer", "Fertilizer"):
            score += 1

        if score > 0:
            scored.append((score, stock_val, p))

    scored.sort(key=lambda t: (-t[0], -t[1], t[2].product_name))
    recs: List[Dict[str, Any]] = []
    for _, stock_val, prod in scored[:6]:
        recs.append({
            "product_id": prod.id,
            "product_name": prod.product_name,
            "trade_name": prod.trade_name,
            "category": normalize_category_name(prod.category),
            "batch_number": prod.batch_number,
            "expiry_date": prod.expiry_date,
            "selling_price": float(prod.selling_price or 0),
            "current_stock": stock_val,
            "unit": prod.unit.value if hasattr(prod.unit, "value") else str(prod.unit or "Units"),
        })
    return recs


def _enrich_with_llm(
    farmer_entry: Dict[str, Any],
    predictions: List[Dict[str, Any]],
    recommendations: List[Dict[str, Any]],
    shop_name: str,
) -> Optional[Tuple[str, Dict[str, Any]]]:
    """Call Gemini -> Groq with strictly anonymized purchase/crop context (zero PII)."""
    system_prompt = (
        "You are NockBill Agronomy & Retail Demand Analyst for an Indian agricultural input store. "
        "Analyze anonymized farmer crop & purchase history and return strict JSON ONLY with keys: "
        '"summary" (string <= 260 chars), '
        '"next_purchase_predictions" (array of up to 4 objects with keys item_or_category, category, confidence, reason, suggested_timing), '
        '"agronomic_tips" (array of up to 3 short strings), '
        '"whatsapp_draft" (polite English WhatsApp message <= 420 chars mentioning recommended crop products and store name; no placeholders).'
    )
    anon_payload = {
        "store_name": shop_name,
        "loyalty_tier": farmer_entry.get("loyalty_tier"),
        "visit_urgency": farmer_entry.get("visit_urgency"),
        "bill_count": farmer_entry.get("bill_count"),
        "days_since_last_visit": farmer_entry.get("days_since_last_visit"),
        "avg_days_between_visits": farmer_entry.get("avg_days_between_visits"),
        "crops": farmer_entry.get("crops") or [],
        "top_products": farmer_entry.get("top_products") or [],
        "used_molecules": [
            {
                "molecule": m.get("molecule"),
                "category": m.get("category"),
                "days_since_last_use": m.get("days_since_last_use"),
                "resistance_risk": m.get("resistance_risk"),
            }
            for m in (farmer_entry.get("used_molecules") or [])
        ],
        "baseline_predictions": predictions,
        "in_stock_candidates": [
            {
                "product_name": r.get("product_name"),
                "category": r.get("category"),
                "selling_price": r.get("selling_price"),
            }
            for r in recommendations
        ],
    }
    user_prompt = (
        "Analyze this farmer's anonymized purchase profile and return JSON:\n"
        + json.dumps(anon_payload, ensure_ascii=False)
    )

    for provider_name, caller in ((PROVIDER_GEMINI, _call_gemini_json), (PROVIDER_GROQ, _call_groq_json)):
        result = caller(system_prompt, user_prompt)
        if result and isinstance(result, dict):
            return provider_name, result
    return None


def analyze_farmer_purchases_and_predict(
    db_products: List[Product],
    farmer_entry: Dict[str, Any],
    sales: List[Sale],
    shop_name: str,
) -> Dict[str, Any]:
    """Produce structured purchase analysis, reorder & crop-stage predictions, and a WhatsApp draft."""
    products_by_id = {p.id: p for p in db_products}
    category_counts, item_stats = _collect_category_and_item_stats(sales, products_by_id)
    predictions, resistance_alerts, agronomic_tips = _build_deterministic_predictions(
        farmer_entry, category_counts, item_stats
    )

    recent_pesticide_names = {
        str(m.get("molecule") or m.get("product_name") or "").strip().lower()
        for m in (farmer_entry.get("used_molecules") or [])
        if m.get("resistance_risk")
    }
    in_stock_products = [p for p in db_products if float(p.current_stock or 0) > 0 and getattr(p, "is_active", True)]
    recommendations = _match_in_stock_recommendations(
        predictions, in_stock_products, recent_pesticide_names
    )

    crops = farmer_entry.get("crops") or []
    crop_text = ", ".join(crops[:2]) if crops else "your crops"
    first_name = (farmer_entry.get("customer_name") or "Farmer").split()[0]
    first_rec = recommendations[0]["product_name"] if recommendations else predictions[0]["item_or_category"]
    outstanding = Decimal(str(farmer_entry.get("outstanding_balance") or 0))
    urgency = farmer_entry.get("visit_urgency") or _URGENCY_ACTIVE
    days_ago = int(farmer_entry.get("days_since_last_visit") or 0)

    summary = (
        f"{farmer_entry.get('customer_name') or 'Farmer'} ({farmer_entry.get('loyalty_tier')}) has "
        f"{farmer_entry.get('bill_count', 0)} bill(s) totaling Rs.{float(farmer_entry.get('total_spend', 0)):,.2f}. "
        f"Last visit was {days_ago} day(s) ago; top predicted need for {crop_text} is {first_rec}."
    )
    khata_risk_note = (
        f"Pending Khata balance of Rs.{outstanding:,.2f}. Share polite payment reminder alongside product offer."
        if outstanding > Decimal("0")
        else "Zero Khata dues — clean credit standing."
    )
    whatsapp_draft = (
        f"Hello {first_name}, greetings from {shop_name}! "
        f"Based on your recent purchases for {crop_text}, fresh stock of {first_rec} is ready at our counter"
        f"{' with alternate active protection options' if resistance_alerts else ''}. "
        + (f"Your current Khata balance is Rs.{outstanding:,.2f}. " if outstanding > Decimal("0") else "")
        + "Visit us or reply here to reserve your stock."
    )

    provider = _PROVIDER_AGRONOMIC
    llm_out = _enrich_with_llm(farmer_entry, predictions, recommendations, shop_name)
    if llm_out:
        provider_name, data = llm_out
        provider = provider_name
        if isinstance(data.get("summary"), str) and data["summary"].strip():
            summary = data["summary"].strip()[:400]
        if isinstance(data.get("next_purchase_predictions"), list) and data["next_purchase_predictions"]:
            cleaned_preds = []
            for item in data["next_purchase_predictions"][:4]:
                if isinstance(item, dict) and item.get("item_or_category"):
                    cleaned_preds.append({
                        "item_or_category": str(item.get("item_or_category"))[:140],
                        "category": str(item.get("category") or "Fertilizer")[:60],
                        "confidence": str(item.get("confidence") or _CONFIDENCE_MEDIUM)[:20],
                        "reason": str(item.get("reason") or "")[:240],
                        "suggested_timing": str(item.get("suggested_timing") or "Next visit")[:80],
                    })
            if cleaned_preds:
                predictions = cleaned_preds
        if isinstance(data.get("agronomic_tips"), list):
            cleaned_tips = [str(t).strip()[:220] for t in data["agronomic_tips"][:3] if str(t).strip()]
            if cleaned_tips:
                agronomic_tips = cleaned_tips
        if isinstance(data.get("whatsapp_draft"), str) and len(data["whatsapp_draft"].strip()) >= 15:
            whatsapp_draft = data["whatsapp_draft"].strip()[:500]

    return {
        "farmer_key": farmer_entry.get("farmer_key"),
        "customer_name": farmer_entry.get("customer_name"),
        "ai_provider": provider,
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "loyalty_tier": farmer_entry.get("loyalty_tier"),
        "visit_urgency": urgency,
        "predicted_next_visit_date": farmer_entry.get("predicted_next_visit_date"),
        "estimated_next_basket_value": farmer_entry.get("estimated_next_basket_value", 0.0),
        "summary": summary,
        "next_purchase_predictions": predictions,
        "recommended_in_stock_products": recommendations,
        "resistance_alerts": resistance_alerts,
        "agronomic_tips": agronomic_tips,
        "khata_risk_note": khata_risk_note,
        "whatsapp_draft": whatsapp_draft,
    }


def build_pos_farmer_recommendations(
    sales: List[Sale],
    crops: List[str],
    used_molecules: List[Dict[str, Any]],
    outstanding_balance: Decimal,
    total_spend: Decimal,
    in_stock_products: List[Product],
) -> Dict[str, Any]:
    """Build instant POS in-stock recommendations for an existing farmer without external LLM latency."""
    if not sales:
        return {"ai_summary": None, "resistance_alerts": [], "recommended_products": []}

    cadence = compute_farmer_cadence_and_quick_prediction(
        sales=sales,
        crops=crops,
        used_molecules=used_molecules,
        outstanding_balance=outstanding_balance,
        total_spend=total_spend,
    )
    products_by_id = {p.id: p for p in in_stock_products}
    category_counts, item_stats = _collect_category_and_item_stats(sales, products_by_id)
    farmer_stub = {
        "crops": crops,
        "used_molecules": used_molecules,
        "predicted_next_visit_date": cadence.get("predicted_next_visit_date"),
    }
    predictions, resistance_alerts, _ = _build_deterministic_predictions(
        farmer_stub, category_counts, item_stats
    )
    recent_pesticide_names = {
        str(m.get("product_name") or "").strip().lower()
        for m in used_molecules
        if m.get("resistance_risk")
    } | {
        str(m.get("molecule") or "").strip().lower()
        for m in used_molecules
        if m.get("resistance_risk")
    }

    recs = _match_in_stock_recommendations(predictions, in_stock_products, recent_pesticide_names)
    bought_names = set(item_stats.keys())
    pred_cats = {str(p.get("category") or "") for p in predictions}
    has_res = bool(resistance_alerts)
    for rec in recs:
        pname_l = str(rec.get("product_name") or "").strip().lower()
        pcat = str(rec.get("category") or "")
        if has_res and pcat == "Pesticide":
            rec["reason"] = "Resistance-Safe Rotation"
        elif pname_l in bought_names:
            rec["reason"] = "Repeat Reorder Fit"
        elif pcat in pred_cats:
            rec["reason"] = "AI Crop Stage Match"
        else:
            rec["reason"] = "In-Stock Match"

    return {
        "ai_summary": cadence.get("quick_prediction"),
        "resistance_alerts": resistance_alerts,
        "recommended_products": recs[:6],
    }
