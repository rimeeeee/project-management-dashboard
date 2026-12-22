/* 고객 지원 — 공지사항 · Release Note · 버그&개선요청.

   같은 화면을 두 곳에서 씁니다.
     · 보통 메뉴 (manage 없음) — 공지와 릴리즈 노트를 읽고, 요청을 올리고 답을 봅니다
     · 관리자 화면 (manage)    — 공지와 릴리즈 노트를 올리고, 요청에 답합니다 */
import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  shortDate, shortTime, supportApi,
  type PostKind, type SupportPost, type Ticket, type TicketKind, type TicketStatus,
} from "../lib/account";

interface Props {
  kind: "notices" | "releases" | "tickets";
  manage?: boolean;
  onModal: (msg: string, sub?: string, onOk?: () => void, danger?: boolean) => void;
  /** 요청 수가 바뀌었을 때 — 메뉴 옆 숫자를 다시 셉니다 */
  onTicketsChanged: () => void;
}

const STATUS_LABEL: Record<TicketStatus, string> = { open: "접수", doing: "처리 중", done: "완료" };
const KIND_LABEL: Record<TicketKind, string> = { bug: "버그", idea: "개선요청" };

export default function Support({ kind, manage, onModal, onTicketsChanged }: Props) {
  if (kind === "tickets") {
    return <Tickets manage={manage} onModal={onModal} onChanged={onTicketsChanged} />;
  }
  return <Posts kind={kind === "notices" ? "notice" : "release"} manage={manage} onModal={onModal} />;
}

// ====================================================================== 공지 · 릴리즈 노트
interface PostDraft {
  id: number | null;
  title: string;
  body: string;
  version: string;
  pinned: boolean;
}

