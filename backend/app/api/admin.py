"""
관리자 — 팀과 계정 관리.

계정은 여기서만 만듭니다(스스로 가입하는 길은 없습니다). 비밀번호는 관리자도
정하지 않습니다 — 서버가 임시 비밀번호를 만들어 한 번만 보여 주고, 본인이
처음 들어와 새 비밀번호를 정합니다. 관리자가 남의 비밀번호를 아는 상태가
오래 남지 않게 하려는 것입니다.
"""
from __future__ import annotations

import re
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core import security
from app.core.security import ROLE_LABEL, ROLES, Viewer, require_admin
from app.core.timeutil import kst_iso
from app.db.session import get_db
from app.models import Project, Review, Team, User

router = APIRouter(prefix="/api/admin", tags=["admin"], dependencies=[Depends(require_admin)])

USERNAME_RE = re.compile(r"^[a-z0-9][a-z0-9._-]{2,39}$")


def bad(msg: str) -> HTTPException:
    return HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=msg)


def _user_out(u: User, team_names: dict[int, str]) -> dict[str, Any]:
    if not u.active:
        state = "off"
    elif u.locked:
        state = "locked"
    elif u.must_change:
        state = "temp"
    else:
        state = "ok"
    return {
        "id": u.id,
        "username": u.username,
        "name": u.name,
        "role": u.role,
        "roleLabel": ROLE_LABEL.get(u.role, u.role),
        "teamId": u.team_id,
        "teamName": team_names.get(u.team_id, ""),
        "active": u.active,
        # ok 사용 중 · temp 임시 비밀번호 · locked 잠김 · off 사용 중지
        "state": state,
        "lastLoginAt": kst_iso(u.last_login_at) if u.last_login_at else "",
    }


def _overview(db: Session) -> dict[str, Any]:
    teams = db.query(Team).order_by(Team.name).all()
    names = {t.id: t.name for t in teams}
    users = db.query(User).order_by(User.team_id, User.name, User.username).all()
    user_count = dict(db.query(User.team_id, func.count()).group_by(User.team_id).all())
    proj_count = dict(db.query(Project.team_id, func.count()).group_by(Project.team_id).all())
    return {
        "teams": [
            {"id": t.id, "name": t.name,
             "users": user_count.get(t.id, 0), "projects": proj_count.get(t.id, 0)}
            for t in teams
        ],
        "users": [_user_out(u, names) for u in users],
    }


@router.get("/overview")
def overview(db: Session = Depends(get_db)) -> dict[str, Any]:
    return _overview(db)


# ------------------------------------------------------------------ 팀
class TeamIn(BaseModel):
    name: str = Field(default="", max_length=120)


def _team_name(db: Session, raw: str, except_id: int | None = None) -> str:
    name = " ".join(raw.split()).strip()
    if not name:
        raise bad("팀 이름을 입력하세요.")
    if len(name) > 80:
        raise bad("팀 이름이 너무 깁니다.")
    q = db.query(Team).filter(func.lower(Team.name) == name.lower())
    if except_id is not None:
        q = q.filter(Team.id != except_id)
    if q.first() is not None:
        raise bad("같은 이름의 팀이 이미 있습니다.")
    return name


@router.post("/teams", status_code=status.HTTP_201_CREATED)
def create_team(body: TeamIn, db: Session = Depends(get_db)) -> dict[str, Any]:
    db.add(Team(name=_team_name(db, body.name)))
    db.commit()
    return _overview(db)


def _team(db: Session, team_id: int) -> Team:
    t = db.get(Team, team_id)
    if t is None:
        raise HTTPException(status_code=404, detail="팀을 찾을 수 없습니다.")
    return t


@router.put("/teams/{team_id}")
def rename_team(team_id: int, body: TeamIn, db: Session = Depends(get_db)) -> dict[str, Any]:
    t = _team(db, team_id)
    t.name = _team_name(db, body.name, except_id=t.id)
    db.commit()
    return _overview(db)


@router.delete("/teams/{team_id}")
def delete_team(team_id: int, db: Session = Depends(get_db)) -> dict[str, Any]:
    t = _team(db, team_id)
    # 사람이나 자료가 남은 팀은 지우지 않습니다. 지우면 그 사업을 볼 사람이
    # 없어져 자료가 있는데도 아무에게도 안 보이게 됩니다.
    if db.query(User).filter(User.team_id == t.id).count():
        raise bad("계정이 남아 있는 팀은 지울 수 없습니다. 계정을 다른 팀으로 옮긴 뒤 지워 주세요.")
    if (db.query(Project).filter(Project.team_id == t.id).count()
            or db.query(Review).filter(Review.team_id == t.id).count()):
        raise bad("사업이나 검토 목록이 남아 있는 팀은 지울 수 없습니다.")
    db.delete(t)
    db.commit()
    return _overview(db)


