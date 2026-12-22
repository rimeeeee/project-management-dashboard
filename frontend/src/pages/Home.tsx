/* 전체 사업 현황.

   1.0.0 에서 배치를 바꿨습니다(개편 시안 ④).
     · 사업 표를 넓은 왼쪽에 둡니다. 전에는 달력이 왼쪽 큰 자리를 차지해 표가
       좁은 오른쪽으로 밀렸고, 7칸 중 3칸이 가로 스크롤 뒤에 숨었습니다.
     · 오른쪽은 '할 일 · 일정' 입니다. 달력에서는 지난 할 일이 작은 점이라
       보이지 않아, 기한이 지난 할 일을 맨 위에 따로 꺼내 둡니다.
       달력은 [달력] 으로 바꿔 보거나 크게 볼 수 있습니다.
     · 큰 숫자는 억 단위로 줄이고 바로 아래에 원 단위 금액을 함께 적습니다. */
import { useState } from "react";
import Calendar, { calData } from "../components/Calendar";
import {
  clamp, daysBetween, dots, fmtMoney, fmtShort, fmtShortParts, todayISO, weekdayOf,
} from "../lib/format";
import type { ProjectSummary } from "../lib/types";

interface Props {
  projects: ProjectSummary[];
  onGo: (projId: string) => void;
  onNew: () => void;
  onZoom: (scope: "home", ym: Date, picked: string) => void;
}

type AgendaView = "list" | "cal";
const VIEW_KEY = "bizdash.home.agenda";

interface AgendaItem {
  pid: string;
  title: string;
  proj: string;
  date: string;
}

/** 12.31 (목) — 올해가 아니면 연도까지 */
function whenOf(iso: string, today: string) {
  const md = iso.slice(0, 4) === today.slice(0, 4) ? dots(iso.slice(5)) : dots(iso);
  return `${md} (${weekdayOf(iso)})`;
}

const 확인아이콘 = (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"
       strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="12" cy="12" r="9" /><path d="M12 8v4M12 16h.01" />
  </svg>
);

