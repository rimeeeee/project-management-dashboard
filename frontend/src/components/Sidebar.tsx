/* 왼쪽 메뉴.

   두 가지 모양이 있습니다.
     · 보통        — 전체 현황, 우리 팀 사업, 메뉴, 고객 지원
     · 관리자 화면 — 계정 관리 · 팀 관리 · 고객 지원 관리만 (업무 메뉴는 감춥니다) */
import { useState } from "react";
import { useAuth } from "../lib/auth";
import type { ProjectSummary } from "../lib/types";

export type View =
  | "home" | "dash" | "register" | "ann" | "reviews"
  | "notices" | "releases" | "tickets"
  | "admin-users" | "admin-teams" | "admin-notices" | "admin-releases" | "admin-tickets";

export const isAdminView = (v: View) => v.startsWith("admin-");

interface Props {
  projects: ProjectSummary[];
  view: View;
  currentId: string | null;
  manualUrl: string;
  /** 관리자에게만: 아직 끝나지 않은 버그&개선요청 수 */
  openTickets: number;
  onGo: (view: View, projId?: string) => void;
  onEditManual: () => void;
}

const I = {
  home: <path d="M3 10.5L12 3l9 7.5V20a1 1 0 01-1 1H4a1 1 0 01-1-1z" />,
  check: <><path d="M9 11l3 3 8-8" /><path d="M20 12v7a2 2 0 01-2 2H6a2 2 0 01-2-2V6a2 2 0 012-2h9" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  send: <path d="M3 11l18-7-7 18-2.5-7.5L3 11z" />,
  doc: <><path d="M4 5a2 2 0 012-2h9l5 5v11a2 2 0 01-2 2H6a2 2 0 01-2-2z" /><path d="M14 3v6h6M8 13h8M8 17h5" /></>,
  bell: <><path d="M6 9a6 6 0 1112 0c0 6 2.5 7 2.5 7h-17S6 15 6 9z" /><path d="M10 20a2 2 0 004 0" /></>,
  tag: <><path d="M3 12V4h8l10 10-8 8z" /><circle cx="7.5" cy="8.5" r="1.3" /></>,
  bug: <><rect x="8" y="7" width="8" height="12" rx="4" /><path d="M9 4l1.5 3M15 4l-1.5 3M4 13h4M16 13h4M5 8l3 2M19 8l-3 2M5 19l3-2M19 19l-3-2" /></>,
  help: <><circle cx="12" cy="12" r="9" /><path d="M9.5 9.5a2.5 2.5 0 114 2c-.9.6-1.5 1.2-1.5 2.300M12 17.200v.1" /></>,
  users: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c.6-3.4 3.2-5.5 6.5-5.500s5.9 2.1 6.5 5.500M16 4.800a3.5 3.5 0 010 6.400M18.5 14.800c1.7.8 2.8 2.6 3 5.2" /></>,
  team: <><rect x="3" y="4" width="7" height="7" rx="1.5" /><rect x="14" y="4" width="7" height="7" rx="1.5" /><rect x="8.5" y="14" width="7" height="7" rx="1.5" /></>,
  back: <path d="M15 5l-7 7 7 7" />,
  gear: <><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.900l2.1 2.100M17 17l2.1 2.100M4.9 19.100L7 17M17 7l2.1-2.1" /></>,
};

function Icon({ d }: { d: JSX.Element }) {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor"
         strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>
  );
}

