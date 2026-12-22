/* 로그인 뒤 전체 화면 — 프로토타입의 go() / 화면 전환을 옮겼습니다. */
import { useCallback, useEffect, useRef, useState } from "react";
import Calendar, { calData } from "../components/Calendar";
import Modal, { type ModalState } from "../components/Modal";
import { todayISO } from "../lib/format";
import Sidebar, { isAdminView, type View } from "../components/Sidebar";
import TopBar from "../components/TopBar";
import { supportApi } from "../lib/account";
import { useAuth } from "../lib/auth";
import Admin from "./Admin";
import Support from "./Support";
import { api, ApiError } from "../lib/api";
import type { AppSettings, ProjectDetail, ProjectSummary } from "../lib/types";
import Dashboard from "./Dashboard";
import Home from "./Home";
import Register, { type Prefill } from "./Register";
import Announcements from "./Announcements";
import Reviews from "./Reviews";
import { reviewApi } from "../lib/reviewApi";
import AnnForm from "../components/AnnForm";
import type { Ann } from "../lib/annApi";


/* ── 화면 주소 ─────────────────────────────────────────────────────
   화면마다 주소 뒤에 #/... 를 붙입니다.

   전에는 화면 전환을 화면 안에서만 기억해서, 브라우저의 [뒤로] 를 누르면
   앱을 통째로 빠져나갔고 새로고침하면 늘 첫 화면으로 돌아갔습니다.
   주소에 화면을 적어 두면 [뒤로]·[앞으로]·새로고침이 앱 안에서 움직이고,
   특정 사업 화면 주소를 다른 분께 그대로 보낼 수도 있습니다.

     #/              전체 사업 현황
     #/dash/<id>     사업별 대시보드
     #/register      신규 사업 등록
     #/edit/<id>     사업 정보 수정
     #/reviews       검토중 사업
     #/ann           사업 현황 (공고)
     #/support/…     고객 지원 (notices · releases · tickets)
     #/admin/…       관리자 화면 (users · teams · notices · releases · tickets)

   # 뒤는 서버로 가지 않으므로 서버 설정을 바꾸지 않아도 됩니다. */
interface Route {
  view: View;
  id?: string;
  edit?: boolean;
}

