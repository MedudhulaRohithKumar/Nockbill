import logging
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy.orm import Session
from typing import List, Optional, Any
from pydantic import BaseModel, Field, model_validator
from decimal import Decimal
from datetime import date, datetime
from app.database.base import get_db
from app.models.models import Expense, AuditLog, AuditAction, User, ExpenseCategory
from app.utils.auth import get_current_user, get_user_shop_id, require_permission
from app.utils.errors import internal_server_error
from app.utils.helpers import sanitize_text
from app.utils.idempotency import get_idempotent_replay, resolve_idempotency_key, save_idempotent_response

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/expenses", tags=["Expenses"])
_REQUIRE_EXPENSES_ACCESS = require_permission("expenses")

# ── Category normalizer ──────────────────────────────────────────────────────
# Maps frontend strings (any case) to DB enum values
_CAT_MAP = {
    "rent": ExpenseCategory.RENT,
    "electricity": ExpenseCategory.ELECTRICITY,
    "power": ExpenseCategory.ELECTRICITY,
    "salary": ExpenseCategory.SALARY,
    "labor": ExpenseCategory.SALARY,
    "labour": ExpenseCategory.SALARY,
    "transport": ExpenseCategory.TRANSPORTATION,
    "transportation": ExpenseCategory.TRANSPORTATION,
    "freight": ExpenseCategory.TRANSPORTATION,
    "internet": ExpenseCategory.INTERNET,
    "maintenance": ExpenseCategory.MAINTENANCE,
    "packaging": ExpenseCategory.PACKAGING,
    "office": ExpenseCategory.OFFICE,
    "misc": ExpenseCategory.OTHER,
    "miscellaneous": ExpenseCategory.OTHER,
    "other": ExpenseCategory.OTHER,
}

def _normalize_category(raw: Any) -> ExpenseCategory:
    if isinstance(raw, ExpenseCategory):
        return raw
    s = str(raw).strip().lower()
    return _CAT_MAP.get(s, ExpenseCategory.OTHER)


# ── Flexible create schema ───────────────────────────────────────────────────
class FlexibleExpenseCreate(BaseModel):
    expense_name: Optional[str] = None
    description: Optional[str] = None
    category: Any = "OTHER"
    amount: Decimal = Field(..., gt=0)
    expense_date: Any = None      # accept str or date
    payment_mode: Optional[str] = None
    notes: Optional[str] = None
    idempotency_key: Optional[str] = None

    @model_validator(mode="before")
    @classmethod
    def normalize(cls, data: Any) -> Any:
        if isinstance(data, dict):
            # expense_name fallback chain: expense_name → description → category
            if not data.get("expense_name"):
                data["expense_name"] = (
                    data.get("description")
                    or data.get("notes")
                    or str(data.get("category", "Expense"))
                )
            # expense_date: accept "YYYY-MM-DD" string
            raw_date = data.get("expense_date")
            if raw_date and isinstance(raw_date, str):
                try:
                    data["expense_date"] = date.fromisoformat(raw_date)
                except ValueError:
                    data["expense_date"] = date.today()
            elif not raw_date:
                data["expense_date"] = date.today()
        return data

    def resolved_category(self) -> ExpenseCategory:
        return _normalize_category(self.category)

    def resolved_date(self) -> date:
        if isinstance(self.expense_date, date):
            return self.expense_date
        try:
            return date.fromisoformat(str(self.expense_date))
        except Exception:
            return date.today()


class ExpenseResponse(BaseModel):
    id: int
    expense_name: str
    category: str
    amount: float
    expense_date: Any
    description: Optional[str] = None
    payment_mode: Optional[str] = None
    created_at: Optional[Any] = None

    class Config:
        from_attributes = True


def _serialize_expense(e: Expense) -> dict:
    cat_val = e.category.value if hasattr(e.category, "value") else str(e.category)
    # Map internal enum back to a friendly display name for the frontend
    _DISPLAY = {
        "RENT": "Rent",
        "ELECTRICITY": "Electricity",
        "SALARY": "Labor",
        "TRANSPORTATION": "Transport",
        "INTERNET": "Internet",
        "MAINTENANCE": "Maintenance",
        "PACKAGING": "Packaging",
        "OFFICE": "Office",
        "OTHER": "Misc",
    }
    return {
        "id": e.id,
        "expense_name": e.expense_name,
        "description": e.description or e.expense_name,
        "category": _DISPLAY.get(cat_val, cat_val),
        "amount": float(e.amount or 0),
        "expense_date": str(e.expense_date),
        "payment_mode": getattr(e, "payment_mode", None) or "Cash",
        "created_at": e.created_at.isoformat() if e.created_at else None,
    }


