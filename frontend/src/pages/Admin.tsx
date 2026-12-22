/* 관리자 화면 — 계정 관리 · 팀 관리.

   계정은 여기서만 만듭니다. 비밀번호는 관리자가 정하지 않습니다 — 서버가 임시
   비밀번호를 만들어 한 번만 보여 주고, 본인이 처음 들어와 새 비밀번호를 정합니다. */
import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  adminApi, ROLE_LABEL, shortTime,
  type AdminOverview, type AdminTeam, type AdminUser, type Role,
} from "../lib/account";
import { useAuth } from "../lib/auth";

interface Props {
  tab: "users" | "teams";
  onModal: (msg: string, sub?: string, onOk?: () => void, danger?: boolean) => void;
}

const STATE_LABEL: Record<AdminUser["state"], string> = {
  ok: "사용 중",
  temp: "임시 비밀번호",
  locked: "잠김",
  off: "사용 중지",
};

const ROLE_HELP: Record<Role, string> = {
  member: "우리 팀 자료를 보기만 합니다",
  manager: "우리 팀 자료를 등록 · 수정 · 삭제합니다",
  admin: "담당자 권한 + 계정 · 팀 관리, 다른 팀 자료 보기",
};

const ROLES: Role[] = ["member", "manager", "admin"];

interface UserDraft {
  id: number | null;          // null 이면 새 계정
  username: string;
  name: string;
  role: Role;
  teamId: number;
  active: boolean;
}

