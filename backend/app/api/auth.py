"""로그인 · 로그아웃 · 로그인 상태 확인 · 내 비밀번호 바꾸기"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core import security
from app.core.config import Settings, get_settings
from app.core.security import ROLE_LABEL, Viewer
from app.db.session import get_db
from app.models import Team, User

router = APIRouter(prefix="/api/auth", tags=["auth"])

# 아이디가 있는지 없는지 드러나지 않도록, 틀렸을 때는 늘 같은 말을 합니다.
WRONG = "아이디 또는 비밀번호가 맞지 않습니다.\n계속 안 되면 관리자에게 문의해 주세요."
LOCKED = (
    "비밀번호를 여러 번 틀려 계정이 잠겼습니다. "
    "관리자에게 비밀번호 초기화를 요청해 주세요."
)


class LoginBody(BaseModel):
    username: str = Field(default="", max_length=80)
    password: str = Field(default="", max_length=200)
    remember: bool = False


def _client_ip(request: Request) -> str:
    return request.client.host if request.client else "unknown"


def _aware(dt: datetime) -> datetime:
    # SQLite 는 시간대를 떼고 돌려줍니다. 저장은 늘 UTC 입니다.
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def session_out(viewer: Viewer | None, db: Session) -> dict[str, Any]:
    if viewer is None:
        return {"authenticated": False}
    u = viewer.user
    own_team = viewer.team if viewer.own_team else db.get(Team, u.team_id)
    out: dict[str, Any] = {
        "authenticated": True,
        "user": {
            "id": u.id,
            "username": u.username,
            "name": viewer.name,
            "role": u.role,
            "roleLabel": ROLE_LABEL.get(u.role, u.role),
            "teamId": u.team_id,
            "teamName": own_team.name if own_team else "",
        },
        # 지금 보고 있는 팀 (관리자가 다른 팀으로 바꿔 보는 중일 수 있습니다)
        "viewTeamId": viewer.team_id,
        "viewTeamName": viewer.team.name,
        "canEdit": viewer.can_edit and not u.must_change,
        "isAdmin": viewer.is_admin,
        "mustChange": u.must_change,
        "teams": [],
    }
    if viewer.is_admin and not u.must_change:
        out["teams"] = [
            {"id": t.id, "name": t.name}
            for t in db.query(Team).order_by(Team.name).all()
        ]
    return out


@router.get("/session")
def read_session(
    request: Request,
    settings: Settings = Depends(get_settings),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return session_out(security.read_viewer(request, settings, db), db)


@router.post("/login")
def login(
    body: LoginBody,
    request: Request,
    response: Response,
    settings: Settings = Depends(get_settings),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    ip = _client_ip(request)
    if security.throttle.check(ip):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="이 PC 에서 로그인 시도가 너무 많았습니다.\n잠시 뒤 다시 시도하거나 관리자에게 문의해 주세요.",
        )

    username = body.username.strip().lower()
    user = db.query(User).filter(User.username == username).one_or_none() if username else None

    if user is None or not user.active:
        security.burn_time(body.password)
        security.throttle.fail(ip)
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=WRONG)

    now = datetime.now(timezone.utc)
    if user.locked:
        raise HTTPException(status_code=status.HTTP_423_LOCKED, detail=LOCKED)
    if user.locked_until and _aware(user.locked_until) > now:
        raise HTTPException(
            status_code=status.HTTP_423_LOCKED,
            detail=f"비밀번호를 여러 번 틀렸습니다. {security.ADMIN_LOCK_MINUTES}분 뒤에 다시 시도해 주세요.",
        )

    if not security.verify_hash(user.password_hash, body.password):
        security.throttle.fail(ip)
        user.failed_count = (user.failed_count or 0) + 1
        just_locked = user.failed_count >= security.MAX_FAILS
        if just_locked:
            user.failed_count = 0
            if user.role == "admin":
                # 관리자까지 영영 잠그면 풀어 줄 사람이 없습니다.
                user.locked_until = now + timedelta(minutes=security.ADMIN_LOCK_MINUTES)
            else:
                user.locked = True
        db.commit()
        if just_locked and user.role != "admin":
            raise HTTPException(status_code=status.HTTP_423_LOCKED, detail=LOCKED)
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=WRONG)

    security.throttle.succeed(ip)
    user.failed_count = 0
    user.locked_until = None
    user.last_login_at = now
    db.commit()

    security.issue_session(response, settings, user, remember=body.remember)
    team = db.get(Team, user.team_id)
    return session_out(Viewer(user=user, team=team, remember=body.remember), db)


@router.post("/logout")
def logout(response: Response) -> dict[str, Any]:
    security.clear_session(response)
    return {"authenticated": False}


class PasswordBody(BaseModel):
    current: str = Field(default="", max_length=200)
    new: str = Field(default="", max_length=200)


@router.post("/password")
def change_password(
    body: PasswordBody,
    request: Request,
    response: Response,
    settings: Settings = Depends(get_settings),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """
    내 비밀번호 바꾸기. 임시 비밀번호 상태에서도 부를 수 있어야 하므로
    require_user 를 쓰지 않고 쿠키만 직접 확인합니다.
    """
    viewer = security.read_viewer(request, settings, db)
    if viewer is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="로그인이 필요합니다.")
    user = viewer.user

    if not security.verify_hash(user.password_hash, body.current):
        raise HTTPException(status_code=400, detail="지금 비밀번호가 맞지 않습니다.")
    if body.new == body.current:
        raise HTTPException(status_code=400, detail="지금과 다른 비밀번호로 정해 주세요.")
    problem = security.check_new_password(body.new, user.username)
    if problem:
        raise HTTPException(status_code=400, detail=problem)

    user.password_hash = security.hash_password(body.new)
    user.must_change = False
    user.failed_count = 0
    db.commit()

    # 비밀번호가 바뀌면 예전 쿠키는 모두 끊깁니다. 지금 이 브라우저만 새로 내줍니다.
    view = viewer.team_id if not viewer.own_team else None
    security.issue_session(response, settings, user, remember=viewer.remember, view_team_id=view)
    return session_out(viewer, db)


class ViewTeamBody(BaseModel):
    teamId: int | None = None


@router.post("/view-team")
def view_team(
    body: ViewTeamBody,
    response: Response,
    viewer: Viewer = Depends(security.require_admin),
    settings: Settings = Depends(get_settings),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """관리자가 다른 팀 자료를 볼 때. 그동안은 보기만 할 수 있습니다."""
    team = db.get(Team, body.teamId) if body.teamId is not None else None
    if body.teamId is not None and team is None:
        raise HTTPException(status_code=404, detail="팀을 찾을 수 없습니다.")
    user = viewer.user
    target = team or db.get(Team, user.team_id)
    view = target.id if target.id != user.team_id else None
    security.issue_session(response, settings, user, remember=viewer.remember, view_team_id=view)
    return session_out(Viewer(user=user, team=target, remember=viewer.remember), db)
