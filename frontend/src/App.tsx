import { useCallback, useEffect, useMemo, useState } from "react";
import { accountApi, type Session } from "./lib/account";
import { AuthProvider, UNAUTHORIZED_EVENT, type Auth } from "./lib/auth";
import ChangePassword from "./pages/ChangePassword";
import Login from "./pages/Login";
import Shell from "./pages/Shell";

const OUT: Session = { authenticated: false };

export default function App() {
  // null 은 '아직 확인 중' 입니다.
  const [session, setSession] = useState<Session | null>(null);

  useEffect(() => {
    let alive = true;
    // 새로고침해도 쿠키가 살아 있으면 다시 로그인하지 않아도 됩니다.
    accountApi
      .session()
      .then((info) => alive && setSession(info))
      .catch(() => alive && setSession(OUT));
    return () => {
      alive = false;
    };
  }, []);

  /* 쓰는 도중 로그인이 풀리면(시간이 지났거나, 관리자가 비밀번호를 초기화했거나,
     계정이 사용 중지됐거나) 로그인 화면으로 돌려보냅니다. */
  useEffect(() => {
    const onOut = () => setSession(OUT);
    window.addEventListener(UNAUTHORIZED_EVENT, onOut);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, onOut);
  }, []);

  const logout = useCallback(() => {
    accountApi.logout().finally(() => {
      // 주소에 남은 화면 표시(#/dash/…)를 지워, 다음 사람이 같은 화면으로 들어가지 않게 합니다.
      window.history.replaceState(null, "", window.location.pathname);
      setSession(OUT);
    });
  }, []);

  /* 로그인 화면(또는 첫 비밀번호 변경)을 거쳐 막 들어온 순간.
     관리자는 관리자 화면에서 시작합니다. 일반 계정에는 관리자 화면이 아예 없습니다.
     주소에 보던 화면이 남아 있으면(쓰다가 로그인이 풀려 다시 들어온 경우) 그대로 둡니다.
     새로고침은 이 길을 지나지 않으니 보던 화면에 그대로 있습니다. */
  const enter = useCallback((s: Session) => {
    const h = window.location.hash;
    if (s.authenticated && s.isAdmin && !s.mustChange && (h === "" || h === "#" || h === "#/")) {
      window.history.replaceState(null, "", "#/admin/users");
    }
    setSession(s);
  }, []);

  const auth = useMemo<Auth | null>(() => {
    if (!session?.authenticated) return null;
    return {
      session,
      canEdit: !!session.canEdit,
      isAdmin: !!session.isAdmin,
      setSession,
      logout,
    };
  }, [session, logout]);

  // 세션을 확인하는 아주 짧은 순간입니다.
  // 여기서 로그인 화면을 먼저 그리면, 이미 로그인한 사람에게도 로그인 화면이
  // 한 번 번쩍이고 사라집니다. 그래서 아무것도 그리지 않고 기다립니다.
  if (session === null) return <div style={{ minHeight: "100vh" }} />;

  if (!auth) return <Login onSuccess={enter} />;

  if (session.mustChange) {
    return (
      <ChangePassword forced username={session.user?.username ?? ""}
                      onDone={enter} onCancel={logout} />
    );
  }

  /* key 에 계정과 보고 있는 팀을 줍니다. 다른 계정으로 들어오거나 관리자가
     팀을 바꿔 보면 화면을 통째로 새로 그려, 앞사람 · 앞 팀의 자료가 남지 않게 합니다. */
  return (
    <AuthProvider value={auth}>
      <Shell key={`${session.user?.id}:${session.viewTeamId}`} />
    </AuthProvider>
  );
}
