"""
계정 · 팀 · 권한.

  팀원(member)   우리 팀 자료 보기만
  담당자(manager) 우리 팀 자료 등록 · 수정 · 삭제
  관리자(admin)   계정 · 팀 관리 + 다른 팀 자료 보기(보기만)
"""
from __future__ import annotations

from datetime import date

from fastapi.testclient import TestClient

from app.main import app
from app.models import Project, User
from tests.conftest import PASSWORD, login_as

LOGIN = "/api/auth/login"


def _other_project(db) -> None:
    db.add(Project(id="o1", name="다른 팀 사업", start=date(2026, 6, 1),
                   end=date(2027, 5, 31), team_id=2))
    db.commit()


# ------------------------------------------------------------------ 로그인
def test_아이디와_비밀번호로_들어온다(db):
    c = TestClient(app)
    assert c.get("/api/projects").status_code == 401
    r = c.post(LOGIN, json={"username": " LEAD ", "password": PASSWORD})
    assert r.status_code == 200
    s = c.get("/api/auth/session").json()
    assert s["user"]["username"] == "lead" and s["user"]["teamName"] == "우리 팀"
    assert s["canEdit"] is True and s["isAdmin"] is False and s["teams"] == []


def test_틀리면_아이디가_있는지_없는지_같은_말을_한다(db):
    c = TestClient(app)
    a = c.post(LOGIN, json={"username": "lead", "password": "x"})
    b = c.post(LOGIN, json={"username": "nobody", "password": "x"})
    assert a.status_code == b.status_code == 401
    assert a.json()["detail"] == b.json()["detail"]


def test_다섯_번_틀리면_잠기고_관리자가_초기화해야_풀린다(db, admin):
    c = TestClient(app)
    for _ in range(4):
        assert c.post(LOGIN, json={"username": "member", "password": "x"}).status_code == 401
    assert c.post(LOGIN, json={"username": "member", "password": "x"}).status_code == 423
    # 잠긴 뒤에는 맞는 비밀번호로도 못 들어옵니다
    r = c.post(LOGIN, json={"username": "member", "password": PASSWORD})
    assert r.status_code == 423 and "관리자" in r.json()["detail"]

    uid = db.query(User).filter(User.username == "member").one().id
    temp = admin.post(f"/api/admin/users/{uid}/reset-password").json()["tempPassword"]
    assert c.post(LOGIN, json={"username": "member", "password": PASSWORD}).status_code == 401
    assert c.post(LOGIN, json={"username": "member", "password": temp}).status_code == 200


def test_맞게_들어오면_틀린_횟수가_지워진다(db):
    c = TestClient(app)
    for _ in range(4):
        c.post(LOGIN, json={"username": "member", "password": "x"})
    assert c.post(LOGIN, json={"username": "member", "password": PASSWORD}).status_code == 200
    for _ in range(4):
        assert c.post(LOGIN, json={"username": "member", "password": "x"}).status_code == 401


def test_관리자는_영영_잠기지_않고_잠깐만_막힌다(db):
    c = TestClient(app)
    for _ in range(5):
        assert c.post(LOGIN, json={"username": "admin", "password": "x"}).status_code == 401
    assert c.post(LOGIN, json={"username": "admin", "password": PASSWORD}).status_code == 423
    u = db.query(User).filter(User.username == "admin").one()
    db.refresh(u)
    assert u.locked is False and u.locked_until is not None


def test_임시_비밀번호로는_새_비밀번호를_정하기_전까지_아무것도_못_한다(db, admin):
    r = admin.post("/api/admin/users", json={
        "username": "newbie", "name": "새 사람", "role": "manager", "teamId": 1})
    assert r.status_code == 201
    temp = r.json()["tempPassword"]

    c = login_as("newbie", temp)
    assert c.get("/api/auth/session").json()["mustChange"] is True
    assert c.get("/api/projects").status_code == 403

    # 비밀번호 규칙은 없지만, 받은 임시 비밀번호를 그대로 쓰는 것은 막습니다
    assert c.post("/api/auth/password", json={"current": temp, "new": temp}).status_code == 400
    assert c.post("/api/auth/password", json={"current": "wrong", "new": "long-enough-1"}).status_code == 400
    assert c.post("/api/auth/password", json={"current": temp, "new": "1234"}).status_code == 200
    assert c.get("/api/projects").status_code == 200
    assert c.get("/api/auth/session").json()["mustChange"] is False


