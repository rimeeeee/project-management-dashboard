import { useEffect, useRef, useState, type FormEvent } from "react";
import { ApiError } from "../lib/api";
import { accountApi, type Session } from "../lib/account";
import ThemeToggle from "../components/ThemeToggle";
import "../styles/login.css";

interface Props {
  onSuccess: (s: Session) => void;
}

export default function Login({ onSuccess }: Props) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const idRef = useRef<HTMLInputElement>(null);
  const pwRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    idRef.current?.focus();
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;

    if (!username.trim()) {
      setError("아이디를 입력해 주세요.");
      idRef.current?.focus();
      return;
    }
    if (!password) {
      setError("비밀번호를 입력해 주세요.");
      pwRef.current?.focus();
      return;
    }

    setBusy(true);
    setError("");
    try {
      onSuccess(await accountApi.login(username, password, remember));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "로그인하지 못했습니다.");
      setPassword("");
      pwRef.current?.focus();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-wrap">
      <div className="login-top"><ThemeToggle /></div>

      <div className="login-box">
        {/* 로고는 그림이라 화면 낭독기에는 아래 제목만 읽히면 됩니다 */}
        <img className="login-logo" src="/brand/logo.svg" alt="" />
        <h1 className="login-title">사업관리 대시보드</h1>
        <div className="login-sub">아이디와 비밀번호를 입력해 주세요.</div>

        <form className="card" onSubmit={submit} autoComplete="on">
          <div className="f">
            <label htmlFor="uid">아이디</label>
            <input
              id="uid"
              ref={idRef}
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
            />
          </div>

          <div className="f" style={{ marginTop: 14 }}>
            <label htmlFor="pw">비밀번호</label>
            <input
              id="pw"
              ref={pwRef}
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              spellCheck={false}
            />
          </div>

          <label className="login-remember">
            <input
              type="checkbox"
              checked={remember}
              onChange={(e) => setRemember(e.target.checked)}
            />
            이 브라우저에서 로그인 유지
          </label>

          <div className={"form-err" + (error ? " on" : "")} role="alert">
            {error}
          </div>

          <button type="submit" className="btn-primary" disabled={busy}>
            {busy ? "확인 중…" : "로그인"}
          </button>
        </form>

        <div className="login-foot">
          계정이 없거나 비밀번호를 잊었다면 <b>관리자</b>에게 문의해 주세요.
        </div>
      </div>
    </div>
  );
}