export default function Admin({ tab, onModal }: Props) {
  const { session } = useAuth();
  const myId = session.user!.id;
  const [data, setData] = useState<AdminOverview | null>(null);
  const [error, setError] = useState("");
  const [teamFilter, setTeamFilter] = useState(0);
  const [draft, setDraft] = useState<UserDraft | null>(null);
  const [draftErr, setDraftErr] = useState("");
  const [busy, setBusy] = useState(false);
  // 방금 받은 임시 비밀번호. 닫으면 다시 볼 수 없습니다.
  const [temp, setTemp] = useState<{ username: string; password: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [teamDraft, setTeamDraft] = useState<{ id: number | null; name: string } | null>(null);

  const apply = useCallback((o: AdminOverview) => {
    setData({ teams: o.teams, users: o.users });
    if (o.tempPassword && o.username) {
      setCopied(false);
      setTemp({ username: o.username, password: o.tempPassword });
    }
  }, []);

  useEffect(() => {
    adminApi.overview().then(apply)
      .catch((e) => setError(e instanceof Error ? e.message : "불러오지 못했습니다."));
  }, [apply]);

  const fail = (e: unknown, what: string) =>
    onModal(what, e instanceof Error ? e.message : "");

  // ---------------------------------------------------------------- 계정
  async function saveUser(e: FormEvent) {
    e.preventDefault();
    if (!draft || busy) return;
    setBusy(true);
    setDraftErr("");
    try {
      const { id, username, name, role, teamId, active } = draft;
      apply(id === null
        ? await adminApi.createUser({ username, name, role, teamId })
        : await adminApi.updateUser(id, { name, role, teamId, active }));
      setDraft(null);
    } catch (ex) {
      setDraftErr(ex instanceof Error ? ex.message : "저장하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  function resetPassword(u: AdminUser) {
    onModal(
      `${u.name} 님의 비밀번호를 초기화할까요?`,
      "임시 비밀번호가 새로 만들어지고, 지금 비밀번호는 더 쓸 수 없게 됩니다. 잠겨 있었다면 함께 풀립니다.",
      () => {
        setDraft(null);
        adminApi.resetPassword(u.id).then(apply).catch((e) => fail(e, "초기화하지 못했습니다"));
      },
    );
  }

  function removeUser(u: AdminUser) {
    onModal(
      `${u.name} (${u.username}) 계정을 지울까요?`,
      "지우면 되돌릴 수 없습니다. 잠깐 못 쓰게 하려면 지우지 말고 [사용 중지] 로 바꿔 주세요.",
      () => {
        setDraft(null);
        adminApi.deleteUser(u.id).then(apply).catch((e) => fail(e, "지우지 못했습니다"));
      },
      true,
    );
  }

  // ---------------------------------------------------------------- 팀
  async function saveTeam(e: FormEvent) {
    e.preventDefault();
    if (!teamDraft || busy) return;
    setBusy(true);
    setDraftErr("");
    try {
      apply(teamDraft.id === null
        ? await adminApi.createTeam(teamDraft.name)
        : await adminApi.renameTeam(teamDraft.id, teamDraft.name));
      setTeamDraft(null);
    } catch (ex) {
      setDraftErr(ex instanceof Error ? ex.message : "저장하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  function removeTeam(t: AdminTeam) {
    onModal(`'${t.name}' 팀을 지울까요?`, "계정과 사업이 없는 팀만 지울 수 있습니다.", () => {
      adminApi.deleteTeam(t.id).then(apply).catch((e) => fail(e, "지우지 못했습니다"));
    }, true);
  }

  if (error) return <section className="view on"><div className="form-err on">{error}</div></section>;
  if (!data) return <section className="view on"><div className="empty">불러오는 중입니다.</div></section>;

  const users = teamFilter ? data.users.filter((u) => u.teamId === teamFilter) : data.users;
  const editing = draft && draft.id !== null ? data.users.find((u) => u.id === draft.id) : undefined;

  return (
    <section className="view on">
      {tab === "users" && (
        <>
          <div className="adm-head">
            <div>
              <h1 className="page-title">계정 관리</h1>
            </div>
            <div className="adm-tools">
              <select aria-label="팀으로 거르기" value={teamFilter}
                      onChange={(e) => setTeamFilter(Number(e.target.value))}>
                <option value={0}>전체 팀</option>
                {data.teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
              <button type="button" className="btn-solid"
                      onClick={() => {
                        setDraftErr("");
                        setDraft({
                          id: null, username: "", name: "", role: "member",
                          teamId: teamFilter || data.teams[0]?.id || 0, active: true,
                        });
                      }}>+ 계정 추가</button>
            </div>
          </div>

          <div className="card">
            <div className="tbl-wrap">
              <table className="adm-table">
                <thead>
                  <tr>
                    <th scope="col">이름 · 아이디</th>
                    <th scope="col">팀</th>
                    <th scope="col">권한</th>
                    <th scope="col">상태</th>
                    <th scope="col">최근 로그인</th>
                    <th scope="col" className="r">관리</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map((u) => (
                    <tr key={u.id} className={u.active ? "" : "off"}>
                      <th scope="row">
                        <div className="adm-nm">{u.name}{u.id === myId && <span className="adm-me">나</span>}</div>
                        <div className="adm-id">{u.username}</div>
                      </th>
                      <td>{u.teamName}</td>
                      <td><span className={"role-chip " + u.role}>{u.roleLabel}</span></td>
                      <td><span className={"state " + u.state}>{STATE_LABEL[u.state]}</span></td>
                      <td className="dim">{u.lastLoginAt ? shortTime(u.lastLoginAt) : "아직 없음"}</td>
                      <td className="r">
                        {u.state === "locked" && (
                          <button type="button" className="mini-btn go"
                                  onClick={() => resetPassword(u)}>잠금 풀기</button>
                        )}
                        <button type="button" className="mini-btn"
                                onClick={() => {
                                  setDraftErr("");
                                  setDraft({
                                    id: u.id, username: u.username, name: u.name,
                                    role: u.role, teamId: u.teamId, active: u.active,
                                  });
                                }}>수정</button>
                      </td>
                    </tr>
                  ))}
                  {users.length === 0 && (
                    <tr><td colSpan={6}><div className="empty">이 팀에는 아직 계정이 없습니다.</div></td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="card adm-roles">
            <h2>권한별로 할 수 있는 일</h2>
            <ul>
              {ROLES.map((r) => (
                <li key={r}><span className={"role-chip " + r}>{ROLE_LABEL[r]}</span>{ROLE_HELP[r]}</li>
              ))}
            </ul>
          </div>
        </>
      )}

      {tab === "teams" && (
        <>
          <div className="adm-head">
            <div>
              <h1 className="page-title">팀 관리</h1>
            </div>
            <div className="adm-tools">
              <button type="button" className="btn-solid"
                      onClick={() => { setDraftErr(""); setTeamDraft({ id: null, name: "" }); }}>
                + 팀 추가
              </button>
            </div>
          </div>
          <div className="card">
            <div className="tbl-wrap">
              <table className="adm-table">
                <thead>
                  <tr>
                    <th scope="col">팀</th>
                    <th scope="col">계정</th>
                    <th scope="col">사업</th>
                    <th scope="col" className="r">관리</th>
                  </tr>
                </thead>
                <tbody>
                  {data.teams.map((t) => (
                    <tr key={t.id}>
                      <th scope="row"><div className="adm-nm">{t.name}</div></th>
                      <td>{t.users}명</td>
                      <td>{t.projects}건</td>
                      <td className="r">
                        <button type="button" className="mini-btn"
                                onClick={() => { setDraftErr(""); setTeamDraft({ id: t.id, name: t.name }); }}>
                          이름 변경
                        </button>
                        <button type="button" className="mini-btn danger"
                                disabled={t.users > 0 || t.projects > 0}
                                title={t.users > 0 || t.projects > 0
                                  ? "계정이나 사업이 남아 있는 팀은 지울 수 없습니다" : undefined}
                                onClick={() => removeTeam(t)}>삭제</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* ------------------------------------------------ 계정 추가 · 수정 */}
      {draft && (
        <div className="scrim on" role="dialog" aria-modal="true">
          <form className="modal form" style={{ maxWidth: 520 }} onSubmit={saveUser}>
            <h3>{draft.id === null ? "계정 추가" : `계정 수정 — ${draft.username}`}</h3>
            <p className="sub-line">
              {draft.id === null
                ? "저장하면 임시 비밀번호가 만들어집니다. 본인에게 전해 주세요."
                : "아이디는 바꿀 수 없습니다."}
            </p>

            <div className="f-grid">
              {draft.id === null && (
                <div className="f">
                  <label htmlFor="admUid">아이디</label>
                  <input id="admUid" autoFocus value={draft.username} spellCheck={false}
                         autoCapitalize="none" autoComplete="off"
                         onChange={(e) => setDraft({ ...draft, username: e.target.value })} />
                  <span className="help">영문 소문자 · 숫자 3자 이상</span>
                </div>
              )}
              <div className="f">
                <label htmlFor="admName">이름</label>
                <input id="admName" value={draft.name} autoComplete="off"
                       onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
              </div>
              <div className="f">
                <label htmlFor="admTeam">팀</label>
                <select id="admTeam" value={draft.teamId}
                        onChange={(e) => setDraft({ ...draft, teamId: Number(e.target.value) })}>
                  {data.teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
              </div>
            </div>

            <div className="f" style={{ marginTop: 14 }}>
              <span className="lbl" id="admRoleLbl">권한</span>
              <div className="seg-pick" role="radiogroup" aria-labelledby="admRoleLbl">
                {ROLES.map((r) => (
                  <button key={r} type="button" role="radio" aria-checked={draft.role === r}
                          className={draft.role === r ? "on" : ""}
                          onClick={() => setDraft({ ...draft, role: r })}>{ROLE_LABEL[r]}</button>
                ))}
              </div>
              <span className="help">{ROLE_HELP[draft.role]}</span>
            </div>

            {draft.id !== null && (
              <label className="adm-check">
                <input type="checkbox" checked={!draft.active}
                       onChange={(e) => setDraft({ ...draft, active: !e.target.checked })} />
                사용 중지 (로그인할 수 없게 합니다. 계정과 기록은 남습니다)
              </label>
            )}

            <div className={"form-err" + (draftErr ? " on" : "")} role="alert">{draftErr}</div>

            {editing && (
              <div className="adm-extra">
                <button type="button" className="mini-btn" onClick={() => resetPassword(editing)}>
                  비밀번호 초기화
                </button>
                {editing.id !== myId && (
                  <button type="button" className="mini-btn danger" onClick={() => removeUser(editing)}>
                    계정 삭제
                  </button>
                )}
              </div>
            )}

            <div className="acts">
              <button type="button" className="no" onClick={() => setDraft(null)}>취소</button>
              <button type="submit" className="ok" disabled={busy}>{busy ? "저장 중…" : "저장"}</button>
            </div>
          </form>
        </div>
      )}

      {/* ------------------------------------------------ 팀 추가 · 이름 변경 */}
      {teamDraft && (
        <div className="scrim on" role="dialog" aria-modal="true">
          <form className="modal form" style={{ maxWidth: 440 }} onSubmit={saveTeam}>
            <h3>{teamDraft.id === null ? "팀 추가" : "팀 이름 변경"}</h3>
            <div className="f" style={{ marginTop: 14 }}>
              <label htmlFor="admTeamName">팀 이름</label>
              <input id="admTeamName" autoFocus value={teamDraft.name} autoComplete="off"
                     onChange={(e) => setTeamDraft({ ...teamDraft, name: e.target.value })} />
            </div>
            <div className={"form-err" + (draftErr ? " on" : "")} role="alert">{draftErr}</div>
            <div className="acts">
              <button type="button" className="no" onClick={() => setTeamDraft(null)}>취소</button>
              <button type="submit" className="ok" disabled={busy}>{busy ? "저장 중…" : "저장"}</button>
            </div>
          </form>
        </div>
      )}

      {/* ------------------------------------------------ 임시 비밀번호 (한 번만) */}
      {temp && (
        <div className="scrim on" role="dialog" aria-modal="true">
          <div className="modal form" style={{ maxWidth: 460 }}>
            <h3>임시 비밀번호</h3>
            <p className="sub-line">
              이 창을 닫으면 다시 볼 수 없습니다. 본인에게 직접 전해 주세요.
              처음 로그인하면 새 비밀번호를 정하게 됩니다.
            </p>
            <dl className="temp-box">
              <dt>아이디</dt><dd>{temp.username}</dd>
              <dt>임시 비밀번호</dt><dd className="pw">{temp.password}</dd>
            </dl>
            <div className="acts">
              <button type="button" className="no"
                      onClick={() => {
                        navigator.clipboard?.writeText(temp.password)
                          .then(() => setCopied(true)).catch(() => {});
                      }}>{copied ? "복사했습니다" : "비밀번호 복사"}</button>
              <button type="button" className="ok" autoFocus onClick={() => setTemp(null)}>전달했습니다</button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