export default function Home({ projects, onGo, onNew, onZoom }: Props) {
  const [ym, setYm] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });
  const [picked, setPicked] = useState("");
  const [view, setViewState] = useState<AgendaView>(() =>
    localStorage.getItem(VIEW_KEY) === "cal" ? "cal" : "list");
  const [moreOverdue, setMoreOverdue] = useState(false);

  function setView(v: AgendaView) {
    setViewState(v);
    localStorage.setItem(VIEW_KEY, v);
  }

  /* 종료일이 지난 사업은 따로 뺍니다. 끝난 사업이 쌓이면 지금 챙길 사업이
     묻히고, 합계도 '여태 한 사업 전부' 가 되어 지금 규모를 알 수 없습니다.
     지운 것이 아니라 접어 둔 것이라 표 아래에서 펼쳐 볼 수 있습니다. */
  const 진행중 = projects.filter((p) => p.dday.cls !== "closed");
  const 종료됨 = projects.filter((p) => p.dday.cls === "closed");

  const totalBudget = 진행중.reduce((s, p) => s + (p.budget || 0), 0);
  const totalSpent = 진행중.reduce((s, p) => s + p.spent, 0);
  const execRate = totalBudget > 0 ? (totalSpent / totalBudget) * 100 : 0;
  const 조치 = 진행중.filter((p) => p.status.key === "c").length;
  const 점검 = 진행중.filter((p) => p.status.key === "w").length;
  const 사업비 = fmtShortParts(totalBudget);
  const 집행액 = fmtShortParts(totalSpent);

  /* 할 일 · 일정 — 진행 중인 사업만 봅니다. 끝난 사업에 남은 할 일까지 '지남' 으로
     세면 지금 챙길 일이 묻힙니다(끝난 사업은 달력에서 그대로 볼 수 있습니다). */
  const today = todayISO();
  const 할일 = 진행중.flatMap((p) => (p.todos || [])
    .filter((t) => !t.done && t.due)
    .map((t) => ({ pid: p.id, title: t.text, proj: p.name, date: t.due })));
  const 지난할일: AgendaItem[] = 할일.filter((t) => t.date < today)
    .sort((a, b) => (a.date < b.date ? -1 : 1));
  const 다가오는: AgendaItem[] = [
    ...할일.filter((t) => t.date >= today),
    ...진행중.filter((p) => p.start && p.start > today)
      .map((p) => ({ pid: p.id, title: "사업 시작", proj: p.name, date: p.start })),
    ...진행중.filter((p) => p.end && p.end >= today)
      .map((p) => ({ pid: p.id, title: "사업 종료", proj: p.name, date: p.end })),
  ].sort((a, b) => (a.date < b.date ? -1 : 1)).slice(0, 5);
  const 보일지난 = moreOverdue ? 지난할일 : 지난할일.slice(0, 3);

  /* 달력에는 종료된 사업도 그대로 둡니다. 지난 일정을 되짚어 볼 때
     사업 기간 띠가 없으면 무슨 일이었는지 알 수 없습니다. */
  const { events, runs } = calData(projects, projects);

  function moveCal(step: number) {
    if (step === 0) {
      const t = new Date();
      setYm(new Date(t.getFullYear(), t.getMonth(), 1));
      // toISOString() 은 UTC 라 한국시간 자정~오전 9시 사이에 '어제'가 됩니다
      setPicked(todayISO());
    } else {
      setYm(new Date(ym.getFullYear(), ym.getMonth() + step, 1));
      setPicked("");
    }
  }

  const 일정줄 = (t: AgendaItem, kind: "over" | "next", i: number) => {
    const 남은 = daysBetween(today, t.date);
    const d = kind === "over" ? `D+${-남은}` : 남은 === 0 ? "오늘" : `D-${남은}`;
    const tone = kind === "over" ? "crit" : 남은 <= 7 ? "warn" : "";
    return (
      <li key={`${kind}-${t.pid}-${t.date}-${i}`}>
        <button type="button" className="agenda-item" onClick={() => onGo(t.pid)}>
          <span className={"agenda-d " + tone}>{d}</span>
          <span className="agenda-tx">
            <b>{t.title}</b>
            <span>{t.proj} · {whenOf(t.date, today)}</span>
          </span>
        </button>
      </li>
    );
  };

  return (
    <section className="view on home2">
      <div className="page-title">전체 사업 현황</div>

      <div className="h2-tiles" id="homeTiles">
        <div className="h2-tile">
          <div className="k">진행 중인 사업</div>
          <div className="v">{진행중.length}<span className="u">건</span></div>
        </div>
        <div className="h2-tile">
          <div className="k">총 사업비</div>
          <div className="v" title={fmtMoney(totalBudget)}>{사업비.n}<span className="u">{사업비.u}</span></div>
          <div className="s num">{fmtMoney(totalBudget)}</div>
        </div>
        <div className="h2-tile">
          <div className="k">총 집행액</div>
          <div className="v" title={fmtMoney(totalSpent)}>{집행액.n}<span className="u">{집행액.u}</span></div>
          <div className="h2-meter"><i style={{ width: `${clamp(execRate, 0, 100)}%` }} /></div>
          <div className="s num">집행률 {execRate.toFixed(1)}% · {fmtMoney(totalSpent)}</div>
        </div>
        <div className={"h2-tile" + (조치 + 점검 ? " alert" : "")}>
          <div className="k">먼저 챙길 사업</div>
          <div className="v">{조치 + 점검}<span className="u">건</span></div>
          <div className="s">조치 필요 {조치} · 점검 필요 {점검}</div>
        </div>
      </div>

      <div className="h2-split">
        <section className="card h2-list" aria-labelledby="h2ListTitle">
          <div className="h2-card-head">
            <h2 id="h2ListTitle">우리 팀 사업</h2>
            <button type="button" className="btn-solid edit-only" onClick={onNew}>+ 신규 사업 등록</button>
          </div>

          {진행중.length ? (
            <div className="tbl-wrap">
              <table className="h2-tbl">
                <thead>
                  <tr>
                    <th scope="col" style={{ width: "35%" }}>사업명</th>
                    <th scope="col" style={{ width: "15%" }}>상태</th>
                    <th scope="col" style={{ width: "24%" }}>진행률 · 계획 대비</th>
                    <th scope="col" className="num" style={{ width: "13%" }}>예산 집행</th>
                    <th scope="col" className="num" style={{ width: "13%" }}>종료까지</th>
                  </tr>
                </thead>
                <tbody id="homeBody">
                  {진행중.map((p) => (
                    <tr key={p.id}>
                      <th scope="row">
                        <button type="button" className="h2-name" onClick={() => onGo(p.id)}>{p.name}</button>
                        <div className="h2-sub">{p.agency || "발주처 미입력"} · {p.cycle} 보고</div>
                        {p.latestIssue && (
                          <div className="h2-issue" title="최근 확인사항">{확인아이콘}<span>{p.latestIssue}</span></div>
                        )}
                      </th>
                      <td><span className={"pill sm " + p.status.key}>{p.status.label}</span></td>
                      <td>
                        {/* 막대 색은 '계획 대비' 만 봅니다(대시보드와 같은 기준).
                            세로선이 지금쯤 와 있어야 할 계획 위치입니다. */}
                        <div className="h2-prog">
                          <b>{p.actual}%</b>
                          <span className="plan">계획 {p.planned}%</span>
                          <span className={"diff " + (p.diff >= 0 ? "up" : "dn")}>
                            {p.diff >= 0 ? "+" : "−"}{Math.abs(p.diff)}%p
                          </span>
                        </div>
                        <div className={"h2-bar " + (p.progressColor || "g")}>
                          <i style={{ width: `${clamp(p.actual, 0, 100)}%` }} />
                          <span className="pin" style={{ left: `${clamp(p.planned, 0, 100)}%` }} />
                        </div>
                      </td>
                      <td className="num" title={`${fmtMoney(p.spent)} / ${fmtMoney(p.budget)}`}>
                        <b>{p.rate.toFixed(1)}%</b>
                        <div className="h2-sub nowrap">{fmtShort(p.spent)} / {fmtShort(p.budget)}</div>
                      </td>
                      <td className="num">
                        <b className={"dday " + p.dday.cls}>{p.dday.txt}</b>
                        <div className="h2-sub nowrap">{dots(p.end)}</div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="empty">
              {종료됨.length ? "진행 중인 사업이 없습니다." : "등록된 사업이 없습니다."}
            </div>
          )}

          {종료됨.length > 0 && (
            <details className="h2-closed">
              <summary>
                <svg className="caret" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                     strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
                종료된 사업 {종료됨.length}
              </summary>
              <div className="tbl-wrap">
                <table className="h2-tbl small">
                  <thead>
                    <tr>
                      <th scope="col" style={{ width: "64%" }}>사업명</th>
                      <th scope="col" className="num" style={{ width: "18%" }}>종료일</th>
                      <th scope="col" className="num" style={{ width: "18%" }}>최종 집행률</th>
                    </tr>
                  </thead>
                  <tbody>
                    {종료됨.map((p) => (
                      <tr key={p.id}>
                        <th scope="row">
                          <button type="button" className="h2-name dim" onClick={() => onGo(p.id)}>{p.name}</button>
                        </th>
                        <td className="num muted">{dots(p.end)}</td>
                        <td className="num" title={`${fmtMoney(p.spent)} / ${fmtMoney(p.budget)}`}>{p.rate.toFixed(1)}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          )}
        </section>

        <section className="card cal-card h2-agenda" id="calCard-home" aria-labelledby="h2AgendaTitle">
          <div className="h2-card-head">
            <h2 id="h2AgendaTitle">할 일 · 일정</h2>
            <div className="seg-tabs" role="group" aria-label="보기 방식">
              <button type="button" aria-pressed={view === "list"} onClick={() => setView("list")}>목록</button>
              <button type="button" aria-pressed={view === "cal"} onClick={() => setView("cal")}>달력</button>
            </div>
          </div>

          {view === "list" ? (
            <>
              {지난할일.length > 0 && (
                <div className="agenda-sec">
                  <h3 className="agenda-h crit">기한 지난 할 일 <span className="count">{지난할일.length}</span></h3>
                  <ul className="agenda-list">{보일지난.map((t, i) => 일정줄(t, "over", i))}</ul>
                  {지난할일.length > 3 && (
                    <button type="button" className="agenda-more" aria-expanded={moreOverdue}
                            onClick={() => setMoreOverdue(!moreOverdue)}>
                      {moreOverdue ? "접기" : `${지난할일.length - 3}건 더 보기`}
                    </button>
                  )}
                </div>
              )}
              <div className="agenda-sec">
                <h3 className="agenda-h">다가오는 일정</h3>
                {다가오는.length ? (
                  <ul className="agenda-list">{다가오는.map((t, i) => 일정줄(t, "next", i))}</ul>
                ) : (
                  <div className="empty">다가오는 일정이 없습니다.</div>
                )}
              </div>
            </>
          ) : (
            <>
              <div className="cal-head">
                <button type="button" className="cal-nav" onClick={() => moveCal(-1)} aria-label="이전 달">‹</button>
                <div className="cal-title" id="calTitle-home">{ym.getFullYear()}년 {ym.getMonth() + 1}월</div>
                <button type="button" className="cal-nav" onClick={() => moveCal(1)} aria-label="다음 달">›</button>
                <button type="button" className="mini-btn cal-today" onClick={() => moveCal(0)}>오늘</button>
                <button type="button" className="cal-zoom" id="calZoomBtn-home"
                        title="크게 보기" aria-label="달력 크게 보기"
                        onClick={() => onZoom("home", ym, picked)}>
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                       strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <polyline points="15 3 21 3 21 9" />
                    <polyline points="9 21 3 21 3 15" />
                    <line x1="21" y1="3" x2="14" y2="10" />
                    <line x1="3" y1="21" x2="10" y2="14" />
                  </svg>
                </button>
              </div>
              <div className="cal-dow" aria-hidden="true">
                <span>일</span><span>월</span><span>화</span><span>수</span><span>목</span><span>금</span><span>토</span>
              </div>
              <Calendar
                ym={ym} picked={picked} big={false} events={events} runs={runs}
                showRunLegend onPick={(iso) => setPicked(picked === iso ? "" : iso)}
                onGo={onGo} idSuffix="home"
              />
            </>
          )}
        </section>
      </div>
    </section>
  );
}