function Posts({ kind, manage, onModal }: { kind: PostKind; manage?: boolean; onModal: Props["onModal"] }) {
  const [list, setList] = useState<SupportPost[] | null>(null);
  const [error, setError] = useState("");
  const [openId, setOpenId] = useState<number | null>(null);
  const [draft, setDraft] = useState<PostDraft | null>(null);
  const [draftErr, setDraftErr] = useState("");
  const [busy, setBusy] = useState(false);
  const isNotice = kind === "notice";
  const title = isNotice ? "공지사항" : "Release Note";

  const load = useCallback(async () => {
    try {
      const rows = await supportApi.posts(kind);
      setList(rows);
      // 맨 위 글은 펼쳐 둡니다. 눌러야만 보이면 새 공지를 놓치기 쉽습니다.
      setOpenId((cur) => cur ?? rows[0]?.id ?? null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "불러오지 못했습니다.");
    }
  }, [kind]);

  useEffect(() => { void load(); }, [load]);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!draft || busy) return;
    setBusy(true);
    setDraftErr("");
    try {
      const body = { kind, title: draft.title, body: draft.body, version: draft.version, pinned: draft.pinned };
      const saved = draft.id === null
        ? await supportApi.createPost(body)
        : await supportApi.updatePost(draft.id, body);
      setDraft(null);
      setOpenId(saved.id);
      await load();
    } catch (ex) {
      setDraftErr(ex instanceof Error ? ex.message : "저장하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  function remove(p: SupportPost) {
    onModal("이 글을 지울까요?", p.title, () => {
      supportApi.deletePost(p.id).then(load)
        .catch((e) => onModal("지우지 못했습니다", e instanceof Error ? e.message : ""));
    }, true);
  }

  return (
    <section className="view on">
      <div className="adm-head">
        <div>
          <h1 className="page-title">{title}</h1>
        </div>
        {manage && (
          <div className="adm-tools">
            <button type="button" className="btn-solid"
                    onClick={() => { setDraftErr(""); setDraft({ id: null, title: "", body: "", version: "", pinned: false }); }}>
              + {isNotice ? "공지 올리기" : "릴리즈 노트 올리기"}
            </button>
          </div>
        )}
      </div>

      {error && <div className="form-err on">{error}</div>}
      {list && list.length === 0 && (
        <div className="card"><div className="empty">
          {manage
            ? `아직 올린 글이 없습니다. [+ ${isNotice ? "공지 올리기" : "릴리즈 노트 올리기"}]로 첫 글을 올려 보세요.`
            : isNotice ? "아직 올라온 공지가 없습니다." : "아직 올라온 릴리즈 노트가 없습니다."}
        </div></div>
      )}

      <div className="post-list">
        {list?.map((p) => {
          const open = openId === p.id;
          return (
            <article key={p.id} className={"card post" + (open ? " open" : "")}>
              <button type="button" className="post-head" aria-expanded={open}
                      onClick={() => setOpenId(open ? null : p.id)}>
                {p.pinned && <span className="tag pin">고정</span>}
                {p.version && <span className="tag ver">{p.version}</span>}
                <span className="post-title">{p.title}</span>
                <span className="post-date">{shortDate(p.createdAt)}</span>
                <span className="post-chev" aria-hidden="true">{open ? "▴" : "▾"}</span>
              </button>
              {open && (
                <div className="post-body">
                  <div className="prose">{p.body}</div>
                  <div className="post-foot">
                    <span>{p.author}</span>
                    {manage && (
                      <span className="post-acts">
                        <button type="button" className="mini-btn"
                                onClick={() => { setDraftErr(""); setDraft({ id: p.id, title: p.title, body: p.body, version: p.version, pinned: p.pinned }); }}>
                          수정
                        </button>
                        <button type="button" className="mini-btn danger" onClick={() => remove(p)}>삭제</button>
                      </span>
                    )}
                  </div>
                </div>
              )}
            </article>
          );
        })}
      </div>

      {draft && (
        <div className="scrim on" role="dialog" aria-modal="true">
          <form className="modal form" onSubmit={save}>
            <h3>{draft.id === null ? `${title} 올리기` : `${title} 수정`}</h3>
            <div className="f-grid" style={{ marginTop: 14 }}>
              <div className="f" style={isNotice ? { gridColumn: "1 / -1" } : undefined}>
                <label htmlFor="postTitle">제목</label>
                <input id="postTitle" autoFocus value={draft.title} maxLength={200}
                       onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
              </div>
              {!isNotice && (
                <div className="f">
                  <label htmlFor="postVer">버전</label>
                  <input id="postVer" value={draft.version} maxLength={30} placeholder="0.8.0"
                         onChange={(e) => setDraft({ ...draft, version: e.target.value })} />
                </div>
              )}
            </div>
            <div className="f" style={{ marginTop: 14 }}>
              <label htmlFor="postBody">내용</label>
              <textarea id="postBody" className="plain" value={draft.body}
                        onChange={(e) => setDraft({ ...draft, body: e.target.value })} />
            </div>
            {isNotice && (
              <label className="adm-check">
                <input type="checkbox" checked={draft.pinned}
                       onChange={(e) => setDraft({ ...draft, pinned: e.target.checked })} />
                맨 위에 고정
              </label>
            )}
            <div className={"form-err" + (draftErr ? " on" : "")} role="alert">{draftErr}</div>
            <div className="acts">
              <button type="button" className="no" onClick={() => setDraft(null)}>취소</button>
              <button type="submit" className="ok" disabled={busy}>{busy ? "저장 중…" : "저장"}</button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}

// ====================================================================== 버그&개선요청
interface TicketDraft {
  id: number | null;
  kind: TicketKind;
  title: string;
  body: string;
}

function Tickets({ manage, onModal, onChanged }: {
  manage?: boolean; onModal: Props["onModal"]; onChanged: () => void;
}) {
  const [list, setList] = useState<Ticket[] | null>(null);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<"all" | TicketStatus>("all");
  const [openId, setOpenId] = useState<number | null>(null);
  const [draft, setDraft] = useState<TicketDraft | null>(null);
  const [draftErr, setDraftErr] = useState("");
  const [busy, setBusy] = useState(false);
  // 관리자가 쓰는 중인 답 (요청 번호 → 글)
  const [answers, setAnswers] = useState<Record<number, string>>({});

  const load = useCallback(async () => {
    try {
      setList(await supportApi.tickets());
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : "불러오지 못했습니다.");
    }
  }, [onChanged]);

  useEffect(() => { void load(); }, [load]);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!draft || busy) return;
    setBusy(true);
    setDraftErr("");
    try {
      const body = { kind: draft.kind, title: draft.title, body: draft.body };
      const saved = draft.id === null
        ? await supportApi.createTicket(body)
        : await supportApi.updateTicket(draft.id, body);
      setDraft(null);
      setOpenId(saved.id);
      await load();
      if (draft.id === null) onModal("요청을 올렸습니다", "관리자가 확인하고 답을 남깁니다. 이 화면에서 볼 수 있습니다.");
    } catch (ex) {
      setDraftErr(ex instanceof Error ? ex.message : "저장하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  function remove(t: Ticket) {
    onModal("이 요청을 지울까요?", t.title, () => {
      supportApi.deleteTicket(t.id).then(load)
        .catch((e) => onModal("지우지 못했습니다", e instanceof Error ? e.message : ""));
    }, true);
  }

  async function answer(t: Ticket, status: TicketStatus) {
    try {
      await supportApi.answer(t.id, answers[t.id] ?? t.answer, status);
      setAnswers((a) => { const n = { ...a }; delete n[t.id]; return n; });
      await load();
    } catch (e) {
      onModal("저장하지 못했습니다", e instanceof Error ? e.message : "");
    }
  }

  const counts = { all: list?.length ?? 0, open: 0, doing: 0, done: 0 };
  list?.forEach((t) => { counts[t.status] += 1; });
  const shown = list?.filter((t) => filter === "all" || t.status === filter);

  return (
    <section className="view on">
      <div className="adm-head">
        <div>
          <h1 className="page-title">버그&개선요청</h1>
        </div>
        {!manage && (
          <div className="adm-tools">
            <button type="button" className="btn-solid"
                    onClick={() => { setDraftErr(""); setDraft({ id: null, kind: "bug", title: "", body: "" }); }}>
              + 요청 올리기
            </button>
          </div>
        )}
      </div>

      <div className="tabs tk-tabs" role="tablist">
        {(["all", "open", "doing", "done"] as const).map((k) => (
          <button key={k} type="button" role="tab" aria-selected={filter === k}
                  className={"tab" + (filter === k ? " on" : "")} onClick={() => setFilter(k)}>
            {k === "all" ? "전체" : STATUS_LABEL[k]} {counts[k]}
          </button>
        ))}
      </div>

      {error && <div className="form-err on">{error}</div>}
      {shown && shown.length === 0 && (
        <div className="card"><div className="empty">
          {list?.length ? "이 상태의 요청이 없습니다." : manage ? "아직 올라온 요청이 없습니다." : "아직 올린 요청이 없습니다. 불편한 점이나 바라는 점을 [+ 요청 올리기]로 알려 주세요."}
        </div></div>
      )}

      <div className="post-list">
        {shown?.map((t) => {
          const open = openId === t.id;
          const text = answers[t.id] ?? t.answer;
          return (
            <article key={t.id} className={"card post" + (open ? " open" : "")}>
              <button type="button" className="post-head" aria-expanded={open}
                      onClick={() => setOpenId(open ? null : t.id)}>
                <span className={"tag st-" + t.status}>{STATUS_LABEL[t.status]}</span>
                <span className={"tag " + t.kind}>{KIND_LABEL[t.kind]}</span>
                <span className="post-title">{t.title}</span>
                <span className="post-date">
                  {manage ? `${t.team} ${t.author} · ` : ""}{shortDate(t.createdAt)}
                </span>
                <span className="post-chev" aria-hidden="true">{open ? "▴" : "▾"}</span>
              </button>
              {open && (
                <div className="post-body">
                  <div className="prose">{t.body}</div>

                  {!manage && t.answer && (
                    <div className="answer">
                      <div className="answer-by">관리자 답변 · {t.answeredBy} · {shortTime(t.answeredAt)}</div>
                      <div className="prose">{t.answer}</div>
                    </div>
                  )}
                  {!manage && !t.answer && <div className="answer wait">아직 답변이 없습니다.</div>}

                  {manage && (
                    <div className="answer">
                      <label className="answer-by" htmlFor={`ans${t.id}`}>
                        답변{t.answeredBy ? ` · ${t.answeredBy} · ${shortTime(t.answeredAt)}` : ""}
                      </label>
                      <textarea id={`ans${t.id}`} className="plain" value={text}
                                placeholder="올린 분에게 보일 답을 적어 주세요."
                                onChange={(e) => setAnswers({ ...answers, [t.id]: e.target.value })} />
                      <div className="post-acts">
                        <button type="button" className="mini-btn" onClick={() => void answer(t, "doing")}>
                          처리 중으로 저장
                        </button>
                        <button type="button" className="mini-btn go" onClick={() => void answer(t, "done")}>
                          완료로 저장
                        </button>
                        {t.status !== "open" && (
                          <button type="button" className="mini-btn" onClick={() => void answer(t, "open")}>
                            접수로 되돌리기
                          </button>
                        )}
                        <button type="button" className="mini-btn danger" onClick={() => remove(t)}>삭제</button>
                      </div>
                    </div>
                  )}

                  {!manage && t.canChange && (
                    <div className="post-foot">
                      <span>답변이 달리기 전에는 고치거나 거둘 수 있습니다.</span>
                      <span className="post-acts">
                        <button type="button" className="mini-btn"
                                onClick={() => { setDraftErr(""); setDraft({ id: t.id, kind: t.kind, title: t.title, body: t.body }); }}>
                          수정
                        </button>
                        <button type="button" className="mini-btn danger" onClick={() => remove(t)}>삭제</button>
                      </span>
                    </div>
                  )}
                </div>
              )}
            </article>
          );
        })}
      </div>

      {draft && (
        <div className="scrim on" role="dialog" aria-modal="true">
          <form className="modal form" onSubmit={save}>
            <h3>{draft.id === null ? "요청 올리기" : "요청 수정"}</h3>
            <div className="f" style={{ marginTop: 14 }}>
              <span className="lbl" id="tkKindLbl">종류</span>
              <div className="seg-pick" role="radiogroup" aria-labelledby="tkKindLbl">
                {(["bug", "idea"] as const).map((k) => (
                  <button key={k} type="button" role="radio" aria-checked={draft.kind === k}
                          className={draft.kind === k ? "on" : ""}
                          onClick={() => setDraft({ ...draft, kind: k })}>
                    {k === "bug" ? "버그 (잘못 동작함)" : "개선요청 (이랬으면 좋겠음)"}
                  </button>
                ))}
              </div>
            </div>
            <div className="f" style={{ marginTop: 14 }}>
              <label htmlFor="tkTitle">제목</label>
              <input id="tkTitle" autoFocus value={draft.title} maxLength={200}
                     onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
            </div>
            <div className="f" style={{ marginTop: 14 }}>
              <label htmlFor="tkBody">내용</label>
              <textarea id="tkBody" className="plain" value={draft.body}
                        placeholder={draft.kind === "bug"
                          ? "어느 화면에서, 무엇을 했더니, 어떻게 됐는지 적어 주세요."
                          : "어떤 점이 불편한지, 어떻게 바뀌면 좋을지 적어 주세요."}
                        onChange={(e) => setDraft({ ...draft, body: e.target.value })} />
            </div>
            <div className={"form-err" + (draftErr ? " on" : "")} role="alert">{draftErr}</div>
            <div className="acts">
              <button type="button" className="no" onClick={() => setDraft(null)}>취소</button>
              <button type="submit" className="ok" disabled={busy}>{busy ? "올리는 중…" : "올리기"}</button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}
