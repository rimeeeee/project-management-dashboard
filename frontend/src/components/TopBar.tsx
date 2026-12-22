/* 화면 맨 위 오른쪽 줄 — 보기 전용 표시, (관리자) 팀 바꿔 보기, 해/달, 내 계정. */
import { useEffect, useRef, useState } from "react";
import { accountApi } from "../lib/account";
import { useAuth } from "../lib/auth";
import ChangePassword from "../pages/ChangePassword";
import ThemeToggle from "./ThemeToggle";

interface Props {
  /** 관리자 화면에서는 팀 바꿔 보기와 보기 전용 표시를 감춥니다 (업무 자료가 없는 곳) */
  admin?: boolean;
  onModal: (msg: string, sub?: string) => void;
}

export default function TopBar({ admin, onModal }: Props) {
  const { session, canEdit, isAdmin, setSession, logout } = useAuth();
  const user = session.user!;
  const [open, setOpen] = useState(false);
  const [changing, setChanging] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  // 바깥을 누르거나 Esc 를 누르면 계정 메뉴를 닫습니다
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const otherTeam = session.viewTeamId !== user.teamId;

  async function switchTeam(id: number) {
    try {
      setSession(await accountApi.viewTeam(id === user.teamId ? null : id));
    } catch (e) {
      onModal("팀을 바꾸지 못했습니다", e instanceof Error ? e.message : "");
    }
  }

  return (
    <div className="topbar">
      {!admin && !canEdit && (
        <span className="ro-chip" title={otherTeam
          ? "다른 팀 자료는 보기만 할 수 있습니다"
          : "등록 · 수정은 팀 담당자가 합니다"}>
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor"
               strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" />
          </svg>
          보기 전용
        </span>
      )}

      {!admin && isAdmin && (session.teams?.length ?? 0) > 1 && (
        <label className="team-switch">
          <span>보는 팀</span>
          <select value={session.viewTeamId} onChange={(e) => void switchTeam(Number(e.target.value))}>
            {session.teams!.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}{t.id === user.teamId ? " (우리 팀)" : ""}
              </option>
            ))}
          </select>
        </label>
      )}

      <ThemeToggle />

      <div className="me" ref={boxRef}>
        <button type="button" className="me-btn" aria-haspopup="menu" aria-expanded={open}
                onClick={() => setOpen(!open)}>
          <span className="me-av" aria-hidden="true">{user.name.slice(0, 1)}</span>
          <span className="me-tx">
            <span className="me-nm">{user.name}</span>
            <span className="me-sub">{user.teamName} · {user.roleLabel}</span>
          </span>
          <span className="me-caret" aria-hidden="true">▾</span>
        </button>
        {open && (
          <div className="me-menu" role="menu">
            <div className="me-id">아이디 {user.username}</div>
            <button type="button" role="menuitem"
                    onClick={() => { setOpen(false); setChanging(true); }}>비밀번호 변경</button>
            <button type="button" role="menuitem" onClick={logout}>로그아웃</button>
          </div>
        )}
      </div>

      {changing && (
        <ChangePassword
          username={user.username}
          onCancel={() => setChanging(false)}
          onDone={(s) => {
            setChanging(false);
            setSession(s);
            onModal("비밀번호를 바꿨습니다", "다른 PC 에 로그인해 둔 화면은 로그아웃됩니다.");
          }}
        />
      )}
    </div>
  );
}
