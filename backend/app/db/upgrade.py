"""
'비밀번호 한 개' 시절의 데이터베이스를 팀 · 계정 구조로 옮깁니다.

몇 번을 돌려도 결과가 같습니다(이미 된 것은 건너뜁니다). 그래서 두 곳에서 부릅니다.
  · 서버가 켜질 때 (app/main.py)
  · alembic upgrade head (alembic/versions/f1a2…_teams_users_support.py)

서버에서 alembic 을 빠뜨려도 화면이 '그런 컬럼이 없다' 로 죽지 않게 하려는 것입니다.

하는 일
  1) 새 표 만들기 — 팀, 계정, 팀별 관심 공고, 고객 지원
  2) 사업 · 검토 목록에 team_id 칸 달기
  3) 팀이 하나도 없으면 기본 팀을 만들고, 주인 없는 자료를 그 팀에 넣기
  4) 예전 관심 공고 · 화면 설정을 기본 팀 것으로 옮기기
  5) 계정이 하나도 없으면 첫 관리자(admin) 만들기
"""
from __future__ import annotations

import logging

from sqlalchemy import inspect, text
from sqlalchemy.engine import Connection

from app.core.config import DEV_PASSWORD, get_settings

log = logging.getLogger("bizdash")

# 계정이 없던 때 로그인 화면에 적혀 있던 팀 이름입니다. 관리자 화면에서 바꿀 수 있습니다.
DEFAULT_TEAM = "디지털전략팀"
FIRST_ADMIN = "admin"

_NEW_TABLES = (
    "teams", "users", "announcement_team_favorites", "support_posts", "support_tickets",
)
_TEAM_OWNED = ("projects", "reviews")
_TEAM_SETTINGS = ("ann_filter", "manual_url")


def apply(conn: Connection) -> None:
    from app.core.security import hash_password
    from app.db.session import Base
    import app.models  # noqa: F401  — 표 정의를 등록합니다

    meta = Base.metadata

    # 1) 새 표
    meta.create_all(conn, tables=[meta.tables[t] for t in _NEW_TABLES], checkfirst=True)

    # 2) team_id 칸. 이미 있는 표에는 create_all 이 칸을 더해 주지 않습니다.
    insp = inspect(conn)
    existing = set(insp.get_table_names())
    for table in _TEAM_OWNED:
        if table not in existing:
            continue
        cols = {c["name"] for c in insp.get_columns(table)}
        if "team_id" not in cols:
            conn.execute(text(f"ALTER TABLE {table} ADD COLUMN team_id INTEGER REFERENCES teams(id)"))
            conn.execute(text(
                f"CREATE INDEX IF NOT EXISTS ix_{table}_team_id ON {table} (team_id)"))
            log.info("%s 표에 team_id 칸을 더했습니다.", table)

    # 3) 기본 팀
    team_id = conn.execute(text("SELECT id FROM teams ORDER BY id LIMIT 1")).scalar()
    if team_id is None:
        conn.execute(meta.tables["teams"].insert().values(name=DEFAULT_TEAM))
        team_id = conn.execute(text("SELECT id FROM teams ORDER BY id LIMIT 1")).scalar()
        log.info("기본 팀 '%s' 을 만들었습니다.", DEFAULT_TEAM)
    for table in _TEAM_OWNED:
        if table in existing:
            conn.execute(
                text(f"UPDATE {table} SET team_id = :t WHERE team_id IS NULL"), {"t": team_id})

    # 4-1) 예전 관심 공고 (팀 구분 없이 모두가 함께 보던 것) → 기본 팀
    if "announcement_favorites" in existing:
        conn.execute(text(
            "INSERT INTO announcement_team_favorites (team_id, announcement_id, created_at) "
            "SELECT :t, f.announcement_id, f.created_at FROM announcement_favorites f "
            "WHERE NOT EXISTS (SELECT 1 FROM announcement_team_favorites n "
            "  WHERE n.team_id = :t AND n.announcement_id = f.announcement_id)"
        ), {"t": team_id})
        conn.execute(text("DROP TABLE announcement_favorites"))
        log.info("관심 공고를 기본 팀 것으로 옮겼습니다.")

    # 4-2) 화면 설정 — 키 뒤에 팀 번호를 붙입니다 (ann_filter → ann_filter:1)
    if "app_settings" in existing:
        for key in _TEAM_SETTINGS:
            new_key = f"{key}:{team_id}"
            has_new = conn.execute(
                text("SELECT 1 FROM app_settings WHERE key = :k"), {"k": new_key}).scalar()
            if has_new:
                conn.execute(text("DELETE FROM app_settings WHERE key = :k"), {"k": key})
            else:
                conn.execute(
                    text("UPDATE app_settings SET key = :n WHERE key = :k"),
                    {"n": new_key, "k": key})

    # 5) 첫 관리자
    if conn.execute(text("SELECT COUNT(*) FROM users")).scalar() == 0:
        settings = get_settings()
        # 지금까지 쓰던 공용 비밀번호를 그대로 이어받습니다. 그래야 올린 직후에도
        # 들어올 수 있습니다. 다만 그 비밀번호는 여러 사람이 아는 것이라,
        # 처음 들어오면 새 비밀번호부터 정하게 합니다(must_change).
        inherited = settings.app_password_hash.strip()
        conn.execute(meta.tables["users"].insert().values(
            username=FIRST_ADMIN,
            name="관리자",
            password_hash=inherited or hash_password(DEV_PASSWORD),
            role="admin",
            team_id=team_id,
            active=True,
            must_change=True,
            failed_count=0,
            locked=False,
        ))
        log.warning(
            "첫 관리자 계정을 만들었습니다 — 아이디 '%s', 비밀번호는 %s. "
            "들어오면 새 비밀번호를 정하게 됩니다.",
            FIRST_ADMIN,
            "지금까지 쓰던 공용 비밀번호" if inherited else f"개발용 기본값({DEV_PASSWORD})",
        )
