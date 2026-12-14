"""사업 조회"""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session, selectinload

from app.core.security import require_session
from app.db.session import get_db
from app.models import Project, ReportEntry
from app.services import projects as svc

router = APIRouter(prefix="/api/projects", tags=["projects"], dependencies=[Depends(require_session)])


@router.get("")
def list_projects(db: Session = Depends(get_db)) -> list[dict[str, Any]]:
    # 목록 한 줄에 과제·할 일·보고 회차(집행액)가 모두 쓰입니다. 미리 한꺼번에
    # 읽어 두지 않으면 사업마다 쿼리가 여러 번씩 나갑니다.
    rows = (
        db.query(Project)
        .options(
            selectinload(Project.tasks),
            selectinload(Project.todos),
            selectinload(Project.entries).selectinload(ReportEntry.spends),
        )
        .order_by(Project.sort_order, Project.id)
        .all()
    )
    return [svc.summary(p) for p in rows]


@router.get("/{project_id}")
def get_project(project_id: str, db: Session = Depends(get_db)) -> dict[str, Any]:
    p = db.get(Project, project_id)
    if p is None:
        raise HTTPException(status_code=404, detail="사업을 찾을 수 없습니다.")
    return svc.detail(p)
