"""사업 조회"""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session, selectinload

from app.core.security import Viewer, require_session
from app.db.session import get_db
from app.models import Project, ReportEntry
from app.services import projects as svc

router = APIRouter(prefix="/api/projects", tags=["projects"], dependencies=[Depends(require_session)])


def team_project(db: Session, viewer: Viewer, project_id: str) -> Project:
    """
    지금 보고 있는 팀의 사업만 꺼냅니다.

    다른 팀 사업은 '없는 사업' 으로 답합니다(403 이 아니라 404). 사업 번호를
    바꿔 가며 '그런 사업이 있기는 한지' 를 알아낼 수 없게 하려는 것입니다.
    사업에 매달린 것(보고 · 할 일 · 회의록 · 사진)은 모두 이 함수를 거칩니다.
    """
    p = db.get(Project, project_id)
    if p is None or p.team_id != viewer.team_id:
        raise HTTPException(status_code=404, detail="사업을 찾을 수 없습니다.")
    return p


@router.get("")
def list_projects(
    db: Session = Depends(get_db), viewer: Viewer = Depends(require_session),
) -> list[dict[str, Any]]:
    # 목록 한 줄에 과제·할 일·보고 회차(집행액)가 모두 쓰입니다. 미리 한꺼번에
    # 읽어 두지 않으면 사업마다 쿼리가 여러 번씩 나갑니다.
    rows = (
        db.query(Project)
        .filter(Project.team_id == viewer.team_id)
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
def get_project(
    project_id: str,
    db: Session = Depends(get_db), viewer: Viewer = Depends(require_session),
) -> dict[str, Any]:
    return svc.detail(team_project(db, viewer, project_id))