@router.get("")
def list_expenses(
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    shop_id = get_user_shop_id(current_user)
    expenses = db.query(Expense).filter(
        Expense.shop_id == shop_id
    ).order_by(Expense.expense_date.desc()).offset(skip).limit(limit).all()
    return [_serialize_expense(e) for e in expenses]


@router.post("", status_code=201)
def create_expense(
    payload: FlexibleExpenseCreate,
    request: Request = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(_REQUIRE_EXPENSES_ACCESS),
):
    shop_id = get_user_shop_id(current_user)
    idem_key = resolve_idempotency_key(request, payload.idempotency_key)
    replay = get_idempotent_replay(db, shop_id, "expenses.create", idem_key)
    if replay is not None:
        return replay
    try:
        clean_mode = sanitize_text(payload.payment_mode, 30) if payload.payment_mode else "Cash"
        expense = Expense(
            shop_id=shop_id,
            expense_name=sanitize_text(payload.expense_name or payload.description or "Expense", 200) or "Expense",
            category=payload.resolved_category(),
            amount=payload.amount,
            expense_date=payload.resolved_date(),
            payment_mode=clean_mode or "Cash",
            description=sanitize_text(payload.description or payload.notes, 500) if (payload.description or payload.notes) else None,
            created_by=current_user.id,
        )
        db.add(expense)
        db.add(AuditLog(
            user_id=current_user.id,
            shop_id=shop_id,
            action=AuditAction.EXPENSE_CREATE,
            description=f"Expense: {expense.expense_name} ₹{expense.amount}",
        ))
        db.flush()
        serialized = _serialize_expense(expense)
        concurrent_replay = save_idempotent_response(
            db, shop_id, "expenses.create", idem_key, serialized, status_code=201
        )
        if concurrent_replay is not None:
            return concurrent_replay
        db.commit()
        db.refresh(expense)
        return _serialize_expense(expense)
    except Exception:
        db.rollback()
        raise internal_server_error(logger, "Failed to save expense")


@router.put("/{expense_id}")
def update_expense(
    expense_id: int,
    payload: FlexibleExpenseCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(_REQUIRE_EXPENSES_ACCESS),
):
    shop_id = get_user_shop_id(current_user)
    expense = db.query(Expense).filter(
        Expense.id == expense_id,
        Expense.shop_id == shop_id
    ).with_for_update().first()
    if not expense:
        raise HTTPException(404, "Expense not found")
    expense.expense_name = sanitize_text(payload.expense_name or payload.description or expense.expense_name, 200) or expense.expense_name
    expense.category = payload.resolved_category()
    expense.amount = payload.amount
    expense.expense_date = payload.resolved_date()
    if payload.payment_mode is not None:
        expense.payment_mode = sanitize_text(payload.payment_mode, 30) or "Cash"
    expense.description = sanitize_text(payload.description or payload.notes, 500) if (payload.description or payload.notes) else None
    db.add(AuditLog(user_id=current_user.id, shop_id=shop_id, action=AuditAction.EXPENSE_UPDATE, reference_id=expense_id))
    db.commit()
    db.refresh(expense)
    return _serialize_expense(expense)


@router.delete("/{expense_id}", status_code=204)
def delete_expense(
    expense_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(_REQUIRE_EXPENSES_ACCESS),
):
    shop_id = get_user_shop_id(current_user)
    expense = db.query(Expense).filter(
        Expense.id == expense_id,
        Expense.shop_id == shop_id
    ).with_for_update().first()
    if not expense:
        raise HTTPException(404, "Expense not found")
    db.delete(expense)
    db.add(AuditLog(user_id=current_user.id, shop_id=shop_id, action=AuditAction.EXPENSE_DELETE, reference_id=expense_id))
    db.commit()
