/* 계정 · 관리자 · 고객 지원 — 서버와 주고받는 모양과 호출. */
import { request } from "./api";

export type Role = "member" | "manager" | "admin";

export const ROLE_LABEL: Record<Role, string> = {
  member: "팀원",
  manager: "담당자",
  admin: "관리자",
};

export interface TeamRef {
  id: number;
  name: string;
}

export interface Session {
  authenticated: boolean;
  user?: {
    id: number;
    username: string;
    name: string;
    role: Role;
    roleLabel: string;
    teamId: number;
    teamName: string;
  };
  /** 지금 보고 있는 팀. 관리자는 다른 팀으로 바꿔 볼 수 있습니다. */
  viewTeamId?: number;
  viewTeamName?: string;
  /** 등록 · 수정 · 삭제를 할 수 있는지 (담당자 · 관리자, 그리고 자기 팀을 볼 때) */
  canEdit?: boolean;
  isAdmin?: boolean;
  /** 임시 비밀번호 상태 — 새 비밀번호부터 정해야 합니다 */
  mustChange?: boolean;
  /** 관리자에게만 옵니다. 팀 바꿔 보기에 씁니다. */
  teams?: TeamRef[];
}

const post = (body?: unknown): RequestInit => ({
  method: "POST",
  body: body === undefined ? undefined : JSON.stringify(body),
});

export const accountApi = {
  session: () => request<Session>("/api/auth/session"),
  login: (username: string, password: string, remember: boolean) =>
    request<Session>("/api/auth/login", post({ username, password, remember })),
  logout: () => request<Session>("/api/auth/logout", post()),
  changePassword: (current: string, next: string) =>
    request<Session>("/api/auth/password", post({ current, new: next })),
  viewTeam: (teamId: number | null) =>
    request<Session>("/api/auth/view-team", post({ teamId })),
};

// ---------------------------------------------------------------- 관리자
export interface AdminTeam extends TeamRef {
  users: number;
  projects: number;
}

export interface AdminUser {
  id: number;
  username: string;
  name: string;
  role: Role;
  roleLabel: string;
  teamId: number;
  teamName: string;
  active: boolean;
  /** ok 사용 중 · temp 임시 비밀번호 · locked 잠김 · off 사용 중지 */
  state: "ok" | "temp" | "locked" | "off";
  lastLoginAt: string;
}

export interface AdminOverview {
  teams: AdminTeam[];
  users: AdminUser[];
  /** 계정을 만들거나 초기화한 직후에만 옵니다. 한 번만 보여 줍니다. */
  tempPassword?: string;
  username?: string;
}

export const adminApi = {
  overview: () => request<AdminOverview>("/api/admin/overview"),
  createTeam: (name: string) => request<AdminOverview>("/api/admin/teams", post({ name })),
  renameTeam: (id: number, name: string) =>
    request<AdminOverview>(`/api/admin/teams/${id}`, { method: "PUT", body: JSON.stringify({ name }) }),
  deleteTeam: (id: number) => request<AdminOverview>(`/api/admin/teams/${id}`, { method: "DELETE" }),
  createUser: (body: { username: string; name: string; role: Role; teamId: number }) =>
    request<AdminOverview>("/api/admin/users", post(body)),
  updateUser: (id: number, body: { name: string; role: Role; teamId: number; active: boolean }) =>
    request<AdminOverview>(`/api/admin/users/${id}`, { method: "PUT", body: JSON.stringify(body) }),
  resetPassword: (id: number) =>
    request<AdminOverview>(`/api/admin/users/${id}/reset-password`, post()),
  deleteUser: (id: number) => request<AdminOverview>(`/api/admin/users/${id}`, { method: "DELETE" }),
};

// ---------------------------------------------------------------- 고객 지원
export type PostKind = "notice" | "release";

export interface SupportPost {
  id: number;
  kind: PostKind;
  title: string;
  body: string;
  version: string;
  pinned: boolean;
  author: string;
  createdAt: string;
}

export interface PostInput {
  kind: PostKind;
  title: string;
  body: string;
  version: string;
  pinned: boolean;
}

export type TicketKind = "bug" | "idea";
export type TicketStatus = "open" | "doing" | "done";

export interface Ticket {
  id: number;
  kind: TicketKind;
  title: string;
  body: string;
  status: TicketStatus;
  author: string;
  team: string;
  mine: boolean;
  answer: string;
  answeredBy: string;
  answeredAt: string;
  createdAt: string;
  canChange: boolean;
}

export const supportApi = {
  posts: (kind: PostKind) => request<SupportPost[]>(`/api/support/posts?kind=${kind}`),
  createPost: (body: PostInput) => request<SupportPost>("/api/support/posts", post(body)),
  updatePost: (id: number, body: PostInput) =>
    request<SupportPost>(`/api/support/posts/${id}`, { method: "PUT", body: JSON.stringify(body) }),
  deletePost: (id: number) => request<void>(`/api/support/posts/${id}`, { method: "DELETE" }),

  tickets: () => request<Ticket[]>("/api/support/tickets"),
  summary: () => request<{ openTickets: number }>("/api/support/summary"),
  createTicket: (body: { kind: TicketKind; title: string; body: string }) =>
    request<Ticket>("/api/support/tickets", post(body)),
  updateTicket: (id: number, body: { kind: TicketKind; title: string; body: string }) =>
    request<Ticket>(`/api/support/tickets/${id}`, { method: "PUT", body: JSON.stringify(body) }),
  deleteTicket: (id: number) => request<void>(`/api/support/tickets/${id}`, { method: "DELETE" }),
  answer: (id: number, answer: string, status: TicketStatus) =>
    request<Ticket>(`/api/support/tickets/${id}/answer`, post({ answer, status })),
};

/** "2026-12-22T09:12:00+09:00" → "2026.12.22 09:12" */
export function shortTime(iso: string): string {
  if (!iso) return "";
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(iso);
  return m ? `${m[1]}.${m[2]}.${m[3]} ${m[4]}:${m[5]}` : iso;
}

export const shortDate = (iso: string) => shortTime(iso).slice(0, 10);
