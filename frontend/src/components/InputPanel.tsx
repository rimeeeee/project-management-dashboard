/* 보고 회차 입력 패널 — 프로토타입 renderInputForm() / collectInput() / submitInput() 을 옮겼습니다.

   프로토타입과 달라지는 점은 저장 방식뿐입니다.
   프로토타입은 저장할 때 전체 데이터를 통째로 덮어썼습니다. 여기서는 그 회차
   한 줄만 서버에 보냅니다. 그리고 그 사이 다른 분이 같은 회차를 저장했다면
   조용히 덮어쓰지 않고 누가 언제 저장했는지 알려 준 뒤 물어봅니다.

   진행 단계 · 단계별 내용 · 추진과제 체크는 프로토타입과 같이 [저장]을 누르지
   않아도 바로 반영됩니다. 회차에 딸린 값이 아니라 사업 자체의 값이기 때문입니다.

   그런데 한 패널 안에 '바로 저장되는 칸' 과 '[저장]을 눌러야 남는 칸' 이 섞여
   있으면, 체크만 하고 [저장]을 눌러야 하는지, 보고를 쓰다 닫아도 되는지 헷갈립니다.
   그래서 두 구역으로 나눠 머리말에 저장 방식을 적고, 바로 저장된 것은
   '✓ …' 로 잠깐 보여 줍니다. */
import { useEffect, useMemo, useRef, useState } from "react";
import { api, ConflictError, type SaveEntryBody } from "../lib/api";
import { dots, fmtWon, todayISO } from "../lib/format";
import type { Entry, ProjectDetail } from "../lib/types";

interface SpendRow {
  amt: string;
  cat: string;
  /* 실제 지출일. 월별 합산이 이 날짜로 묶입니다.

     회차 날짜를 쓰지 않는 까닭은, 주간 회차가 달을 걸치면(8/31~9/6)
     9월에 쓴 돈이 8월로 잡히기 때문입니다. 정산에서 묻는 것은 회차가
     아니라 지출일입니다.

     비워 두면 회차 날짜로 갑니다. */
  on: string;
}

interface Props {
  p: ProjectDetail;
  editingKey: string | null;             // 수정 중인 회차 (없으면 신규)
  onEditingKeyChange: (k: string | null) => void;
  onSaved: (p: ProjectDetail, msg: string, sub: string) => void;
  onConflict: (message: string, sub: string, onOverwrite: () => void) => void;
}

const onlyDigits = (s: string) => s.replace(/[^\d]/g, "");
const commas = (s: string) => (s === "" ? "" : Number(s).toLocaleString("ko-KR"));

