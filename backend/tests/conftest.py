"""테스트는 임시 데이터베이스에서 돌립니다. 개발용 데이터를 건드리지 않습니다."""
from __future__ import annotations

import os
import tempfile
from datetime import date
from pathlib import Path

import pytest

_tmp = Path(tempfile.mkdtemp(prefix="bizdash-test-"))
os.environ["DATABASE_URL"] = f"sqlite+pysqlite:///{_tmp}/test.db"
os.environ["APP_PASSWORD_HASH"] = ""
os.environ["SECRET_KEY"] = "test-only-key"
# 테스트는 http 로 돕니다. 개발 PC 의 .env 가 https 용(COOKIE_SECURE=true)이면
# 쿠키가 돌아오지 않아 로그인한 뒤의 요청이 모두 401 이 됩니다.
os.environ["COOKIE_SECURE"] = "false"
os.environ["CORS_ORIGINS"] = ""
os.environ["ROLE"] = "all"

from fastapi.testclient import TestClient        # noqa: E402
from sqlalchemy import event                     # noqa: E402

from app.core import security                           # noqa: E402
from app.db.session import Base, SessionLocal, engine   # noqa: E402
from app.main import app                                # noqa: E402
from app.models import (                                # noqa: E402
    Project, ProjectCategory, ProjectKpi, ProjectStageNote, ProjectTask,
    Review, Team, User,
)

PASSWORD = "test-pass-2026"
# 해시는 일부러 느리게 만든 계산이라 테스트마다 새로 만들면 전체가 느려집니다.
_HASH = security.hash_password(PASSWORD)


# 테스트가 팀을 적지 않고 넣는 사업 · 검토 항목은 1번 팀(우리 팀) 것으로 봅니다.
# 팀이 생기기 전에 쓴 테스트들이 그대로 돌게 하려는 것입니다.
@event.listens_for(Project, "before_insert")
@event.listens_for(Review, "before_insert")
def _default_team(_mapper, _conn, target):  # noqa: ANN001
    if target.team_id is None:
        target.team_id = 1


@pytest.fixture()
def db():
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    security.throttle.by_ip.clear()
    s = SessionLocal()
    s.add_all([Team(id=1, name="우리 팀"), Team(id=2, name="다른 팀")])
    s.flush()
    s.add_all([
        User(username="admin", name="관리자", role="admin", team_id=1, password_hash=_HASH),
        User(username="lead", name="담당자", role="manager", team_id=1, password_hash=_HASH),
        User(username="member", name="팀원", role="member", team_id=1, password_hash=_HASH),
        User(username="other", name="다른팀 담당자", role="manager", team_id=2, password_hash=_HASH),
    ])
    p = Project(
        id="t1", name="테스트 사업", agency="보건복지부",
        start=date(2026, 6, 1), end=date(2027, 5, 31),
        budget=1_000_000_000, cycle="주간", stage=1, team_id=1,
    )
    p.categories += [ProjectCategory(name="인건비", budget_amount=400_000_000, sort_order=0),
                     ProjectCategory(name="여비", budget_amount=100_000_000, sort_order=1)]
    p.tasks += [ProjectTask(name="과제 A", done=True, sort_order=0),
                ProjectTask(name="과제 B", done=False, sort_order=1)]
    p.kpis += [ProjectKpi(name="논문", unit="건", target=4, sort_order=0)]
    p.stage_notes += [ProjectStageNote(stage_index=i, note="") for i in range(5)]
    s.add(p)
    s.commit()
    yield s
    s.close()


def login_as(username: str, password: str = PASSWORD) -> TestClient:
    c = TestClient(app)
    r = c.post("/api/auth/login", json={"username": username, "password": password})
    assert r.status_code == 200, r.text
    return c


@pytest.fixture()
def client(db):
    """우리 팀 담당자 — 등록 · 수정 · 삭제를 할 수 있는 보통의 사용자."""
    return login_as("lead")


@pytest.fixture()
def admin(db):
    return login_as("admin")


@pytest.fixture()
def member(db):
    """우리 팀 팀원 — 보기 전용."""
    return login_as("member")


@pytest.fixture()
def other(db):
    """다른 팀 담당자."""
    return login_as("other")
