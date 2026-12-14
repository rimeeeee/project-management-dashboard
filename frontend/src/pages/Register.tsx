/* 신규 사업 등록 · 사업 정보 수정 — 프로토타입 initRegForm() / editProject() /
   submitRegister() 를 옮겼습니다.

   확인 순서와 문구는 프로토타입 그대로입니다(사업명 → 기간 → 총사업비 →
   비목 → 추진과제 → 성과지표). 서버에서도 같은 순서로 다시 확인합니다.

   금액은 총 사업비도 비목 배정액도 모두 원 단위로 받습니다. */
import { useEffect, useState } from "react";
import { fmtMoney } from "../lib/format";
import { api } from "../lib/api";
import type { ProjectDetail } from "../lib/types";

const CYCLE_HELP: Record<string, string> = {
  "주간": "월요일~일요일 단위로 회차를 계산합니다.",
  "격주": "사업 시작일부터 2주 단위로 회차를 계산합니다.",
  "월간": "매월 1일~말일 단위로 회차를 계산합니다.",
};

// 새 사업을 만들 때 기본으로 채워지는 세목 — 등록 화면에서 바꿀 수 있습니다
const DEFAULT_CATEGORIES = ["인건비", "연구활동비", "장비·재료비", "여비", "회의·행사비", "외주용역비", "기타"];

interface KpiRow { name: string; target: string; unit: string }
/* 세목 한 줄. 편성액은 국고보조금과 자기부담금으로 나뉘어 내려오고,
   세목마다 비율이 달라 세목별로 받습니다. 화면에 보이는 편성액·집행률은
   두 값을 더한 합계 하나만 씁니다.

   계정과목은 사업마다 하나라 여기가 아니라 위쪽에서 한 번만 받습니다.

   basis 는 편성액을 어떻게 냈는지 적어 두는 쪽지입니다. 계산에는 쓰지
   않습니다 — 다음에 금액을 넣을 때 보고 쓰는 것이 목적입니다. */
interface CatRow { name: string; gov: string; own: string; basis: string }

/* 공고에서 [사업 등록] 을 눌렀을 때 미리 채워 넣는 값.
   공고 목록에는 사업 기간·추진과제가 없으므로 채울 수 있는 것만 채웁니다. */
export interface Prefill {
  name: string;
  agency: string;
  budget: string;      // 원, 화면에 보이는 그대로
}

interface Props {
  editing: ProjectDetail | null;     // null 이면 신규 등록
  prefill?: Prefill | null;
  onSaved: (p: ProjectDetail, msg: string, sub: string) => void;
  onDeleted: (name: string) => void;
  onCancel: () => void;
  onModal: (msg: string, sub?: string, onOk?: () => void, danger?: boolean) => void;
}

const onlyDigits = (s: string) => s.replace(/[^\d]/g, "");
const commas = (s: string) => (s === "" ? "" : Number(s).toLocaleString("ko-KR"));

