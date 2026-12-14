"""
사업 등록 · 수정 · 삭제.

확인 순서와 문구는 프로토타입 submitRegister() 를 그대로 옮긴 것입니다.
실무에서 익숙해진 순서라 바꾸지 않습니다.
"""
from __future__ import annotations

P = "/api/projects"


def payload(**kw):
    base = {
        "name": "새 사업", "agency": "보건복지부", "folderUrl": "",
        "start": "2026-06-01", "end": "2027-05-31", "budget": 950_000_000, "cycle": "주간",
        "kpis": [{"name": "논문", "target": 3, "unit": "건"}],
        "tasks": [{"name": "착수보고"}],
        "categories": [{"name": "인건비", "gov": 340_000_000, "own": 60_000_000}],
    }
    base.update(kw)
    return base


# ---------------------------------------------------------------- 등록
def test_사업을_등록한다(client):
    r = client.post(P, json=payload())
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["name"] == "새 사업"
    assert d["budget"] == 950_000_000          # 9.5억 → 원
    assert d["cycle"] == "주간"
    assert d["entries"] == []
    # 등록 화면에서 받지 않는 값이 채워져야 화면이 그려집니다
    assert d["stage"] == 0
    assert len(d["stageNotes"]) == 5


def test_과제의_단계를_저장하고_단계별로_집계한다(client):
    """
    단계는 '어느 구간에서 막혔는지' 를 보려는 것입니다.
    전체 진행률(완료 과제 ÷ 전체 과제)은 이것과 상관없이 그대로입니다.
    """
    pid = client.post(P, json=payload(tasks=[
        {"name": "착수보고", "stage": 1},
        {"name": "요구사항 정의", "stage": 1},
        {"name": "구축", "stage": 2},
        {"name": "결과보고", "stage": 4},
    ])).json()["id"]

    d = client.get(f"{P}/{pid}").json()
    assert [t["stage"] for t in d["tasks"]] == [1, 1, 2, 4]

    행 = {r["name"]: r for r in d["stageRows"]}
    assert (행["착수"]["done"], 행["착수"]["total"]) == (0, 2)
    assert (행["진행"]["done"], 행["진행"]["total"]) == (0, 1)
    assert 행["기획"]["total"] == 0          # 과제 없는 단계도 자리는 있습니다


def test_지금_단계는_끝나지_않은_과제가_처음_나오는_단계다(client):
    """사람이 골라 두면 바꾸는 것을 잊어 어긋나므로 계산해서 씁니다."""
    pid = client.post(P, json=payload(tasks=[
        {"name": "A", "stage": 1},
        {"name": "B", "stage": 2},
    ])).json()["id"]

    현재 = [r["name"] for r in client.get(f"{P}/{pid}").json()["stageRows"] if r["current"]]
    assert 현재 == ["착수"]        # 아무것도 완료하지 않았으므로 첫 단계


def test_세목_편성액을_국고와_자부담으로_나눠_받고_합계를_낸다(client):
    """
    사업비는 세목마다 국고보조금과 자기부담금 비율이 다릅니다. 그래서 세목별로
    나눠 받습니다. 다만 화면에 보이는 배정액·집행률·잔액은 합계 하나만 씁니다.
    """
    d = client.post(P, json=payload(categories=[
        {"name": "인건비", "gov": 340_000_000, "own": 60_000_000},
        {"name": "여비", "gov": 30_000_000, "own": 0},
    ])).json()

    세목 = {c["name"]: c for c in d["categories"]}
    assert 세목["인건비"]["allocated"] == 400_000_000      # 340 + 60
    assert (세목["인건비"]["gov"], 세목["인건비"]["own"]) == (340_000_000, 60_000_000)
    assert 세목["여비"]["allocated"] == 30_000_000


def test_총사업비를_원_단위로_저장한다(client):
    assert client.post(P, json=payload(budget=75_000_000)).json()["budget"] == 75_000_000
    assert client.post(P, json=payload(budget=1_200_000_000)).json()["budget"] == 1_200_000_000


# ---------------------------------------------------------------- 확인 규칙
def test_사업명이_없으면_막는다(client):
    r = client.post(P, json=payload(name="  "))
    assert r.status_code == 400
    assert r.json()["detail"] == "사업명을 입력하세요."


def test_종료일이_시작일보다_빠르면_막는다(client):
    r = client.post(P, json=payload(start="2027-01-01", end="2026-01-01"))
    assert r.status_code == 400
    assert "사업 기간을 확인하세요" in r.json()["detail"]


def test_총사업비가_0이면_막는다(client):
    r = client.post(P, json=payload(budget=0))
    assert r.status_code == 400
    assert "총 사업비는 0보다 큰" in r.json()["detail"]


def test_세목_추진과제_성과지표는_각각_하나_이상(client):
    assert client.post(P, json=payload(categories=[])).json()["detail"] == "예산 세목을 1개 이상 입력하세요."
    assert client.post(P, json=payload(tasks=[])).json()["detail"] == "추진과제를 1개 이상 입력하세요."
    assert client.post(P, json=payload(kpis=[])).json()["detail"] == "성과지표를 1개 이상 입력하세요."


def test_목표가_0인_지표는_버린다(client):
    r = client.post(P, json=payload(kpis=[{"name": "빈 지표", "target": 0}, {"name": "논문", "target": 2}]))
    assert [k["name"] for k in r.json()["kpis"]] == ["논문"]


