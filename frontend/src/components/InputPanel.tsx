/* 보고 입력 — 프로토타입 renderInputForm() / collectInput() / submitInput() 을 옮겼습니다.

   1.0.0 부터 화면 오른쪽 좁은 칸(약 350px)이 아니라, 뒤를 어둡게 깔고 가운데에
   큰 창으로 띄웁니다(개편 시안 ⑤). 좁은 칸에서는 단계 내용이 잘리고 대시보드도
   그만큼 눌렸습니다. 왼쪽에 '사업 진행', 오른쪽에 '이번 보고' 를 나란히 둡니다.
   창이 대시보드를 가리므로, 세목을 고르면 그 세목의 남은 금액을 줄 아래에 보여 줍니다.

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
import ReportDialog from "./ReportDialog";
import { api, ConflictError, type SaveEntryBody } from "../lib/api";
import { dots, fmtMoney, fmtWon, todayISO } from "../lib/format";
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
  /* 창을 닫습니다. 이번 보고에 적은 것이 있으면 먼저 onConfirm 으로 묻습니다. */
  onClose: () => void;
  onConfirm: (message: string, sub: string, onOk: () => void) => void;
}

const onlyDigits = (s: string) => s.replace(/[^\d]/g, "");
const commas = (s: string) => (s === "" ? "" : Number(s).toLocaleString("ko-KR"));