export default function Register({ editing, prefill, onSaved, onDeleted, onCancel, onModal }: Props) {
  const [name, setName] = useState("");
  const [agency, setAgency] = useState("");
  const [folder, setFolder] = useState("");
  /* 계정과목. 사업마다 하나라 여기서 한 번만 받습니다. 이 사업에서 쓴 돈은
     모두 이 과목으로 잡힙니다. */
  const [account, setAccount] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [budget, setBudget] = useState("");
  const [cycle, setCycle] = useState("주간");
  const [kpis, setKpis] = useState<KpiRow[]>([]);
  /* 과제는 이름과 단계를 함께 들고 있습니다. 과제를 새로 더하면 바로 위
     과제와 같은 단계로 시작해서, 단계가 바뀌는 곳만 고르면 됩니다. */
  const [tasks, setTasks] = useState<{ name: string; stage: number }[]>([]);
  const [cats, setCats] = useState<CatRow[]>([]);
  const 세목합계 = cats.reduce((s, c) => {
    const g = Number(onlyDigits(c.gov)) || 0;
    const o = Number(onlyDigits(c.own)) || 0;
    return { gov: s.gov + g, own: s.own + o, total: s.total + g + o };
  }, { gov: 0, own: 0, total: 0 });

  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (editing) {
      setName(editing.name);
      setAgency(editing.agency);
      setFolder(editing.folderUrl);
      setAccount(editing.account);
      setStart(editing.start);
      setEnd(editing.end);
      setBudget(editing.budget ? editing.budget.toLocaleString("ko-KR") : "");
      setCycle(editing.cycle);
      setKpis(editing.kpis.length
        ? editing.kpis.map((k) => ({ name: k.name, target: String(k.target), unit: k.unit }))
        : [{ name: "", target: "", unit: "" }]);
      setTasks(editing.tasks.length
        ? editing.tasks.map((t) => ({ name: t.name, stage: t.stage }))
        : [{ name: "", stage: 1 }]);
      setCats(editing.categories.length
        ? editing.categories.map((c) => ({
            name: c.name,
            gov: c.gov ? commas(String(c.gov)) : "",
            own: c.own ? commas(String(c.own)) : "",
            basis: c.basis,
          }))
        : [{ name: "", gov: "", own: "", basis: "" }]);
    } else {
      // 공고에서 넘어왔으면 옮겨 온 값으로 시작합니다
      setName(prefill?.name ?? "");
      setAgency(prefill?.agency ?? "");
      setBudget(prefill?.budget ?? "");
      setFolder(""); setAccount(""); setStart(""); setEnd("");
      setCycle("주간");
      // 빈 줄을 여러 개 깔아 두면 화면이 어수선해 한 줄씩만 둡니다. [+ 추가]로 늘립니다.
      setKpis([{ name: "", target: "", unit: "" }]);
      setTasks([{ name: "", stage: 1 }]);
      setCats(DEFAULT_CATEGORIES.map((n) => ({ name: n, gov: "", own: "", basis: "" })));
    }
    setErr("");
  }, [editing?.id, editing === null, prefill]);   // eslint-disable-line react-hooks/exhaustive-deps

  /* 입력 내역이 있으면 회차 계산 기준은 바꾸지 못하게 막습니다 (기존 회차가 어긋납니다).
     주간·월간 회차 키는 시작일과 상관없으므로 격주일 때만 시작일도 함께 잠급니다. */
  const locked = !!editing && editing.entries.length > 0;
  const startLocked = locked && editing!.cycle === "격주";

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setErr("");
    const payload = {
      name, agency, folderUrl: folder, account, start, end,
      budget: Number(budget.replace(/,/g, "")) || 0,
      cycle,
      kpis: kpis.map((k) => ({
        name: k.name, target: Number(k.target.replace(/,/g, "")) || 0, unit: k.unit,
      })),
      tasks: tasks.map((t) => ({ name: t.name, stage: t.stage })),
      categories: cats.map((c) => ({
        name: c.name,
        gov: Number(onlyDigits(c.gov)) || 0,
        own: Number(onlyDigits(c.own)) || 0,
        basis: c.basis,
      })),
    };
    try {
      const saved = editing
        ? await api.updateProject(editing.id, payload)
        : await api.createProject(payload);
      onSaved(saved, editing ? "저장되었습니다" : "등록되었습니다", saved.name);
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : "저장하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  function remove() {
    if (!editing) return;
    onModal("이 사업을 삭제할까요?",
      `${editing.name} · 입력 내역 ${editing.entries.length}건이 함께 삭제됩니다.`,
      async () => {
        try {
          await api.deleteProject(editing.id);
          onDeleted(editing.name);
        } catch (ex) {
          setErr(ex instanceof Error ? ex.message : "삭제하지 못했습니다.");
        }
      }, true);
  }

  return (
    <section className="view on">
      <div className="page-title" id="regTitle">{editing ? "사업 정보 수정" : "신규 사업 등록"}</div>

      <form className="reg-wrap" id="regForm" autoComplete="off" onSubmit={submit}>
        <div className="card">
          <h2>1 · 기본 정보</h2>
          <div className="f-grid">
            <div className="f" style={{ gridColumn: "1/-1" }}>
              <label htmlFor="rgName">사업명 *</label>
              <input id="rgName"
                     autoFocus={!!prefill}
                     value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="f" style={{ gridColumn: "1/-1" }}>
              <label htmlFor="rgAgency">발주처</label>
              <input id="rgAgency"
                     value={agency} onChange={(e) => setAgency(e.target.value)} />
            </div>
            <div className="f" style={{ gridColumn: "1/-1" }}>
              <label htmlFor="rgAccount">계정과목</label>
              <input id="rgAccount"
                     value={account} onChange={(e) => setAccount(e.target.value)} />
              <span className="help">
                이 사업에서 쓴 돈은 모두 이 과목으로 잡힙니다. 세목은 아래에서 나눕니다.
              </span>
            </div>
            <div className="f" style={{ gridColumn: "1/-1" }}>
              <label htmlFor="rgFolder">공유폴더 주소</label>
              <input id="rgFolder"
                     value={folder} onChange={(e) => setFolder(e.target.value)} />
              <span className="help">웹 주소나 공유폴더 경로를 넣어 두면 대시보드 아래에서 바로 열 수 있습니다.</span>
            </div>
            <div className="f">
              <label htmlFor="rgStart">사업 시작일 *</label>
              <input id="rgStart" type="date" value={start} disabled={startLocked}
                     onChange={(e) => setStart(e.target.value)} />
              <span className="help" id="startHelp">
                {startLocked ? "입력 내역이 있어 격주 회차 기준일은 변경할 수 없습니다." : ""}
              </span>
            </div>
            <div className="f">
              <label htmlFor="rgEnd">사업 종료일 *</label>
              <input id="rgEnd" type="date" value={end} onChange={(e) => setEnd(e.target.value)} />
            </div>
            <div className="f">
              <label htmlFor="rgBudget">총 사업비 (원) *</label>
              <input id="rgBudget" type="text" inputMode="numeric"
                     value={budget} onChange={(e) => setBudget(e.target.value)} />
            </div>
            <div className="f">
              <label htmlFor="rgCycle">보고 주기</label>
              <select id="rgCycle" value={cycle} disabled={locked}
                      onChange={(e) => setCycle(e.target.value)}>
                <option>주간</option><option>격주</option><option>월간</option>
              </select>
              <span className="help" id="cycleHelp">
                {locked ? "입력 내역이 있어 보고 주기는 변경할 수 없습니다." : CYCLE_HELP[cycle]}
              </span>
            </div>
          </div>
        </div>

        <div className="card">
          <h2>2 · 성과지표 정의</h2>
          {/* 줄마다 '지표명·목표·단위' 를 되풀이해 적지 않고 머리글 한 줄로 둡니다 */}
          <div className="dyn-row cat-head" aria-hidden="true">
            <span>지표명</span><span>목표</span><span>단위</span><span />
          </div>
          <div id="rgKpiRows">
            {kpis.map((k, i) => (
              <div key={i} className="dyn-row">
                <input className="k-nm" value={k.name} aria-label="지표명"
                       onChange={(e) => setKpis(kpis.map((x, j) => j === i ? { ...x, name: e.target.value } : x))} />
                <input inputMode="decimal" className="k-tg" value={k.target} aria-label="목표"
                       onChange={(e) => setKpis(kpis.map((x, j) => j === i ? { ...x, target: e.target.value } : x))} />
                <input className="k-un" value={k.unit} aria-label="단위"
                       onChange={(e) => setKpis(kpis.map((x, j) => j === i ? { ...x, unit: e.target.value } : x))} />
                <button type="button" className="rm" aria-label="지표 삭제"
                        onClick={() => setKpis(kpis.filter((_, j) => j !== i))}>×</button>
              </div>
            ))}
          </div>
          <button type="button" className="btn-add"
                  onClick={() => setKpis([...kpis, { name: "", target: "", unit: "" }])}>+ 지표 추가</button>
          <div className="f" style={{ marginTop: 12 }}>
            <span className="help">실적은 보고마다 발생한 값만 입력하면 자동으로 합산되어 달성률에 반영됩니다.</span>
          </div>
        </div>

        <div className="card">
          <h2>3 · 주요 추진과제</h2>
          <div id="rgTaskRows">
            {tasks.map((t, i) => (
              <div key={i} className="dyn-row task">
                <input className="t-nm" value={t.name} aria-label={`추진과제 ${i + 1}`}
                       onChange={(e) => setTasks(tasks.map((x, j) =>
                         j === i ? { ...x, name: e.target.value } : x))} />
                <button type="button" className="rm" aria-label="과제 삭제"
                        onClick={() => setTasks(tasks.filter((_, j) => j !== i))}>×</button>
              </div>
            ))}
          </div>
          <button type="button" className="btn-add"
                  onClick={() => setTasks([...tasks,
                    { name: "", stage: tasks.length ? tasks[tasks.length - 1].stage : 1 }])}>
            + 추진과제 추가</button>
        </div>

        <div className="card">
          <h2>4 · 예산 세목
            <span className="hint">편성액을 넣으면 세목별 잔액이 표시됩니다</span>
          </h2>
          {/* 계정과목은 사업마다 하나라 위(1 · 기본 정보)에서 한 번만 받습니다.
              세목마다 되풀이해 넣을 까닭이 없습니다. */}
          <div className="dyn-row cat cat-head" aria-hidden="true">
            <span>세목</span>
            <span>국고보조금 (원)</span><span>자기부담금 (원)</span><span />
          </div>
          <div id="rgCatRows">
            {cats.map((c, i) => (
              <div key={i} className="cat-block">
                <div className="dyn-row cat">
                  <input className="c-nm" value={c.name}
                         aria-label="세목명"
                         onChange={(e) => setCats(cats.map((x, j) => j === i ? { ...x, name: e.target.value } : x))} />
                  <input inputMode="numeric" className="c-amt" value={c.gov}
                         aria-label="국고보조금 (원)"
                         onChange={(e) => setCats(cats.map((x, j) =>
                           j === i ? { ...x, gov: commas(onlyDigits(e.target.value)) } : x))} />
                  <input inputMode="numeric" className="c-amt" value={c.own}
                         aria-label="자기부담금 (원)"
                         onChange={(e) => setCats(cats.map((x, j) =>
                           j === i ? { ...x, own: commas(onlyDigits(e.target.value)) } : x))} />
                  <button type="button" className="rm" aria-label="세목 삭제"
                          onClick={() => setCats(cats.filter((_, j) => j !== i))}>×</button>
                </div>
                {/* 산출 근거는 계산에 쓰지 않습니다. 다음에 금액을 넣을 때
                    보고 쓰라고 남기는 쪽지입니다. */}
                <input className="c-basis" value={c.basis}
                       aria-label={`${c.name || "세목"} 산출 근거`}
                       placeholder="산출 근거"
                       onChange={(e) => setCats(cats.map((x, j) => j === i ? { ...x, basis: e.target.value } : x))} />
              </div>
            ))}
          </div>
          <button type="button" className="btn-add"
                  onClick={() => setCats([...cats,
                    { name: "", gov: "", own: "", basis: "" }])}>+ 세목 추가</button>
          <div className="f" style={{ marginTop: 12 }}>
            <span className="help">
              산출 근거는 계산에 쓰지 않는 메모입니다. 예) 단가 2,000,000 × 5명 × 8개월
            </span>
          </div>
          {/* 비목을 채우면서 총액이 맞는지 바로 확인할 수 있게 합계를 보여 줍니다.
              사람이 더하지 않아도 되고, 잘못 넣은 것을 그 자리에서 알아챕니다. */}
          {세목합계.total > 0 && (
            <p className="cat-sum">
              국고 <b>{fmtMoney(세목합계.gov)}</b> · 자부담 <b>{fmtMoney(세목합계.own)}</b>
              {" "}= 편성 합계 <b>{fmtMoney(세목합계.total)}</b>
            </p>
          )}
        </div>

        <div className={"form-err" + (err ? " on" : "")} id="rgErr">{err}</div>

        <div className="reg-actions">
          <button type="submit" className="btn-primary" id="regSubmit" style={{ marginTop: 0 }} disabled={busy}>
            {busy ? "저장 중…" : (editing ? "저장" : "등록")}
          </button>
          <button type="button" className={"btn-danger" + (editing ? " on" : "")} id="regDelete"
                  onClick={remove}>사업 삭제</button>
          <button type="button" className={"btn-ghost" + (editing ? " on" : "")} id="regCancel"
                  onClick={onCancel}>취소</button>
        </div>
      </form>
    </section>
  );
}
