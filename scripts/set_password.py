"""
계정 비밀번호를 서버에서 직접 다시 정합니다 (비상용).

    .venv/bin/python scripts/set_password.py            ← admin 계정
    .venv/bin/python scripts/set_password.py kimsy      ← 다른 계정

평소에는 쓸 일이 없습니다. 비밀번호 초기화는 관리자 화면에서 합니다.
이 스크립트는 관리자가 모두 비밀번호를 잊었거나 잠겨서, 화면으로는
풀어 줄 사람이 없을 때 서버 PC 에서 돌립니다.

비밀번호 자체는 저장하지 않고 해시만 남깁니다. 잠금도 함께 풀고,
그 계정으로 들어와 있던 화면은 모두 로그아웃됩니다.
"""
from __future__ import annotations

import getpass
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))

from app.core.security import check_new_password, hash_password  # noqa: E402
from app.db.session import SessionLocal  # noqa: E402
from app.main import ensure_tables  # noqa: E402
from app.models import User  # noqa: E402


def main() -> int:
    username = (sys.argv[1] if len(sys.argv) > 1 else "admin").strip().lower()

    # 계정 표가 아직 없는 서버(막 올린 직후)에서도 돌 수 있게 먼저 맞춰 둡니다.
    ensure_tables()

    with SessionLocal() as db:
        user = db.query(User).filter(User.username == username).one_or_none()
        if user is None:
            names = ", ".join(u.username for u in db.query(User).order_by(User.username))
            print(f"'{username}' 계정이 없습니다. 있는 계정: {names}")
            return 1

        pw = getpass.getpass(f"{username} 의 새 비밀번호: ")
        problem = check_new_password(pw, username)
        if problem:
            print(problem)
            return 1
        if pw != getpass.getpass("한 번 더 입력: "):
            print("두 번 입력한 비밀번호가 다릅니다.")
            return 1

        user.password_hash = hash_password(pw)
        user.must_change = False
        user.locked = False
        user.locked_until = None
        user.failed_count = 0
        user.active = True
        db.commit()

    print(f"'{username}' 의 비밀번호를 바꾸고 잠금을 풀었습니다. 바로 로그인할 수 있습니다.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