function parseRoute(hash: string = window.location.hash): Route {
  const [head = "", tail] = hash.replace(/^#\/?/, "").split("/");
  const id = tail ? decodeURIComponent(tail) : undefined;
  switch (head) {
    case "dash": return id ? { view: "dash", id } : { view: "home" };
    case "edit": return id ? { view: "register", id, edit: true } : { view: "register" };
    case "register": return { view: "register" };
    case "ann": return { view: "ann" };
    case "reviews": return { view: "reviews" };
    case "support":
      return { view: tail === "releases" ? "releases" : tail === "tickets" ? "tickets" : "notices" };
    case "admin":
      switch (tail) {
        case "teams": return { view: "admin-teams" };
        case "notices": return { view: "admin-notices" };
        case "releases": return { view: "admin-releases" };
        case "tickets": return { view: "admin-tickets" };
        default: return { view: "admin-users" };
      }
    default: return { view: "home" };
  }
}

function routeHash(r: Route): string {
  if (r.view === "dash" && r.id) return `#/dash/${encodeURIComponent(r.id)}`;
  if (r.view === "register") return r.edit && r.id ? `#/edit/${encodeURIComponent(r.id)}` : "#/register";
  if (r.view === "ann" || r.view === "reviews") return `#/${r.view}`;
  if (r.view === "notices" || r.view === "releases" || r.view === "tickets") return `#/support/${r.view}`;
  if (isAdminView(r.view)) return `#/admin/${r.view.slice("admin-".length)}`;
  return "#/";
}

interface FullCal {
  scope: "home" | "dash";
  ym: Date;
  picked: string;
}

export default function Shell() {
  const { canEdit, isAdmin } = useAuth();
  // 관리자에게만: 아직 끝나지 않은 버그&개선요청 수 (메뉴 옆 숫자)
  const [openTickets, setOpenTickets] = useState(0);
  const refreshTickets = useCallback(() => {
    if (!isAdmin) return;
    supportApi.summary().then((s) => setOpenTickets(s.openTickets)).catch(() => {});
  }, [isAdmin]);
  useEffect(() => { refreshTickets(); }, [refreshTickets]);

  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [details, setDetails] = useState<Record<string, ProjectDetail>>({});
  const [settings, setSettings] = useState<AppSettings | null>(null);
  // 처음 화면은 주소에서 읽습니다 (새로고침해도 보던 화면에 그대로 있습니다)
  const [initial] = useState<Route>(() => parseRoute());
  const [view, setView] = useState<View>(initial.view);
  const [currentId, setCurrentId] = useState<string | null>(
    initial.view === "dash" ? initial.id ?? null : null);
  const currentIdRef = useRef(currentId);
  currentIdRef.current = currentId;
  const [full, setFull] = useState<FullCal | null>(null);
  const [error, setError] = useState("");
  const [modal, setModal] = useState<ModalState | null>(null);
  // 사업 정보 수정 모드로 들어왔는지 (null 이면 신규 등록)
  const [editingProjectId, setEditingProjectId] = useState<string | null>(
    initial.edit ? initial.id ?? null : null);
  const [manualDraft, setManualDraft] = useState<string | null>(null);
  // 공고 화면 — 등록·수정 팝업과 불러오기 팝업, 그리고 목록 새로고침 신호
  const [annForm, setAnnForm] = useState<{ ann: Ann | null } | null>(null);
  const [annReload, setAnnReload] = useState(0);
  const [reviewReload, setReviewReload] = useState(0);
  /* 검토 목록에서 넘어와 등록하는 중이면 그 항목 번호. 등록을 마치면
     검토 목록에서 내립니다 — 같은 사업이 두 곳에 남으면 헷갈립니다. */
  const [fromReviewId, setFromReviewId] = useState<number | null>(null);
  const [annMinistries, setAnnMinistries] = useState<string[]>([]);
  // 공고에서 [사업 등록] 을 눌렀을 때 등록 화면에 옮겨 넣을 값
  const [prefill, setPrefill] = useState<Prefill | null>(null);

  /* 첫 화면에 필요한 것은 목록과 설정 두 번이면 됩니다.

     전에는 달력에 할 일 기한을 그리려고 사업마다 상세를 한 번씩 더 받았습니다
     (사업 7건이면 요청 7번 — 종료된 사업까지). 지금은 목록에 할 일이 함께 오고,
     상세는 그 사업 화면에 들어갈 때 한 번만 받아 둡니다. */
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [list, cfg] = await Promise.all([api.projects(), api.settings()]);
        if (!alive) return;
        setProjects(list);
        setSettings(cfg);
        setCurrentId((id) => id ?? (list[0]?.id ?? null));
      } catch (e) {
        if (alive) setError(e instanceof Error ? e.message : "불러오지 못했습니다.");
      }
    })();
    return () => { alive = false; };
  }, []);

  /* 화면을 옮기면 달력은 이번 달로 되돌립니다. 다른 화면을 다녀왔는데 지난달이
     그대로 떠 있으면 지금 상황을 보고 있다고 착각하기 쉽습니다. */
  const applyRoute = useCallback((r: Route) => {
    setView(r.view);
    if (r.view === "dash" && r.id) setCurrentId(r.id);
    // 메뉴의 '신규 사업 등록'을 누르면 항상 신규 모드로 시작합니다
    setEditingProjectId(r.view === "register" && r.edit && r.id ? r.id : null);
    setFull(null);
    window.scrollTo({ top: 0 });
  }, []);

  /* 화면을 옮기며 주소에도 남깁니다. replace 는 기록을 늘리지 않고 바꿔 끼웁니다 —
     저장·삭제·취소 뒤처럼, [뒤로] 로 방금 그 입력 화면에 돌아가면 오히려
     헷갈리는 경우에 씁니다. */
  const go = useCallback((next: View, projId?: string,
                          opts?: { edit?: boolean; replace?: boolean }) => {
    const r: Route = {
      view: next,
      id: projId ?? (next === "dash" ? currentIdRef.current ?? undefined : undefined),
      edit: opts?.edit,
    };
    const hash = routeHash(r);
    if (window.location.hash !== hash) {
      if (opts?.replace) window.history.replaceState(null, "", hash);
      else window.history.pushState(null, "", hash);
    }
    applyRoute(r);
  }, [applyRoute]);

  // 브라우저 [뒤로]·[앞으로]
  useEffect(() => {
    // 처음 들어온 주소에 화면 표시가 없으면 '#/' 로 맞춰 둡니다(기록은 늘리지 않습니다)
    if (!window.location.hash) window.history.replaceState(null, "", "#/");
    const onPop = () => applyRoute(parseRoute());
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [applyRoute]);

  // 목록과 상세를 함께 갱신합니다 (왼쪽 사업 목록의 상태 점도 같이 바뀝니다)
  const applyProject = useCallback((next: ProjectDetail) => {
    setDetails((d) => ({ ...d, [next.id]: next }));
    setProjects((list) => list.some((x) => x.id === next.id)
      ? list.map((x) => (x.id === next.id ? { ...x, ...next } : x))
      : [...list, next]);
  }, []);

  const openModal = useCallback((msg: string, sub?: string, onOk?: () => void, danger?: boolean,
                                 okLabel?: string) => {
    setModal({ msg, sub, onOk, danger, okLabel });
  }, []);

  const detail = currentId ? details[currentId] : undefined;

  /* 주소를 직접 쳐서 들어올 수 없는 화면이면 첫 화면으로 돌려보냅니다.
     (서버도 따로 막습니다. 여기는 빈 화면을 보여 주지 않으려는 것입니다) */
  const blocked =
    (isAdminView(view) && !isAdmin) || (view === "register" && !canEdit);
  useEffect(() => {
    if (blocked) go("home", undefined, { replace: true });
  }, [blocked, go]);

  /* 지금 화면에 상세가 필요한데 아직 받지 않았으면 받아 옵니다.
     (사업 대시보드, 사업 정보 수정 — 주소로 바로 들어온 경우도 포함) */
  const needId = view === "dash" ? currentId : view === "register" ? editingProjectId : null;
  useEffect(() => {
    if (!needId || details[needId]) return;
    let alive = true;
    api.project(needId)
      .then((d) => { if (alive) setDetails((m) => ({ ...m, [d.id]: d })); })
      .catch((e) => {
        if (!alive) return;
        if (e instanceof ApiError && e.status === 404) {
          // 지워진 사업의 주소로 [뒤로] 돌아온 경우 — 첫 화면으로 보냅니다
          go("home", undefined, { replace: true });
          setModal({ msg: "사업을 찾을 수 없습니다", sub: "삭제되었거나 주소가 바뀌었습니다.", error: true });
        } else {
          setError(e instanceof Error ? e.message : "불러오지 못했습니다.");
        }
      });
    return () => { alive = false; };
  }, [needId, details, go]);

  // '크게 보기' 팝업에 넣을 데이터 — 열어 준 달력의 것을 그대로 씁니다
  const fullData = (() => {
    if (!full) return null;
    if (full.scope === "dash" && detail) {
      return {
        title: `${detail.name} 일정`,
        ...calData([{ ...detail, todos: detail.todos }], projects),
        showRunLegend: false,
      };
    }
    // 목록에 할 일이 함께 내려오므로 상세를 따로 받지 않아도 됩니다
    return { title: "내 사업 일정", ...calData(projects, projects), showRunLegend: true };
  })();

  return (
    <div className="app" data-readonly={canEdit ? undefined : "true"}>
      <Sidebar
        openTickets={openTickets}
        projects={projects}
        view={view}
        currentId={currentId}
        manualUrl={settings?.manual_url.url ?? ""}
        onGo={(v, id) => { if (v === "register") setPrefill(null); go(v, id); }}
        onEditManual={() => setManualDraft(settings?.manual_url.url ?? "")}
      />

      <main className="main">
        <TopBar admin={isAdminView(view)} onModal={openModal} />

        {error && <div className="form-err on" style={{ marginBottom: 16 }}>{error}</div>}

        {view === "home" && (
          <Home
            projects={projects}
            onGo={(id) => go("dash", id)}
            onNew={() => { setPrefill(null); go("register"); }}
            onZoom={(scope, ym, picked) => setFull({ scope, ym, picked })}
          />
        )}

        {view === "dash" && (detail ? (
          /* key 에 사업 id 를 주어, 사업을 바꾸면 화면이 새로 그려지게 합니다.

             이게 없으면 다른 사업으로 옮겨도 열어 둔 입력창과 '수정 중인 회차'가
             그대로 남습니다. 실제로 주간 사업의 회차 키(W2026-08-17)가 월간 사업
             화면에 남아 있었습니다.

             프로토타입도 go() 에서 화면을 옮길 때마다 입력창을 닫고 수정 상태를
             지웁니다(저장하지 않은 입력은 남기지 않습니다). 달력이 이번 달로
             돌아가는 것도 같은 이유입니다. */
          <Dashboard
            key={detail.id}
            p={detail}
            allProjects={projects}
            onGo={(id) => go("dash", id)}
            onZoom={(scope, ym, picked) => setFull({ scope, ym, picked })}
            onProjectChange={applyProject}
            onModal={openModal}
            onEdit={() => go("register", detail.id, { edit: true })}
          />
        ) : (
          <section className="view on"><div className="empty">사업을 불러오는 중입니다.</div></section>
        ))}

        {view === "register" && !blocked && editingProjectId && !details[editingProjectId] && (
          <section className="view on"><div className="empty">사업을 불러오는 중입니다.</div></section>
        )}

        {view === "register" && !blocked && !(editingProjectId && !details[editingProjectId]) && (
          <Register
            editing={editingProjectId ? details[editingProjectId] ?? null : null}
            prefill={prefill}
            onSaved={(saved, msg, sub) => {
              applyProject(saved);
              setEditingProjectId(null);
              setPrefill(null);
              // 검토 목록에서 올라온 사업이면 그 줄을 내립니다.
              if (fromReviewId !== null) {
                const id = fromReviewId;
                setFromReviewId(null);
                void reviewApi.remove(id)
                  .then(() => setReviewReload((n) => n + 1))
                  .catch(() => { /* 지우지 못해도 사업 등록은 끝났습니다 */ });
              }
              // 등록·수정 화면은 기록에서 바꿔 끼워, 뒤로가기로 다시 열리지 않게 합니다.
              go("dash", saved.id, { replace: true });
              openModal(msg, sub);
            }}
            onDeleted={(name) => {
              const gone = editingProjectId;
              setEditingProjectId(null);
              setDetails((d) => { const n = { ...d }; if (gone) delete n[gone]; return n; });
              setProjects((list) => {
                const next = list.filter((x) => x.id !== gone);
                setCurrentId(next[0]?.id ?? null);
                return next;
              });
              go("home", undefined, { replace: true });
              openModal("삭제되었습니다", name);
            }}
            onCancel={() => {
              const id = editingProjectId;
              setEditingProjectId(null);
              setPrefill(null);
              if (id) go("dash", id, { replace: true }); else go("home", undefined, { replace: true });
            }}
            onModal={openModal}
          />
        )}

        {view === "ann" && settings && (
          <Announcements
            settings={settings}
            onSettings={setSettings}
            onModal={openModal}
            onEditAnn={(a) => setAnnForm({ ann: a })}
            onToProject={(a) => {
              /* 공고를 '검토중' 으로 담습니다.

                 바로 '내 사업' 으로 올리면 실제로 지원하지 않은 것까지 섞여
                 진행률·예산이 엉킵니다. 지원하기로 정한 뒤 검토 목록에서
                 [지원완료] 를 눌러야 사업으로 올라갑니다. */
              void (async () => {
                try {
                  await reviewApi.create({
                    name: a.title,
                    agency: [a.ministry, a.agency].filter(Boolean).join(" · "),
                    amount: a.amount || 0,
                    due: a.due || "",
                    url: a.url || "",
                    verdict: "ok",
                    reason: "",
                    note: "",
                    announcementId: a.id,
                  });
                  setReviewReload((n) => n + 1);
                  openModal("검토 목록에 담았습니다",
                            "[검토중 사업] 에서 참여가능·부적합을 정하고, 지원하기로 하면 [지원완료] 를 누르세요.");
                } catch (e) {
                  openModal(e instanceof Error ? e.message : "검토 목록에 담지 못했습니다.");
                }
              })();
            }}
            onFacets={setAnnMinistries}
            reloadToken={annReload}
          />
        )}

        {view === "reviews" && (
          <Reviews
            reloadToken={reviewReload}
            onModal={openModal}
            onToProject={(r) => {
              /* 검토를 마치고 지원하기로 한 사업 — 등록 화면으로 넘깁니다.
                 등록을 마치면 검토 목록에서 내립니다(아래 onSaved). */
              setEditingProjectId(null);
              setPrefill({
                name: r.name,
                agency: r.agency,
                budget: r.amount ? r.amount.toLocaleString("ko-KR") : "",
              });
              setFromReviewId(r.id);
              go("register");
              openModal("검토한 내용을 옮겼습니다", "사업 기간과 추진과제를 채워 등록하세요.");
            }}
          />
        )}

        {(view === "notices" || view === "releases" || view === "tickets") && (
          <Support key={view} kind={view} onModal={openModal} onTicketsChanged={refreshTickets} />
        )}

        {isAdmin && (view === "admin-users" || view === "admin-teams") && (
          <Admin tab={view === "admin-users" ? "users" : "teams"} onModal={openModal} />
        )}
        {isAdmin && (view === "admin-notices" || view === "admin-releases" || view === "admin-tickets") && (
          <Support key={view} manage
                   kind={view.slice("admin-".length) as "notices" | "releases" | "tickets"}
                   onModal={openModal} onTicketsChanged={refreshTickets} />
        )}

      </main>


      {/* 사업 매뉴얼 문서 주소 — 노션 등 외부 문서로 바로 가는 메뉴에 씁니다 */}
      {manualDraft !== null && (
        <div className="scrim on" role="dialog" aria-modal="true">
          <form className="modal form" style={{ maxWidth: 520 }}
                onSubmit={async (e) => {
                  e.preventDefault();
                  try {
                    const r = await api.setManualUrl(manualDraft);
                    setSettings((s) => (s ? { ...s, manual_url: { url: r.url } } : s));
                    setManualDraft(null);
                  } catch (ex) {
                    openModal(ex instanceof Error ? ex.message : "저장하지 못했습니다.");
                  }
                }}>
            <h3>사업 매뉴얼 주소</h3>
            <p style={{ fontSize: "14.4px", color: "var(--ink-2)", marginBottom: 12 }}>
              노션 등 사업 매뉴얼 문서 주소를 넣어 두면 왼쪽 메뉴에서 바로 열 수 있습니다.
            </p>
            <div className="f">
              <input autoFocus value={manualDraft} spellCheck={false}
                     placeholder="https://www.notion.so/..."
                     onChange={(e) => setManualDraft(e.target.value)} />
            </div>
            <div className="acts" style={{ marginTop: 16 }}>
              <button type="button" className="no" onClick={() => setManualDraft(null)}>취소</button>
              <button type="submit" className="ok">저장</button>
            </div>
          </form>
        </div>
      )}

      {annForm && (
        <AnnForm
          ann={annForm.ann}
          ministries={annMinistries}
          onDone={() => { setAnnForm(null); setAnnReload((n) => n + 1); }}
          onClose={() => setAnnForm(null)}
        />
      )}


      <Modal state={modal} onClose={() => setModal(null)} />

      {/* 달력 크게 보기 */}
      {full && fullData && (
        <div className="scrim on" id="calScrim" role="dialog" aria-modal="true">
          <div className="modal cal-full cal-card big">
            <div className="cal-full-head">
              <h3 id="calFullName">{fullData.title}</h3>
              <button type="button" className="cal-close" onClick={() => setFull(null)}
                      aria-label="닫기" autoFocus>×</button>
            </div>
            <div className="cal-head">
              <button type="button" className="cal-nav" aria-label="이전 달"
                      onClick={() => setFull({ ...full, ym: new Date(full.ym.getFullYear(), full.ym.getMonth() - 1, 1), picked: "" })}>‹</button>
              <div className="cal-title" id="calTitle-full">
                {full.ym.getFullYear()}년 {full.ym.getMonth() + 1}월
              </div>
              <button type="button" className="cal-nav" aria-label="다음 달"
                      onClick={() => setFull({ ...full, ym: new Date(full.ym.getFullYear(), full.ym.getMonth() + 1, 1), picked: "" })}>›</button>
              <button type="button" className="mini-btn cal-today"
                      onClick={() => { const t = new Date();
                        setFull({ ...full, ym: new Date(t.getFullYear(), t.getMonth(), 1),
                                  // toISOString 은 UTC 라 새벽에 '어제'가 됩니다
                                  picked: todayISO() }); }}>오늘</button>
            </div>
            <div className="cal-dow" aria-hidden="true">
              <span>일</span><span>월</span><span>화</span><span>수</span><span>목</span><span>금</span><span>토</span>
            </div>
            <Calendar
              ym={full.ym} picked={full.picked} big events={fullData.events} runs={fullData.runs}
              showRunLegend={fullData.showRunLegend}
              onPick={(iso) => setFull({ ...full, picked: full.picked === iso ? "" : iso })}
              onGo={(id) => go("dash", id)}
              idSuffix="full"
            />
          </div>
        </div>
      )}
    </div>
  );
}
