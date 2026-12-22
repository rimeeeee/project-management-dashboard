"""teams, users, support — 팀 · 계정 · 고객 지원

비밀번호 한 개로 들어오던 구조를 팀 · 계정 구조로 옮깁니다.

  · 새 표: teams, users, announcement_team_favorites, support_posts, support_tickets
  · projects · reviews 에 team_id 칸
  · 기본 팀을 만들고 지금 있는 사업 · 검토 목록 · 관심 공고 · 화면 설정을 그 팀으로
  · 첫 관리자 계정(admin) — 지금까지 쓰던 공용 비밀번호를 이어받습니다

실제 일은 app/db/upgrade.py 가 합니다. 서버가 켜질 때도 같은 함수를 부르므로
(alembic 을 빠뜨려도 화면이 죽지 않게) 이미 된 것은 건너뛰도록 짜여 있습니다.

Revision ID: f1a27c3d9b40
Revises: c92e4a17b6d8
Create Date: 2026-12-22 10:00:00
"""
from __future__ import annotations

from alembic import op

from app.db import upgrade as accounts


revision = 'f1a27c3d9b40'
down_revision = 'c92e4a17b6d8'
branch_labels = None
depends_on = None


def upgrade() -> None:
    accounts.apply(op.get_bind())


def downgrade() -> None:
    # 되돌리지 않습니다. 팀별로 나뉜 자료를 다시 하나로 합치면 어느 팀 것인지가
    # 사라지고, 계정을 지우면 아무도 들어올 수 없게 됩니다. 되돌려야 한다면
    # 올리기 전에 받아 둔 백업으로 복원해 주세요.
    raise RuntimeError("이 변경은 되돌릴 수 없습니다. 백업으로 복원해 주세요.")