def test_비밀번호가_바뀌면_다른_곳의_로그인은_풀린다(db):
    here, there = login_as("lead"), login_as("lead")
    assert here.post("/api/auth/password",
                     json={"current": PASSWORD, "new": "brand-new-pass"}).status_code == 200
    assert here.get("/api/projects").status_code == 200
    assert there.get("/api/projects").status_code == 401


def test_사용_중지한_계정은_바로_쫓겨난다(db, admin, member):
    u = db.query(User).filter(User.username == "member").one()
    r = admin.put(f"/api/admin/users/{u.id}", json={
        "name": "팀원", "role": "member", "teamId": 1, "active": False})
    assert r.status_code == 200
    assert member.get("/api/projects").status_code == 401
    assert TestClient(app).post(LOGIN, json={"username": "member", "password": PASSWORD}).status_code == 401


# ------------------------------------------------------------------ 팀별 자료
def test_다른_팀_사업은_보이지_않는다(db, client, other):
    _other_project(db)
    assert [p["id"] for p in client.get("/api/projects").json()] == ["t1"]
    assert [p["id"] for p in other.get("/api/projects").json()] == ["o1"]
    # 번호를 알아도 없는 사업으로 답합니다
    assert other.get("/api/projects/t1").status_code == 404
    assert other.get("/api/projects/t1/periods").status_code == 404
    assert other.get("/api/projects/t1/meetings").status_code == 404
    assert other.delete("/api/projects/t1").status_code == 404
    assert other.patch("/api/projects/t1/stage", json={"stage": 2}).status_code == 404


def test_같은_팀이면_같은_자료를_본다(db, client, member, admin):
    for c in (client, member, admin):
        assert [p["id"] for p in c.get("/api/projects").json()] == ["t1"]


def test_검토_목록과_설정과_관심_공고도_팀마다_따로다(db, client, other):
    body = {"name": "검토 사업", "verdict": "ok", "announcementId": "a1"}
    assert client.post("/api/reviews", json=body).status_code == 201
    assert other.get("/api/reviews").json() == []
    # 다른 팀이 먼저 담았어도 우리 팀은 담을 수 있습니다
    assert other.post("/api/reviews", json=body).status_code == 201
    rid = client.get("/api/reviews").json()[0]["id"]
    assert other.delete(f"/api/reviews/{rid}").status_code == 404

    client.patch("/api/settings/manual-url", json={"url": "https://example.test/ours"})
    assert client.get("/api/settings").json()["manual_url"]["url"] == "https://example.test/ours"
    assert other.get("/api/settings").json()["manual_url"]["url"] != "https://example.test/ours"

    client.patch("/api/settings/ann-filter", json={"include": ["AI"], "ministries": [], "amount": "all"})
    assert other.get("/api/settings").json()["ann_filter"]["include"] == []

    made = client.post("/api/announcements", json={
        "title": "공고 하나", "ministry": "보건복지부",
        "openFrom": "2026-12-01", "due": "2027-01-31"})
    assert made.status_code == 200, made.text
    aid = made.json()["id"]
    assert client.post(f"/api/announcements/{aid}/favorite").json()["fav"] is True
    ours = client.get("/api/announcements").json()["items"]
    theirs = other.get("/api/announcements").json()["items"]
    assert next(a for a in ours if a["id"] == aid)["fav"] is True
    # 공고 자체는 모든 팀이 함께 보고, 별표만 팀마다 다릅니다
    assert next(a for a in theirs if a["id"] == aid)["fav"] is False


