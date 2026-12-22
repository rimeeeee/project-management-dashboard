# 시연 DB 에 빈 표만 만듭니다 (기본 팀 · 첫 관리자는 서버가 켜질 때 만듭니다).
# DATABASE_URL 환경변수가 가리키는 DB 에 만듭니다. make.mjs 가 부릅니다.
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "backend"))

from app.db.session import Base, engine  # noqa: E402
import app.models  # noqa: E402,F401

Base.metadata.create_all(engine)
print("tables:", len(Base.metadata.tables))