export default function Sidebar({
  projects, view, currentId, manualUrl, openTickets, onGo, onEditManual,
}: Props) {
  const { session, canEdit, isAdmin } = useAuth();
  const has = !!manualUrl.trim();
  const inAdmin = isAdminView(view);

  /* 종료일이 지난 사업은 접어 둡니다. 끝난 사업이 쌓이면 지금 챙겨야 할
     사업이 목록에서 묻힙니다. 지운 것이 아니라 접어 둔 것이라 눌러서
     펼쳐 볼 수 있고, 들어가면 자료도 그대로 있습니다. */
  const 진행중 = projects.filter((p) => p.dday.cls !== "closed");
  const 종료됨 = projects.filter((p) => p.dday.cls === "closed");
  const [종료펼침, set종료펼침] = useState(false);
  // 고객 지원 묶음. 그 안의 화면을 보고 있으면 늘 펼쳐 둡니다.
  const [지원펼침, set지원펼침] = useState(true);
  const 지원중 = view === "notices" || view === "releases" || view === "tickets";

  const nav = (v: View, icon: JSX.Element, label: string, extra?: JSX.Element) => (
    <button type="button" className={"nav-btn" + (view === v ? " active" : "")}
            onClick={() => onGo(v)}>
      <Icon d={icon} />
      <span className="nm">{label}</span>
      {extra}
    </button>
  );

  const 사업버튼 = (p: ProjectSummary) => (
    <button
      key={p.id}
      className={"nav-btn" + (view === "dash" && currentId === p.id ? " active" : "")}
      onClick={() => onGo("dash", p.id)}
      title={p.name}
    >
      <span className={"dot " + p.status.key} />
      <span className="nm">{p.name}</span>
    </button>
  );

  const brand = (
    <div className="brand">
      <img className="brand-logo" src="/brand/logo.svg" alt="" />
      <div className="t">사업관리 대시보드</div>
      <div className="brand-team">{inAdmin ? "관리자 화면" : session.viewTeamName}</div>
    </div>
  );

  const count = openTickets > 0
    ? <span className="nav-count" title="아직 끝나지 않은 요청">{openTickets}</span>
    : undefined;

  // ---------------------------------------------------------------- 관리자 화면
  if (inAdmin) {
    return (
      <aside className="sidebar">
        {brand}
        <nav className="nav-group" aria-label="관리">
          <div className="nav-label">관리</div>
          {nav("admin-users", I.users, "계정 관리")}
          {nav("admin-teams", I.team, "팀 관리")}
        </nav>
        <nav className="nav-group" aria-label="고객 지원 관리">
          <div className="nav-label">고객 지원</div>
          {nav("admin-notices", I.bell, "공지사항")}
          {nav("admin-releases", I.tag, "Release Note")}
          {nav("admin-tickets", I.bug, "버그&개선요청", count)}
        </nav>
        <div className="foot">
          <button type="button" className="nav-btn" onClick={() => onGo("home")}>
            <Icon d={I.back} />
            <span className="nm">대시보드로 돌아가기</span>
          </button>
        </div>
      </aside>
    );
  }

  // ---------------------------------------------------------------- 보통 화면
  return (
    <aside className="sidebar">
      {brand}

      <nav className="nav-group" aria-label="전체">
        {nav("home", I.home, "전체 사업 현황")}
      </nav>

      <nav className="nav-group" aria-label="우리 팀 사업">
        <div className="nav-label">우리 팀 사업</div>
        <div id="projNav">
          {진행중.map(사업버튼)}
          {진행중.length === 0 && (
            <div className="nav-none">
              {종료됨.length > 0 ? "진행 중인 사업이 없습니다" : "등록된 사업이 없습니다"}
            </div>
          )}

          {종료됨.length > 0 && (
            <>
              <button type="button" className="nav-fold"
                      aria-expanded={종료펼침}
                      onClick={() => set종료펼침(!종료펼침)}>
                <span className="caret" aria-hidden="true">{종료펼침 ? "▾" : "▸"}</span>
                종료된 사업 {종료됨.length}
              </button>
              {종료펼침 && <div className="nav-closed">{종료됨.map(사업버튼)}</div>}
            </>
          )}
        </div>
      </nav>

      <nav className="nav-group" aria-label="메뉴">
        <div className="nav-label">메뉴</div>
        {nav("reviews", I.check, "검토중 사업")}
        {canEdit && nav("register", I.plus, "신규 사업 등록")}
        {nav("ann", I.send, "사업 현황 (공고)")}

        {/* 사업 매뉴얼 — 노션 등 외부 문서로 바로 이동합니다.
            주소를 <a href> 에 직접 넣습니다. window.open 으로 열면 이 화면이 들어 있는
            창을 떠나 버릴 수 있습니다. */}
        <div className="nav-row">
          <a
            className="nav-btn"
            id="manualBtn"
            href={has ? manualUrl : "#"}
            target={has ? "_blank" : undefined}
            rel="noopener noreferrer"
            onClick={(e) => { if (!has) { e.preventDefault(); if (canEdit) onEditManual(); } }}
            title={has ? manualUrl : canEdit ? "주소를 넣으면 바로 열 수 있습니다" : "아직 주소가 없습니다"}
          >
            <Icon d={I.doc} />
            <span className="nm">사업 매뉴얼</span>
            {has && <span className="nav-ext" aria-hidden="true">↗</span>}
          </a>
          {canEdit && (
            <button
              type="button"
              className="nav-edit"
              onClick={onEditManual}
              title="매뉴얼 주소 변경"
              aria-label="매뉴얼 주소 변경"
            >✎</button>
          )}
        </div>
      </nav>

      {/* 고객 지원 — 접었다 펼 수 있는 묶음 */}
      <nav className="nav-group" aria-label="고객 지원">
        <button type="button" className={"nav-btn nav-head" + (지원중 ? " within" : "")}
                aria-expanded={지원펼침 || 지원중}
                onClick={() => set지원펼침(!지원펼침)}>
          <Icon d={I.help} />
          <span className="nm">고객 지원</span>
          <span className="nav-chev" aria-hidden="true">{지원펼침 || 지원중 ? "▴" : "▾"}</span>
        </button>
        {(지원펼침 || 지원중) && (
          <div className="nav-sub">
            {nav("notices", I.bell, "공지사항")}
            {nav("releases", I.tag, "Release Note")}
            {nav("tickets", I.bug, "버그&개선요청", count)}
          </div>
        )}
      </nav>

      {isAdmin && (
        <div className="foot">
          <button type="button" className="nav-btn" onClick={() => onGo("admin-users")}>
            <Icon d={I.gear} />
            <span className="nm">관리자 화면</span>
            {count}
          </button>
        </div>
      )}
    </aside>
  );
}