# ------------------------------------------------------------------ 권한
def test_팀원은_보기만_한다(db, member):
    assert member.get("/api/auth/session").json()["canEdit"] is False
    assert member.get("/api/projects/t1").status_code == 200
    r = member.patch("/api/projects/t1/stage", json={"stage": 2})
    assert r.status_code == 403 and "보기 전용" in r.json()["detail"]
    assert member.delete("/api/projects/t1").status_code == 403
    assert member.post("/api/projects/t1/todos", json={"text": "할 일"}).status_code == 403
    assert member.post("/api/reviews", json={"name": "x"}).status_code == 403
    assert member.post("/api/collector/run").status_code == 403
    assert member.patch("/api/settings/manual-url", json={"url": "x"}).status_code == 403
    assert member.get("/api/admin/overview").status_code == 403


def test_담당자는_고치지만_관리자_화면은_못_쓴다(db, client):
    assert client.patch("/api/projects/t1/stage", json={"stage": 2}).status_code == 200
    assert client.get("/api/admin/overview").status_code == 403
    assert client.post("/api/admin/teams", json={"name": "새 팀"}).status_code == 403
    assert client.post("/api/auth/view-team", json={"teamId": 2}).status_code == 403


def test_관리자는_다른_팀을_보기만_한다(db, admin):
    _other_project(db)
    s = admin.post("/api/auth/view-team", json={"teamId": 2}).json()
    assert s["viewTeamName"] == "다른 팀" and s["canEdit"] is False
    assert [p["id"] for p in admin.get("/api/projects").json()] == ["o1"]
    assert admin.patch("/api/projects/o1/stage", json={"stage": 2}).status_code == 403
    # 다른 팀을 보는 중에도 계정 관리는 할 수 있습니다
    assert admin.get("/api/admin/overview").status_code == 200

    s = admin.post("/api/auth/view-team", json={"teamId": None}).json()
    assert s["viewTeamName"] == "우리 팀" and s["canEdit"] is True
    assert admin.patch("/api/projects/t1/stage", json={"stage": 2}).status_code == 200


# ------------------------------------------------------------------ 관리자 화면
def test_팀을_만들고_이름을_바꾸고_지운다(db, admin):
    o = admin.post("/api/admin/teams", json={"name": " 간호  혁신팀 "}).json()
    t = next(x for x in o["teams"] if x["name"] == "간호 혁신팀")
    assert admin.post("/api/admin/teams", json={"name": "간호 혁신팀"}).status_code == 400
    assert admin.put(f"/api/admin/teams/{t['id']}", json={"name": "간호혁신팀"}).status_code == 200
    assert admin.delete(f"/api/admin/teams/{t['id']}").status_code == 200
    # 사람이나 사업이 남은 팀은 지우지 못합니다
    assert admin.delete("/api/admin/teams/1").status_code == 400
    assert admin.delete("/api/admin/teams/2").status_code == 400


def test_계정을_만들고_옮기고_지운다(db, admin):
    assert admin.post("/api/admin/users", json={
        "username": "A B", "name": "x", "role": "member", "teamId": 1}).status_code == 400
    assert admin.post("/api/admin/users", json={
        "username": "lead", "name": "x", "role": "member", "teamId": 1}).status_code == 400
    assert admin.post("/api/admin/users", json={
        "username": "kim.sy", "name": "김", "role": "boss", "teamId": 1}).status_code == 400
    r = admin.post("/api/admin/users", json={
        "username": "Kim.SY", "name": "김", "role": "member", "teamId": 1})
    assert r.status_code == 201
    u = next(x for x in r.json()["users"] if x["username"] == "kim.sy")
    assert u["state"] == "temp" and u["teamName"] == "우리 팀"

    r = admin.put(f"/api/admin/users/{u['id']}", json={
        "name": "김서연", "role": "manager", "teamId": 2, "active": True})
    moved = next(x for x in r.json()["users"] if x["id"] == u["id"])
    assert (moved["name"], moved["role"], moved["teamName"]) == ("김서연", "manager", "다른 팀")
    assert admin.delete(f"/api/admin/users/{u['id']}").status_code == 200


