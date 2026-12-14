"""
첫 화면 목록과 실행 설정(/app-config.js).

목록에 할 일이 함께 와야 화면이 사업마다 상세를 따로 받지 않습니다
(예전에는 사업이 7개면 요청이 8번 나갔습니다).

/app-config.js 는 화면이 API 포트를 빌드 값 대신 서버 설정에서 받게 합니다.
API_PORT 를 적지 않은 ROLE=web 서버는 지금까지와 똑같이 빌드 값을 써야 합니다.
"""
from __future__ import annotations

from datetime import date

from app.core.config import Settings
from app.main import app_config_js
from app.models import ProjectTodo


def test_목록에_할_일이_함께_온다(client, db):
    db.add(ProjectTodo(id="td1", project_id="t1", text="협약서 제출",
                       due=date(2026, 7, 1), done=False, sort_order=0))
    db.commit()
    r = client.get("/api/projects")
    assert r.status_code == 200
    row = next(p for p in r.json() if p["id"] == "t1")
    assert row["todos"] == [
        {"id": "td1", "text": "협약서 제출", "due": "2026-07-01", "done": False}
    ]
    # 상세와 같은 모양이어야 화면이 둘을 섞어 써도 어긋나지 않습니다
    assert client.get("/api/projects/t1").json()["todos"] == row["todos"]


def _s(**kw) -> Settings:
    return Settings(_env_file=None, **kw)


def test_한_포트로_쓰면_포트를_비운다():
    assert app_config_js(_s(role="all", api_port="8081")) == 'window.__BIZDASH__ = {"apiPort": ""};\n'


def test_화면_서버에_포트를_적으면_그_포트를_알려준다():
    assert app_config_js(_s(role="web", api_port="9091")) == 'window.__BIZDASH__ = {"apiPort": "9091"};\n'


def test_포트를_적지_않으면_빌드_값을_그대로_쓴다():
    js = app_config_js(_s(role="web", api_port=""))
    assert "__BIZDASH__" not in js
    assert js.startswith("/*")


def test_app_config_는_화면_파일보다_먼저_잡힌다():
    """dist 안의 같은 이름 파일이나 index.html 이 대신 나가면 안 됩니다."""
    from fastapi.testclient import TestClient
    from app.main import app
    r = TestClient(app).get("/app-config.js")
    assert r.status_code == 200
    assert r.headers["content-type"].startswith("application/javascript")
    assert r.headers["cache-control"] == "no-store"
    assert "<!doctype" not in r.text.lower()