export default function InputPanel({
  p, editingKey, onEditingKeyChange, onSaved, onConflict, onClose, onConfirm,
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

  /* 닫을 때 '적다 만 것' 이 있는지 보려고, 창을 열었을(또는 회차를 불러온) 때의
     값을 문자열로 남겨 둡니다. 비어 있는 성과지표 칸은 없는 것과 같이 칩니다. */
  const snapshot = (d: string, sp: SpendRow[], k: Record<string, string>, a: string, i: string, pl: string) =>
    JSON.stringify({
      d, sp: sp.filter((r) => r.amt !== "" || r.on !== "").map((r) => [r.amt, r.cat, r.on]),
      k: Object.entries(k).filter(([, v]) => v.trim() !== "").sort(),
      a: a.trim(), i: i.trim(), pl: pl.trim(),
    });
  const baseline = useRef("");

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
      baseline.current = snapshot(cur.date,
        cur.spends.length ? cur.spends.map((s) => ({ amt: commas(String(s.amt)), cat: s.cat, on: s.on }))
                          : [{ amt: "", cat: "", on: "" }],
        Object.fromEntries(p.kpis.map((k) => [k.name, String(cur.kpi[k.name] ?? "")])),
        cur.act, cur.issue, cur.plan);
    } else {
      setReportDate(todayISO());
      setSpends([{ amt: "", cat: "", on: "" }]);
      setKpi({}); setAct(""); setIssue(""); setPlan("");
      baseline.current = snapshot(todayISO(), [{ amt: "", cat: "", on: "" }], {}, "", "", "");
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

  /* 닫을 때 — 이번 보고에 적은 것이 있으면 먼저 묻습니다.
     '사업 진행' 은 바꿀 때마다 저장되므로 묻는 대상이 아닙니다. */
  const dirty = snapshot(reportDate, spends, kpi, act, issue, plan) !== baseline.current;
  function requestClose() {
    if (busy) return;
    const done = () => { onEditingKeyChange(null); onClose(); };
    if (!dirty) { done(); return; }
    onConfirm(
      editing ? "고친 내용을 저장하지 않고 닫을까요?" : "적던 보고를 저장하지 않고 닫을까요?",
      "'이번 보고'에 적은 내용이 사라집니다.",
      done,
    );
  }

  // 세목의 남은 금액. 편성액을 넣지 않은 세목은 알 수 없으므로 null 입니다.
  function 남은금액(name: string): number | null {
    const c = p.catRows.find((x) => x.name === name);
    return c && c.allocated > 0 ? c.allocated - c.used : null;
  }

  const 완료과제 = p.tasks.filter((t) => t.done).length;
  const 저장글자 = editing ? "수정 저장" : "보고 저장";

  return (
    <ReportDialog labelledBy="rpTitle" onRequestClose={requestClose}>
      <form className="rp-form" id="weeklyForm" autoComplete="off" onSubmit={submit}>
        <header className="rp-head">
          <div className="rp-titles">
            <h2 id="rpTitle">
              보고 입력{" "}
              <span className={"rp-badge" + (editing ? " edit" : "")} id="wkModeBadge">
                {editing ? "수정" : "신규"}
              </span>
            </h2>
            <div className="rp-sub">
              {p.name} · {p.cycle} 보고
              {editing && cur ? ` · ${dots(cur.date)} 보고를 고치는 중` : ""}
            </div>
          </div>
          <label className="rp-date">
            <span>보고 날짜</span>
            <input id="wkPeriod" type="date" value={reportDate}
                   onChange={(e) => setReportDate(e.target.value)} />
          </label>
        </header>

        <div className="rp-body">
          <section className="rp-live" aria-labelledby="rpLiveTitle">
            <div className="rp-sec-head">
              <h3 id="rpLiveTitle">사업 진행</h3>
              <span className="rp-chip">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                     strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M5 12l5 5 9-10" />
                </svg>
                바꾸면 바로 저장
              </span>
              {flash && <span className="rp-flash" role="status">✓ {flash}</span>}
            </div>

            <div className="rp-field">
              <label htmlFor="wkStage">진행 단계</label>
              <select id="wkStage" value={p.stage}
                      onChange={(e) => immediate(
                        () => api.setStage(p.id, Number(e.target.value)), "진행 단계를 바꿨습니다")}>
                {p.stages.map((nm, i) => <option key={nm} value={i}>{nm}</option>)}
              </select>
            </div>

            <div className="rp-field">
              <div className="rp-label">단계별 내용</div>
              <div className="rp-pairs" id="wkStageNotes">
                {p.stages.map((nm, i) => (
                  <div key={nm} className="rp-pair">
                    <label htmlFor={`wkStageNote${i}`} className={i === p.stage ? "now" : ""}>{nm}</label>
                    {/* 입력 중 화면이 다시 그려지지 않도록 포커스가 빠질 때 저장합니다.
                        글이 길면 칸이 늘어납니다. 줄바꿈 대신 Enter 로 저장합니다. */}
                    <textarea id={`wkStageNote${i}`} rows={1}
                              className={i === p.stage ? "now" : ""}
                              defaultValue={p.stageNotes[i] || ""}
                              key={`${i}-${p.stageNotes[i]}`}
                              onKeyDown={(e) => {
                                if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                                  e.preventDefault();
                                  e.currentTarget.blur();
                                }
                              }}
                              onBlur={(e) => {
                                const v = e.target.value.replace(/\s*\n\s*/g, " ").trim();
                                if (v !== (p.stageNotes[i] || "")) {
                                  void immediate(() => api.setStageNote(p.id, i, v), "단계 내용을 저장했습니다");
                                }
                              }} />
                  </div>
                ))}
              </div>
            </div>

            <fieldset className="rp-tasks" id="wkTasks">
              <legend>주요 추진과제 <span>{완료과제} / {p.tasks.length} 완료</span></legend>
              {p.tasks.map((t, i) => (
                <label key={i} className={"rp-chk" + (t.done ? " done" : "")}>
                  <input type="checkbox" checked={t.done}
                         onChange={(e) => immediate(
                           () => api.setTask(p.id, i, e.target.checked), "추진과제를 저장했습니다")} />
                  <span>{t.name}</span>
                </label>
              ))}
              {!p.tasks.length && <div className="empty">사업 정보 수정에서 추진과제를 넣을 수 있습니다.</div>}
            </fieldset>
          </section>

          <section className="rp-report" aria-labelledby="rpReportTitle">
            <div className="rp-sec-head">
              <h3 id="rpReportTitle">이번 보고</h3>
              <span className="rp-hint">아래 [{저장글자}]을 눌러야 남습니다</span>
            </div>

            <div className="rp-field">
              <div className="rp-label">1 · 집행액</div>
              <div className="rp-spend-h" aria-hidden="true">
                <span>금액 (원)</span><span>세목</span><span>지출일</span><span />
              </div>
              <div id="wkSpends">
                {spends.map((r, i) => {
                  const 세목 = r.cat || catOptions[0] || "";
                  const 산출근거 = p.categories.find((c) => c.name === 세목)?.basis?.trim();
                  const 남은 = 남은금액(세목);
                  return (
                    <div key={i} className="rp-spend">
                      <div className="rp-spend-row">
                        <input type="text" inputMode="numeric" className="sp-amt" aria-label={`집행 금액 ${i + 1}`}
                               value={r.amt}
                               onChange={(e) => setSpends(spends.map((x, j) =>
                                 j === i ? { ...x, amt: commas(onlyDigits(e.target.value)) } : x))} />
                        <select className="sp-cat" aria-label={`세목 ${i + 1}`} value={세목}
                                onChange={(e) => setSpends(spends.map((x, j) =>
                                  j === i ? { ...x, cat: e.target.value } : x))}>
                          {catOptions.map((c) => <option key={c} value={c}>{c}</option>)}
                        </select>
                        {/* 안 적으면 보고 날짜로 갑니다. */}
                        <input type="date" className="sp-on" value={r.on} aria-label={`지출일 ${i + 1} (비우면 보고 날짜)`}
                               title="지출일 — 비우면 보고 날짜로 잡힙니다"
                               onChange={(e) => setSpends(spends.map((x, j) =>
                                 j === i ? { ...x, on: e.target.value } : x))} />
                        <button type="button" className="rm" aria-label={`집행 항목 ${i + 1} 삭제`}
                                onClick={() => {
                                  const next = spends.filter((_, j) => j !== i);
                                  setSpends(next.length ? next : [{ amt: "", cat: "", on: "" }]);  // 최소 한 줄은 남깁니다
                                }}>×</button>
                      </div>
                      {(산출근거 || 남은 !== null) && (
                        <div className="rp-spend-meta">
                          {산출근거 && <span>산출 근거 · {산출근거}</span>}
                          {남은 !== null && (
                            <span>남은 금액 <b className={남은 < 0 ? "over" : ""}>{fmtMoney(남은)}</b></span>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
              <div className="rp-spend-foot">
                <button type="button" className="rp-add"
                        onClick={() => setSpends([...spends, { amt: "", cat: "", on: "" }])}>+ 집행 항목 추가</button>
                <span className="rp-sum" id="wkSpendSum">
                  {sum.bad ? <>입력 합계 <b>—</b></> : <>입력 합계 <b>{fmtWon(sum.total)}</b> 원</>}
                </span>
              </div>
            </div>

            <div className="rp-field">
              <label htmlFor="wkAct">2 · 활동 요약</label>
              <textarea id="wkAct" rows={3} value={act} onChange={(e) => setAct(e.target.value)} />
            </div>

            <div className="rp-field">
              <div className="rp-label">3 · 성과지표 실적 <span>이번에 늘어난 만큼만</span></div>
              {p.kpis.length ? (
                <div className="rp-kpis" id="wkKpis">
                  {p.kpis.map((k, i) => (
                    <div key={k.name} className="rp-kpi">
                      <label htmlFor={`wkKpi${i}`}>
                        <span className="nm">{k.name}</span>
                        <span className="sub">누계 {k.value.toLocaleString()} / 목표 {k.target.toLocaleString()}{k.unit}</span>
                      </label>
                      <input id={`wkKpi${i}`} type="text" inputMode="decimal"
                             value={kpi[k.name] ?? ""}
                             onChange={(e) => setKpi({ ...kpi, [k.name]: e.target.value })} />
                    </div>
                  ))}
                </div>
              ) : <div className="empty">사업 정보 수정에서 성과지표를 넣을 수 있습니다.</div>}
            </div>

            <div className="rp-field">
              <div className="rp-label">4 · 확인사항</div>
              <div className="rp-pairs wide">
                <div className="rp-pair">
                  <label htmlFor="wkIssue">내용</label>
                  <input type="text" id="wkIssue" value={issue} onChange={(e) => setIssue(e.target.value)} />
                </div>
                <div className="rp-pair">
                  <label htmlFor="wkActionPlan">조치 계획</label>
                  <input type="text" id="wkActionPlan" value={plan} onChange={(e) => setPlan(e.target.value)} />
                </div>
              </div>
            </div>
          </section>
        </div>

        <footer className="rp-foot">
          <div className={"form-err" + (err ? " on" : "")} id="wkErr" role="alert">{err}</div>
          <button type="button" className="rp-close" onClick={requestClose}>닫기</button>
          <button type="submit" className="rp-save" disabled={busy}>{busy ? "저장 중…" : 저장글자}</button>
        </footer>
      </form>
    </ReportDialog>
  );
}