def test_관리자가_한_명도_안_남게_할_수는_없다(db, admin):
    me = db.query(User).filter(User.username == "admin").one().id
    assert admin.delete(f"/api/admin/users/{me}").status_code == 400
    assert admin.put(f"/api/admin/users/{me}", json={
        "name": "관리자", "role": "member", "teamId": 1, "active": True}).status_code == 400
    assert admin.put(f"/api/admin/users/{me}", json={
        "name": "관리자", "role": "admin", "teamId": 1, "active": False}).status_code == 400


# ------------------------------------------------------------------ 고객 지원
def test_공지와_릴리즈_노트는_관리자만_올리고_모두가_본다(db, admin, member, other):
    post = {"kind": "notice", "title": "점검 안내", "body": "금요일 18시", "pinned": True}
    assert member.post("/api/support/posts", json=post).status_code == 403
    assert other.post("/api/support/posts", json=post).status_code == 403
    made = admin.post("/api/support/posts", json=post)
    assert made.status_code == 201
    admin.post("/api/support/posts", json={
        "kind": "release", "title": "0.8.0", "body": "계정이 생겼습니다", "version": "0.8.0"})

    for c in (member, other):
        assert [p["title"] for p in c.get("/api/support/posts?kind=notice").json()] == ["점검 안내"]
        assert c.get("/api/support/posts?kind=release").json()[0]["version"] == "0.8.0"
    pid = made.json()["id"]
    assert member.delete(f"/api/support/posts/{pid}").status_code == 403
    assert admin.put(f"/api/support/posts/{pid}", json={**post, "title": "점검 안내(수정)"}).status_code == 200
    assert admin.delete(f"/api/support/posts/{pid}").status_code == 204


def test_요청은_팀원도_올리고_관리자가_답한다(db, admin, member, other):
    # 보기 전용인 팀원도 요청은 올릴 수 있어야 합니다
    r = member.post("/api/support/tickets", json={"kind": "bug", "title": "저장이 안 됨", "body": "보고 입력에서"})
    assert r.status_code == 201
    tid = r.json()["id"]
    assert r.json()["team"] == "우리 팀" and r.json()["canChange"] is True
    # 개선 요청은 더 받지 않습니다 (버그만)
    assert member.post("/api/support/tickets",
                       json={"kind": "idea", "title": "색 바꿔 주세요", "body": "파랑으로"}).status_code == 400

    # 올린 사람은 자기 것만, 관리자는 전부 봅니다
    assert other.get("/api/support/tickets").json() == []
    assert other.delete(f"/api/support/tickets/{tid}").status_code == 404
    assert [t["id"] for t in admin.get("/api/support/tickets").json()] == [tid]
    assert admin.get("/api/support/summary").json() == {"openTickets": 1}
    assert member.get("/api/support/summary").json() == {"openTickets": 0}

    assert member.post(f"/api/support/tickets/{tid}/answer",
                       json={"answer": "x", "status": "done"}).status_code == 403
    assert admin.post(f"/api/support/tickets/{tid}/answer",
                      json={"answer": "", "status": "done"}).status_code == 400
    a = admin.post(f"/api/support/tickets/{tid}/answer",
                   json={"answer": "다음 배포에서 고칩니다", "status": "doing"}).json()
    assert a["status"] == "doing" and a["answeredBy"] == "관리자"

    mine = member.get("/api/support/tickets").json()[0]
    assert mine["answer"] == "다음 배포에서 고칩니다" and mine["canChange"] is False
    # 답이 달린 뒤에는 올린 사람이 고치거나 지우지 못합니다
    assert member.put(f"/api/support/tickets/{tid}",
                      json={"kind": "bug", "title": "y", "body": "z"}).status_code == 400
    assert member.delete(f"/api/support/tickets/{tid}").status_code == 400
    assert admin.get("/api/support/summary").json() == {"openTickets": 1}
    admin.post(f"/api/support/tickets/{tid}/answer", json={"answer": "고쳤습니다", "status": "done"})
    assert admin.get("/api/support/summary").json() == {"openTickets": 0}
