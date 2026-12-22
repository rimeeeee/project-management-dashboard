"""
고객 지원 — 공지사항 · 릴리즈 노트 · 버그 신고.

  공지사항 · 릴리즈 노트   관리자만 올리고, 로그인한 누구나 봅니다 (모든 팀 공통)
  버그 신고                누구나 올립니다(보기 전용인 팀원도). 관리자가 답합니다.
                           올린 사람은 자기 것만, 관리자는 전부 봅니다.

1.0.0 에서 개선 요청은 받지 않기로 했습니다. 새로 올리는 것은 버그만 받고,
그전에 올라온 개선 요청(kind='idea')은 지우지 않고 그대로 보여 줍니다.

업무 자료가 아니라서 require_session(보기 전용이면 저장을 막는 것)을 쓰지 않고,
로그인만 확인한 뒤(require_user) 여기서 권한을 따로 봅니다.
"""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.security import Viewer, require_admin, require_user
from app.core.timeutil import kst_iso
from app.db.session import get_db
from app.models import SupportPost, SupportTicket, Team

router = APIRouter(prefix="/api/support", tags=["support"], dependencies=[Depends(require_user)])

POST_KINDS = ("notice", "release")
TICKET_KIND = "bug"                         # 새로 받는 종류 (예전 자료에는 'idea' 도 있습니다)
STATUSES = ("open", "doing", "done")       # 접수 · 처리 중 · 완료


def bad(msg: str) -> HTTPException:
    return HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=msg)


# ------------------------------------------------------------------ 공지 · 릴리즈 노트
class PostIn(BaseModel):
    kind: str = "notice"
    title: str = Field(default="", max_length=400)
    body: str = Field(default="", max_length=20000)
    version: str = Field(default="", max_length=60)
    pinned: bool = False


def _post_out(p: SupportPost) -> dict[str, Any]:
    return {
        "id": p.id, "kind": p.kind, "title": p.title, "body": p.body,
        "version": p.version, "pinned": p.pinned, "author": p.author_name,
        "createdAt": kst_iso(p.created_at),
    }


def _post_clean(body: PostIn) -> dict[str, Any]:
    if body.kind not in POST_KINDS:
        raise bad("글 종류가 올바르지 않습니다.")
    title = " ".join(body.title.split()).strip()
    if not title:
        raise bad("제목을 입력하세요.")
    text = body.body.strip()
    if not text:
        raise bad("내용을 입력하세요.")
    return {
        "kind": body.kind, "title": title[:200], "body": text,
        "version": body.version.strip()[:30] if body.kind == "release" else "",
        "pinned": body.pinned if body.kind == "notice" else False,
    }


@router.get("/posts")
def list_posts(kind: str = "notice", db: Session = Depends(get_db)) -> list[dict[str, Any]]:
    if kind not in POST_KINDS:
        raise bad("글 종류가 올바르지 않습니다.")
    rows = (
        db.query(SupportPost).filter(SupportPost.kind == kind)
        .order_by(SupportPost.pinned.desc(), SupportPost.created_at.desc(), SupportPost.id.desc())
        .all()
    )
    return [_post_out(p) for p in rows]


@router.post("/posts", status_code=status.HTTP_201_CREATED)
def create_post(
    body: PostIn, db: Session = Depends(get_db), viewer: Viewer = Depends(require_admin),
) -> dict[str, Any]:
    p = SupportPost(**_post_clean(body), author_name=viewer.name)
    db.add(p)
    db.commit()
    db.refresh(p)
    return _post_out(p)


def _post(db: Session, post_id: int) -> SupportPost:
    p = db.get(SupportPost, post_id)
    if p is None:
        raise HTTPException(status_code=404, detail="글을 찾을 수 없습니다.")
    return p


@router.put("/posts/{post_id}", dependencies=[Depends(require_admin)])
def update_post(post_id: int, body: PostIn, db: Session = Depends(get_db)) -> dict[str, Any]:
    p = _post(db, post_id)
    data = _post_clean(body)
    data.pop("kind")           # 공지를 릴리즈 노트로 바꾸는 일은 없습니다
    for k, v in data.items():
        setattr(p, k, v)
    db.commit()
    db.refresh(p)
    return _post_out(p)


@router.delete("/posts/{post_id}", status_code=status.HTTP_204_NO_CONTENT,
               dependencies=[Depends(require_admin)])
def delete_post(post_id: int, db: Session = Depends(get_db)) -> None:
    db.delete(_post(db, post_id))
    db.commit()


# ------------------------------------------------------------------ 버그 신고
class TicketIn(BaseModel):
    kind: str = TICKET_KIND
    title: str = Field(default="", max_length=400)
    body: str = Field(default="", max_length=20000)


class AnswerIn(BaseModel):
    answer: str = Field(default="", max_length=20000)
    status: str = "done"