def test_같은_이름의_세목은_한_번만_넣는다(client):
    r = client.post(P, json=payload(categories=[
        {"name": "인건비", "gov": 100}, {"name": "인건비", "gov": 200}]))
    assert [c["name"] for c in r.json()["categories"]] == ["인건비"]


def test_배정액을_비우면_0으로_둔다(client):
    """임의로 나눠 채우지 않습니다 — 실제와 다른 잔액이 보이기 때문입니다."""
    r = client.post(P, json=payload(categories=[{"name": "인건비", "gov": 0, "own": 0}]))
    assert r.json()["categories"][0]["allocated"] == 0


# ---------------------------------------------------------------- 수정
def test_사업을_수정한다(client):
    pid = client.post(P, json=payload()).json()["id"]
    r = client.put(f"{P}/{pid}", json=payload(name="이름 바꾼 사업", budget=2_000_000_000))
    assert r.status_code == 200
    assert r.json()["name"] == "이름 바꾼 사업"
    assert r.json()["budget"] == 2_000_000_000


def test_같은_이름의_과제는_완료_체크를_유지한다(client):
    pid = client.post(P, json=payload(tasks=[{"name": "과제 A"}, {"name": "과제 B"}])).json()["id"]
    client.patch(f"{P}/{pid}/task", json={"index": 0, "done": True})

    # 과제 목록을 고쳐도 '과제 A' 의 완료 표시는 남아야 합니다
    r = client.put(f"{P}/{pid}", json=payload(
        tasks=[{"name": "과제 A"}, {"name": "과제 B"}, {"name": "과제 C"}]))
    tasks = {t["name"]: t["done"] for t in r.json()["tasks"]}
    assert tasks == {"과제 A": True, "과제 B": False, "과제 C": False}


def test_입력_내역이_있으면_보고_주기를_바꿀_수_없다(client):
    """
    회차 키(W…/B…/M…)가 이미 저장되어 있어서, 주기가 바뀌면 기존 회차가
    다른 기간을 가리키게 됩니다. 화면에서도 막지만 서버에서 다시 확인합니다.
    """
    pid = client.post(P, json=payload()).json()["id"]
    client.put(f"{P}/{pid}/entries/W2026-08-24", json={"act": "1회차", "baseVersion": 0})

    r = client.put(f"{P}/{pid}", json=payload(cycle="월간"))
    assert r.status_code == 400
    assert "보고 주기는 변경할 수 없습니다" in r.json()["detail"]


def test_격주_사업은_입력_내역이_있으면_시작일을_바꿀_수_없다(client):
    pid = client.post(P, json=payload(cycle="격주")).json()["id"]
    client.put(f"{P}/{pid}/entries/B0", json={"act": "1회차", "baseVersion": 0})

    r = client.put(f"{P}/{pid}", json=payload(cycle="격주", start="2026-05-15"))
    assert r.status_code == 400
    assert "격주 회차 기준일" in r.json()["detail"]


def test_주간_사업은_입력_내역이_있어도_시작일을_바꿀_수_있다(client):
    """주간·월간 회차 키는 시작일과 상관없으므로 막을 이유가 없습니다."""
    pid = client.post(P, json=payload()).json()["id"]
    client.put(f"{P}/{pid}/entries/W2026-08-24", json={"act": "1회차", "baseVersion": 0})

    r = client.put(f"{P}/{pid}", json=payload(start="2026-05-01"))
    assert r.status_code == 200
    assert r.json()["start"] == "2026-05-01"
    assert len(r.json()["entries"]) == 1        # 회차가 그대로 남아야 합니다


# ---------------------------------------------------------------- 삭제
def test_사업을_지우면_입력_내역도_함께_지워진다(client):
    pid = client.post(P, json=payload()).json()["id"]
    client.put(f"{P}/{pid}/entries/W2026-08-24", json={"act": "1회차", "baseVersion": 0})

    r = client.request("DELETE", f"{P}/{pid}")
    assert r.status_code == 200
    assert client.get(f"{P}/{pid}").status_code == 404
    assert all(x["id"] != pid for x in client.get(P).json())


def test_다른_사업은_지워지지_않는다(client):
    a = client.post(P, json=payload(name="A")).json()["id"]
    b = client.post(P, json=payload(name="B")).json()["id"]
    client.request("DELETE", f"{P}/{a}")
    assert client.get(f"{P}/{b}").status_code == 200


# ---------------------------------------------------------------- 매뉴얼 주소
def test_매뉴얼_주소를_저장한다(client):
    r = client.patch("/api/settings/manual-url", json={"url": "www.notion.so/abc"})
    assert r.json()["url"] == "https://www.notion.so/abc"      # http 가 없으면 붙여 줍니다
    assert client.get("/api/settings").json()["manual_url"]["url"] == "https://www.notion.so/abc"


def test_매뉴얼_주소가_비어_있으면_노션_기본_주소를_준다(client):
    from app.api.settings import MANUAL_URL_DEFAULT

    assert client.get("/api/settings").json()["manual_url"]["url"] == MANUAL_URL_DEFAULT
    client.patch("/api/settings/manual-url", json={"url": ""})
    assert client.get("/api/settings").json()["manual_url"]["url"] == MANUAL_URL_DEFAULT


def test_성과지표_목표는_소수점을_허용한다(client):
    """'만족도 4.5점' 같은 목표가 실제로 있습니다. 프로토타입도 허용했습니다."""
    r = client.post(P, json=payload(kpis=[{"name": "환자 만족도", "target": 4.5, "unit": "점"}]))
    assert r.status_code == 200, r.text
    assert r.json()["kpis"][0]["target"] == 4.5