export default function InputPanel({
  p, editingKey, onEditingKeyChange, onSaved, onConflict,
}: Props) {
  const [reportDate, setReportDate] = useState(todayISO);
  const [spends, setSpends] = useState<SpendRow[]>([{ amt: "", cat: "", on: "" }]);
  const [kpi, setKpi] = useState<Record<string, string>>({});
  const [act, setAct] = useState("");
  const [issue, setIssue] = useState("");
  const [plan, setPlan] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  // 바로 저장된 직후 '사업 진행' 머리말에 잠깐 띄우는 안내
  const [flash, setFlash] = useState("");
  const flashTimer = useRef<number>();
  useEffect(() => () => window.clearTimeout(flashTimer.current), []);

  const editing = editingKey !== null;

  // 사업의 비목 목록. 예전에 입력한 비목이 목록에서 빠졌더라도 값이 바뀌지 않도록 함께 넣습니다.
  const catOptions = useMemo(() => {
    const list = p.categories.map((c) => c.name);
    spends.forEach((s) => { if (s.cat && !list.includes(s.cat)) list.push(s.cat); });
    return list;
  }, [p.categories, spends]);

  // 저장 경로에는 사용자가 달력에서 고른 날짜를 보냅니다.
  const target = reportDate;
  const cur: Entry | undefined = editing
    ? p.entries.find((e) => e.periodKey === editingKey)
    : undefined;

  useEffect(() => {
    if (cur) {
      setReportDate(cur.date);
      setSpends(cur.spends.length
        ? cur.spends.map((s) => ({ amt: commas(String(s.amt)), cat: s.cat, on: s.on }))
        : [{ amt: "", cat: "", on: "" }]);
      setKpi(Object.fromEntries(p.kpis.map((k) => [k.name, String(cur.kpi[k.name] ?? "")])));
      setAct(cur.act); setIssue(cur.issue); setPlan(cur.plan);
    } else {
      setReportDate(todayISO());
      setSpends([{ amt: "", cat: "", on: "" }]);
      setKpi({}); setAct(""); setIssue(""); setPlan("");
    }
    setErr("");
  }, [p.id, editingKey, cur?.version]);   // eslint-disable-line react-hooks/exhaustive-deps

  const sum = useMemo(() => {
    let total = 0, bad = false;
    spends.forEach((r) => {
      if (r.amt === "") return;
      const v = Number(r.amt.replace(/,/g, ""));
      if (Number.isNaN(v) || v < 0) bad = true; else total += v;
    });
    return { total, bad };
  }, [spends]);

  // ----- 즉시 저장되는 것들 -----
  async function immediate(run: () => Promise<ProjectDetail>, what: string) {
    try {
      const next = await run();
      onSaved(next, "", what);
      setFlash(what);
      window.clearTimeout(flashTimer.current);
      flashTimer.current = window.setTimeout(() => setFlash(""), 2500);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "저장하지 못했습니다.");
    }
  }

  // ----- 저장 -----
  function collect(): SaveEntryBody | null {
    const rows: { cat: string; amt: number; on: string }[] = [];
    for (const r of spends) {
      if (r.amt === "") continue;
      const v = Number(r.amt.replace(/,/g, ""));
      if (Number.isNaN(v) || v < 0) {
        setErr("집행액은 0 이상의 숫자로 입력하세요."); return null;
      }
      if (v > 0) rows.push({ cat: r.cat || catOptions[0] || "", amt: v, on: r.on });
    }

    const kpiVals: Record<string, number> = {};
    for (const k of p.kpis) {
      const t = (kpi[k.name] ?? "").trim();
      const v = t === "" ? 0 : Number(t.replace(/,/g, ""));
      if (Number.isNaN(v) || v < 0) {
        setErr(`성과지표 '${k.name}' 값을 숫자로 입력하세요.`); return null;
      }
      kpiVals[k.name] = v;
    }
    setErr("");

    return {
      spends: rows, kpi: kpiVals,
      act: act.trim(), issue: issue.trim(), plan: plan.trim(),
      // 수정 중이면 지금 보고 있는 입력의 번호, 신규면 0
      baseVersion: editing ? (cur?.version ?? 0) : 0,
      originalPeriodKey: editing ? editingKey! : undefined,
    };
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!reportDate) {
      setErr("보고 날짜를 선택하세요.");
      return;
    }
    const payload = collect();
    if (!payload) return;

    const send = async (base: number) => {
      setBusy(true);
      try {
        const r = await api.saveEntry(p.id, target, { ...payload, baseVersion: base });
        const b = r.project;
        onSaved(b, "저장되었습니다",
          b.rate > 100 ? "집행 누계가 총 사업비를 초과했습니다."
                       : dots(reportDate));
        onEditingKeyChange(null);
      } catch (ex) {
        if (ex instanceof ConflictError) {
          const info = ex.info;
          onConflict(
            info.message,
            info.kind === "exists"
              ? "기존 내용을 이번 입력으로 바꿉니다. 집행액은 더해지지 않고 교체됩니다."
              : "다른 분이 저장한 내용을 이번 입력으로 바꿉니다.",
            () => void send(info.current.version)
          );
        } else {
          setErr(ex instanceof Error ? ex.message : "저장하지 못했습니다.");
        }
      } finally {
        setBusy(false);
      }
    };
    await send(payload.baseVersion);
  }

  return (
    <form className="panel" id="weeklyForm" autoComplete="off" onSubmit={submit}>
      <h2>
        <span id="panelTitle">보고 입력</span>{" "}
        <span className={"badge" + (editing ? " edit" : "")} id="wkModeBadge">
          {editing ? "수정" : "신규"}
        </span>
      </h2>

      <div className="grp live">
        <div className="grp-h">
          <b>사업 진행</b><span>바꾸면 바로 저장됩니다</span>
          {flash && <span className="saved" role="status">✓ {flash}</span>}
        </div>

      <div className="sec">
        <div className="cap">진행 단계</div>
        <select id="wkStage" aria-label="현재 진행 단계 선택" value={p.stage}
                onChange={(e) => immediate(
                  () => api.setStage(p.id, Number(e.target.value)), "진행 단계를 바꿨습니다")}>
          {p.stages.map((nm, i) => <option key={nm} value={i}>{nm}</option>)}
        </select>
        <div id="wkStageNotes" style={{ marginTop: 10 }}>
          {p.stages.map((nm, i) => (
            <div key={nm} className={"stage-in " + (i === p.stage ? "now" : "")}>
              <span className="nm">{nm}</span>
              {/* 입력 중 화면이 다시 그려지지 않도록 포커스가 빠질 때 저장합니다 */}
              <input type="text" defaultValue={p.stageNotes[i] || ""} aria-label={`${nm} 진행 내용`}
                     key={`${i}-${p.stageNotes[i]}`}
                     onBlur={(e) => {
                       const v = e.target.value.trim();
                       if (v !== (p.stageNotes[i] || "")) {
                         void immediate(() => api.setStageNote(p.id, i, v), "단계 내용을 저장했습니다");
                       }
                     }} />
            </div>
          ))}
        </div>
      </div>

      <div className="sec">
        <div className="cap">주요 추진과제 체크</div>
        <div id="wkTasks">
          {p.tasks.map((t, i) => (
            <label key={i} className={"chk " + (t.done ? "done" : "")}>
              <input type="checkbox" checked={t.done}
                     onChange={(e) => immediate(
                       () => api.setTask(p.id, i, e.target.checked), "추진과제를 저장했습니다")} />
              <span>{t.name}</span>
            </label>
          ))}
        </div>
      </div>
      </div>

      <div className="grp report">
        <div className="grp-h"><b>이번 보고</b><span>[저장]을 눌러야 남습니다</span></div>

      <div className="sec">
        <div className="cap">보고 날짜</div>
        <input id="wkPeriod" type="date" aria-label="보고 날짜 선택"
               value={reportDate}
               onChange={(e) => setReportDate(e.target.value)} />
      </div>

      <div className="sec">
        <div className="cap">1 · 집행액</div>
        <div id="wkSpends">
          {spends.map((r, i) => (
            <div key={i} className="spend-row">
              <input type="text" inputMode="numeric" className="sp-amt" placeholder="원" value={r.amt}
                     onChange={(e) => setSpends(spends.map((x, j) =>
                       j === i ? { ...x, amt: commas(onlyDigits(e.target.value)) } : x))} />
              <select className="sp-cat" value={r.cat || catOptions[0] || ""}
                      onChange={(e) => setSpends(spends.map((x, j) =>
                        j === i ? { ...x, cat: e.target.value } : x))}>
                {catOptions.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
              {/* 안 적으면 보고 날짜로 갑니다. */}
              <input type="date" className="sp-on" value={r.on} aria-label="지출일"
                     title="지출일 — 비우면 보고 날짜로 잡힙니다"
                     onChange={(e) => setSpends(spends.map((x, j) =>
                       j === i ? { ...x, on: e.target.value } : x))} />
              <button type="button" className="rm" aria-label="집행 항목 삭제"
                      onClick={() => {
                        const next = spends.filter((_, j) => j !== i);
                        setSpends(next.length ? next : [{ amt: "", cat: "", on: "" }]);  // 최소 한 줄은 남깁니다
                      }}>×</button>
              {(() => {
                const 선택세목 = r.cat || catOptions[0] || "";
                const 산출근거 = p.categories.find((c) => c.name === 선택세목)?.basis?.trim();
                return 산출근거 ? (
                  <div className="sp-basis" title={산출근거}>
                    <span>산출 근거</span>{산출근거}
                  </div>
                ) : null;
              })()}
            </div>
          ))}
        </div>
        <button type="button" className="btn-add"
                onClick={() => setSpends([...spends, { amt: "", cat: "", on: "" }])}>+ 집행 항목 추가</button>
        <div className="spend-sum" id="wkSpendSum">
          {sum.bad ? <>입력 합계 <b>—</b></>
                   : <>입력 합계 <b>{fmtWon(sum.total)}</b> 원</>}
        </div>
      </div>

      <div className="sec">
        <div className="cap">2 · 활동 요약</div>
        <input type="text" id="wkAct" aria-label="활동 요약"
               value={act} onChange={(e) => setAct(e.target.value)} />
      </div>

      <div className="sec">
        <div className="cap">3 · 성과지표 실적</div>
        <div id="wkKpis">
          {p.kpis.map((k) => (
            <div key={k.name} className="kpi-in">
              <span className="nm" title={k.name}>
                {k.name}{" "}
                <small style={{ color: "var(--muted)" }}>(누계 {k.value.toLocaleString()}{k.unit})</small>
              </span>
              <input type="text" inputMode="decimal" aria-label={`${k.name} 이번 실적`}
                     value={kpi[k.name] ?? ""}
                     onChange={(e) => setKpi({ ...kpi, [k.name]: e.target.value })} />
            </div>
          ))}
        </div>
      </div>

      <div className="sec">
        <div className="cap">4 · 확인사항</div>
        <input type="text" id="wkIssue" placeholder="내용"
               value={issue} onChange={(e) => setIssue(e.target.value)} />
        <input type="text" id="wkActionPlan" placeholder="조치 계획" style={{ marginTop: 8 }}
               value={plan} onChange={(e) => setPlan(e.target.value)} />
      </div>

      <div className={"form-err" + (err ? " on" : "")} id="wkErr">{err}</div>
      <button type="submit" className="btn-primary" disabled={busy}>{busy ? "저장 중…" : "저장"}</button>
      <button type="button" className={"btn-cancel" + (editing ? " on" : "")} id="wkCancel"
              onClick={() => onEditingKeyChange(null)}>수정 취소</button>
      </div>
    </form>
  );
}
