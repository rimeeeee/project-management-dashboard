/* 지금 로그인한 사람 — 화면 어디서나 useAuth() 로 꺼내 씁니다.

   화면에서 버튼을 숨기는 것은 편의일 뿐입니다. 권한은 서버가 다시 확인합니다
   (backend/app/core/security.py). */
import { createContext, useContext } from "react";
import type { Session } from "./account";

export interface Auth {
  session: Session;
  canEdit: boolean;
  isAdmin: boolean;
  /** 서버에서 받은 새 로그인 상태로 바꿉니다 (비밀번호 변경 뒤 등) */
  setSession: (s: Session) => void;
  logout: () => void;
}

const Ctx = createContext<Auth | null>(null);

export const AuthProvider = Ctx.Provider;

export function useAuth(): Auth {
  const v = useContext(Ctx);
  if (!v) throw new Error("AuthProvider 안에서만 쓸 수 있습니다.");
  return v;
}

/* 쓰는 도중 로그인이 풀린 경우(시간이 지났거나, 관리자가 비밀번호를 초기화했거나).
   api.ts 가 401 을 받으면 이 신호를 보내고, App 이 로그인 화면으로 돌려보냅니다. */
export const UNAUTHORIZED_EVENT = "bizdash:unauthorized";
