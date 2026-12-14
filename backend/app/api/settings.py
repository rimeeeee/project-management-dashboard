"""화면 설정 — 공고 관심 조건, 사업 매뉴얼 주소"""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.core.security import require_session
from app.db.session import get_db
from app.models import AppSetting

router = APIRouter(prefix="/api/settings", tags=["settings"], dependencies=[Depends(require_session)])

# 사업 매뉴얼 기본 주소 — 팀 노션 「사업관리 매뉴얼」 (검토 · 운영 · 회계 3종)
MANUAL_URL_DEFAULT = "https://app.notion.com/p/436d5b89e18b813ca0fad231684ec3ed"

DEFAULTS: dict[str, dict[str, Any]] = {
    "ann_filter": {"include": [], "ministries": [], "amount": "all"},
    "manual_url": {"url": MANUAL_URL_DEFAULT},
}


@router.get("")
def read_settings(db: Session = Depends(get_db)) -> dict[str, Any]:
    stored = {s.key: s.value for s in db.query(AppSetting).all()}
    out = {key: stored.get(key, default) for key, default in DEFAULTS.items()}
    # 프로토타입 이관 때 빈 주소가 저장된 경우가 있어, 비어 있으면 기본 주소를 보여 줍니다
    if not (out["manual_url"] or {}).get("url"):
        out["manual_url"] = DEFAULTS["manual_url"]
    return out
