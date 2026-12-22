/* 비밀번호 바꾸기.

   두 곳에서 씁니다.
     · forced  — 임시 비밀번호로 들어온 직후. 새 비밀번호를 정하기 전에는
                 다른 화면으로 갈 수 없습니다(서버도 막습니다).
     · 그 밖   — 오른쪽 위 내 이름 → [비밀번호 변경] 으로 여는 팝업. */
import { useState, type FormEvent } from "react";
import { accountApi, type Session } from "../lib/account";
import ThemeToggle from "../components/ThemeToggle";
import "../styles/login.css";

interface Props {
  forced?: boolean;
  username: string;
  onDone: (s: Session) => void;
  onCancel: () => void;       // forced 일 때는 로그아웃
}

export default function ChangePassword({ forced, username, onDone, onCancel }: Props) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!current || !next) return setError("비밀번호를 입력해 주세요.");
    if (next !== again) return setError("새 비밀번호를 두 번 똑같이 입력해 주세요.");
    setBusy(true);
    setError("");
    try {
      onDone(await accountApi.changePassword(current, next));
    } catch (err) {
      setError(err instanceof Error ? err.message : "바꾸지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  const form = (
    <form className={forced ? "card" : "modal form"} style={forced ? undefined : { maxWidth: 440 }}
          onSubmit={submit}>
      {!forced && <h3>비밀번호 변경</h3>}
      {/* 비밀번호 관리 프로그램이 어느 계정의 것인지 알 수 있게 아이디를 함께 둡니다 */}
      <input type="text" name="username" value={username} autoComplete="username"
             readOnly hidden />
      <div className="f" style={{ marginTop: forced ? 0 : 14 }}>
        <label htmlFor="pwCur">{forced ? "임시 비밀번호" : "지금 비밀번호"}</label>
        <input id="pwCur" type="password" autoFocus value={current}
               autoComplete="current-password"
               onChange={(e) => setCurrent(e.target.value)} />
      </div>
      <div className="f" style={{ marginTop: 14 }}>
        <label htmlFor="pwNew">새 비밀번호</label>
        <input id="pwNew" type="password" value={next} autoComplete="new-password"
               onChange={(e) => setNext(e.target.value)} />
      </div>
      <div className="f" style={{ marginTop: 14 }}>
        <label htmlFor="pwAgain">새 비밀번호 한 번 더</label>
        <input id="pwAgain" type="password" value={again} autoComplete="new-password"
               onChange={(e) => setAgain(e.target.value)} />
      </div>

      <div className={"form-err" + (error ? " on" : "")} role="alert">{error}</div>

      {forced ? (
        <button type="submit" className="btn-primary" disabled={busy}>
          {busy ? "저장 중…" : "새 비밀번호 등록"}
        </button>
      ) : (
        <div className="acts">
          <button type="button" className="no" onClick={onCancel}>취소</button>
          <button type="submit" className="ok" disabled={busy}>{busy ? "저장 중…" : "변경"}</button>
        </div>
      )}
    </form>
  );

  if (!forced) {
    return <div className="scrim on" role="dialog" aria-modal="true">{form}</div>;
  }

  return (
    <div className="login-wrap">
      <div className="login-top"><ThemeToggle /></div>
      <div className="login-box">
        <h1 className="login-title">새 비밀번호 등록</h1>
        <div className="login-sub">
          임시 비밀번호로 들어오셨습니다.<br />앞으로 쓸 비밀번호를 정해 주세요.
        </div>
        {form}
        <div className="login-foot">
          <button type="button" onClick={onCancel}>다른 계정으로 로그인</button>
        </div>
      </div>
    </div>
  );
}
