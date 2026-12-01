"""Tenant-scoped idempotency helper for financial and inventory mutation endpoints (FIN-04)."""
import json
from typing import Any, Optional
from fastapi import Request
from fastapi.encoders import jsonable_encoder
from fastapi.responses import JSONResponse
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models.models import IdempotencyRecord


def resolve_idempotency_key(
    request: Optional[Request],
    payload_key: Optional[str] = None,
) -> Optional[str]:
    """Extract optional client-supplied idempotency key from body field or Idempotency-Key header."""
    raw = (payload_key or "").strip()
    if not raw and request is not None and request.headers:
        raw = (request.headers.get("idempotency-key") or "").strip()
    if not raw:
        return None
    return raw[:120]


def get_idempotent_replay(
    db: Session,
    shop_id: int,
    endpoint: str,
    idempotency_key: Optional[str],
) -> Optional[JSONResponse]:
    """Return cached JSONResponse if this (shop_id, endpoint, idempotency_key) already succeeded."""
    if not idempotency_key:
        return None
    record = (
        db.query(IdempotencyRecord)
        .filter(
            IdempotencyRecord.shop_id == shop_id,
            IdempotencyRecord.endpoint == endpoint,
            IdempotencyRecord.idempotency_key == idempotency_key,
        )
        .first()
    )
    if not record:
        return None
    try:
        body = json.loads(record.response_json)
    except ValueError:
        return None
    return JSONResponse(status_code=record.status_code, content=body)


def save_idempotent_response(
    db: Session,
    shop_id: int,
    endpoint: str,
    idempotency_key: Optional[str],
    response_payload: Any,
    status_code: int = 200,
) -> Optional[JSONResponse]:
    """
    Persist serialized response inside the active transaction before commit, or return the winning
    concurrent replay if another worker committed the same key simultaneously.
    """
    if not idempotency_key:
        return None
    encoded = json.dumps(jsonable_encoder(response_payload))
    try:
        with db.begin_nested():
            db.add(
                IdempotencyRecord(
                    shop_id=shop_id,
                    endpoint=endpoint,
                    idempotency_key=idempotency_key,
                    status_code=status_code,
                    response_json=encoded,
                )
            )
            db.flush()
        return None
    except IntegrityError:
        db.rollback()
        return get_idempotent_replay(db, shop_id, endpoint, idempotency_key)