# ------------------------------------------------------------------ 계정
class UserCreate(BaseModel):
    username: str = Field(default="", max_length=80)
    name: str = Field(default="", max_length=120)
    role: str = "member"
    teamId: int = 0


class UserUpdate(BaseModel):
    name: str = Field(default="", max_length=120)
    role: str = "member"
    teamId: int = 0
    active: bool = True


def _name(raw: str) -> str:
    name = " ".join(raw.split()).strip()
    if not name:
        raise bad("이름을 입력하세요.")
    return name[:60]


def _role(raw: str) -> str:
    if raw not in ROLES:
        raise bad("권한 값이 올바르지 않습니다.")
    return raw


def _active_admins(db: Session, except_id: int | None = None) -> int:
    q = db.query(User).filter(User.role == "admin", User.active.is_(True))
    if except_id is not None:
        q = q.filter(User.id != except_id)
    return q.count()


@router.post("/users", status_code=status.HTTP_201_CREATED)
def create_user(body: UserCreate, db: Session = Depends(get_db)) -> dict[str, Any]:
    username = body.username.strip().lower()
    if not USERNAME_RE.match(username):
        raise bad("아이디는 영문 소문자 · 숫자 · . _ - 로 3~40자, 첫 글자는 영문이나 숫자로 정해 주세요.")
    if db.query(User).filter(User.username == username).first() is not None:
        raise bad("이미 있는 아이디입니다.")
    team = _team(db, body.teamId)

    temp = security.temp_password()
    db.add(User(
        username=username, name=_name(body.name), role=_role(body.role), team_id=team.id,
        password_hash=security.hash_password(temp), must_change=True,
    ))
    db.commit()
    # 임시 비밀번호는 지금 한 번만 돌려줍니다. 서버에는 해시만 남습니다.
    return {**_overview(db), "tempPassword": temp, "username": username}


def _user(db: Session, user_id: int) -> User:
    u = db.get(User, user_id)
    if u is None:
        raise HTTPException(status_code=404, detail="계정을 찾을 수 없습니다.")
    return u


@router.put("/users/{user_id}")
def update_user(
    user_id: int, body: UserUpdate,
    db: Session = Depends(get_db), viewer: Viewer = Depends(require_admin),
) -> dict[str, Any]:
    u = _user(db, user_id)
    role = _role(body.role)
    team = _team(db, body.teamId)

    losing_admin = u.role == "admin" and u.active and (role != "admin" or not body.active)
    if losing_admin:
        if u.id == viewer.user.id:
            raise bad("내 관리자 권한은 스스로 내려놓을 수 없습니다. 다른 관리자에게 부탁해 주세요.")
        # 관리자가 한 명도 안 남으면 계정을 만들거나 풀어 줄 사람이 없어집니다.
        if _active_admins(db, except_id=u.id) == 0:
            raise bad("관리자는 한 명 이상 있어야 합니다.")

    u.name, u.role, u.team_id, u.active = _name(body.name), role, team.id, body.active
    db.commit()
    return _overview(db)


@router.post("/users/{user_id}/reset-password")
def reset_password(user_id: int, db: Session = Depends(get_db)) -> dict[str, Any]:
    """
    비밀번호 초기화. 잠긴 계정도 이것으로 풉니다.
    해시가 바뀌므로 그 계정으로 들어와 있던 화면은 모두 로그아웃됩니다.
    """
    u = _user(db, user_id)
    temp = security.temp_password()
    u.password_hash = security.hash_password(temp)
    u.must_change = True
    u.locked = False
    u.locked_until = None
    u.failed_count = 0
    db.commit()
    return {**_overview(db), "tempPassword": temp, "username": u.username}


@router.delete("/users/{user_id}")
def delete_user(
    user_id: int, db: Session = Depends(get_db), viewer: Viewer = Depends(require_admin),
) -> dict[str, Any]:
    u = _user(db, user_id)
    if u.id == viewer.user.id:
        raise bad("내 계정은 스스로 지울 수 없습니다.")
    if u.role == "admin" and u.active and _active_admins(db, except_id=u.id) == 0:
        raise bad("관리자는 한 명 이상 있어야 합니다.")
    db.delete(u)
    db.commit()
    return _overview(db)