def _ticket_out(t: SupportTicket, viewer: Viewer) -> dict[str, Any]:
    mine = t.user_id == viewer.user.id
    return {
        "id": t.id, "kind": t.kind, "title": t.title, "body": t.body, "status": t.status,
        "author": t.author_name, "team": t.team_name, "mine": mine,
        "answer": t.answer, "answeredBy": t.answered_by,
        "answeredAt": kst_iso(t.answered_at) if t.answered_at else "",
        "createdAt": kst_iso(t.created_at),
        # 답이 달리기 전, 접수 상태일 때만 올린 사람이 고치거나 거둘 수 있습니다.
        "canChange": mine and t.status == "open" and not t.answer,
    }


def _ticket_clean(body: TicketIn) -> dict[str, Any]:
    """제목 · 내용만 다듬습니다. 종류는 새로 올릴 때만 정하고, 고칠 때는 그대로 둡니다."""
    title = " ".join(body.title.split()).strip()
    if not title:
        raise bad("제목을 입력하세요.")
    text = body.body.strip()
    if not text:
        raise bad("내용을 입력하세요.")
    return {"title": title[:200], "body": text}


@router.get("/tickets")
def list_tickets(
    db: Session = Depends(get_db), viewer: Viewer = Depends(require_user),
) -> list[dict[str, Any]]:
    q = db.query(SupportTicket)
    if not viewer.is_admin:
        q = q.filter(SupportTicket.user_id == viewer.user.id)
    rows = q.order_by(SupportTicket.created_at.desc(), SupportTicket.id.desc()).all()
    return [_ticket_out(t, viewer) for t in rows]


@router.get("/summary")
def summary(
    db: Session = Depends(get_db), viewer: Viewer = Depends(require_user),
) -> dict[str, int]:
    """메뉴 옆에 붙일 숫자. 관리자에게는 아직 답하지 않은 요청 수를 알려 줍니다."""
    if not viewer.is_admin:
        return {"openTickets": 0}
    n = db.query(SupportTicket).filter(SupportTicket.status != "done").count()
    return {"openTickets": n}


@router.post("/tickets", status_code=status.HTTP_201_CREATED)
def create_ticket(
    body: TicketIn, db: Session = Depends(get_db), viewer: Viewer = Depends(require_user),
) -> dict[str, Any]:
    if body.kind != TICKET_KIND:
        raise bad("버그만 올릴 수 있습니다.")
    own_team = db.get(Team, viewer.user.team_id)
    t = SupportTicket(
        **_ticket_clean(body), kind=TICKET_KIND, user_id=viewer.user.id,
        author_name=viewer.name, team_name=own_team.name if own_team else "",
    )
    db.add(t)
    db.commit()
    db.refresh(t)
    return _ticket_out(t, viewer)


def _ticket(db: Session, ticket_id: int, viewer: Viewer) -> SupportTicket:
    t = db.get(SupportTicket, ticket_id)
    # 남의 요청은 '없는 것' 으로 답합니다. 번호를 바꿔 가며 남의 글을 엿볼 수 없게.
    if t is None or (not viewer.is_admin and t.user_id != viewer.user.id):
        raise HTTPException(status_code=404, detail="요청을 찾을 수 없습니다.")
    return t


@router.put("/tickets/{ticket_id}")
def update_ticket(
    ticket_id: int, body: TicketIn,
    db: Session = Depends(get_db), viewer: Viewer = Depends(require_user),
) -> dict[str, Any]:
    t = _ticket(db, ticket_id, viewer)
    if t.user_id != viewer.user.id:
        raise bad("올린 사람만 고칠 수 있습니다.")
    if t.status != "open" or t.answer:
        raise bad("답변이 달렸거나 처리 중인 요청은 고칠 수 없습니다. 새 요청으로 올려 주세요.")
    for k, v in _ticket_clean(body).items():
        setattr(t, k, v)
    db.commit()
    db.refresh(t)
    return _ticket_out(t, viewer)


@router.delete("/tickets/{ticket_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_ticket(
    ticket_id: int, db: Session = Depends(get_db), viewer: Viewer = Depends(require_user),
) -> None:
    t = _ticket(db, ticket_id, viewer)
    if not viewer.is_admin and (t.status != "open" or t.answer):
        raise bad("답변이 달렸거나 처리 중인 요청은 지울 수 없습니다.")
    db.delete(t)
    db.commit()


@router.post("/tickets/{ticket_id}/answer")
def answer_ticket(
    ticket_id: int, body: AnswerIn,
    db: Session = Depends(get_db), viewer: Viewer = Depends(require_admin),
) -> dict[str, Any]:
    t = _ticket(db, ticket_id, viewer)
    if body.status not in STATUSES:
        raise bad("처리 상태가 올바르지 않습니다.")
    answer = body.answer.strip()
    if body.status == "done" and not answer:
        raise bad("완료로 바꾸려면 답변을 적어 주세요.")
    if answer != t.answer:
        t.answer = answer
        t.answered_by = viewer.name if answer else ""
        t.answered_at = datetime.now(timezone.utc) if answer else None
    t.status = body.status
    db.commit()
    db.refresh(t)
    return _ticket_out(t, viewer)
