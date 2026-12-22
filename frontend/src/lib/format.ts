/* 표시용 변환 — 프로토타입의 같은 이름 함수를 그대로 옮겼습니다.
   금액은 저장도 입력도 표시도 모두 원 단위입니다.
   전에는 화면에만 억으로 줄여 적었는데, 실제 금액을 바로 읽을 수 없어
   원 단위로 통일했습니다.

   다만 전체 사업 현황의 큰 숫자 칸은 '1,570,000,000원' 이 한눈에 읽히지 않아
   억 단위로 줄입니다(fmtShort). 그때도 바로 아래에 원 단위 금액을 함께 적어,
   정확한 금액을 못 읽던 예전 문제가 다시 생기지 않게 합니다. */

/** 3,800,000,000원 — 단위까지 붙여 줍니다 */
export const fmtMoney = (won: number) =>
  Math.round(won).toLocaleString("ko-KR") + "원";

/** 3,800,000,000 — 단위 없이 숫자만. 뒤에 다른 말을 붙일 때 씁니다 */
export const fmtWon = (won: number) => Math.round(won).toLocaleString("ko-KR");

/** 큰 금액을 줄여 숫자와 단위로 나눕니다.
    1,570,000,000 → 15.7 / 억 원 · 84,000,000 → 8,400 / 만 원 · 5,000 → 5,000 / 원
    소수점 아래가 0 이면 떼어 냅니다(2억 원). 정확한 금액은 fmtMoney 로 함께 보여 주세요. */
export function fmtShortParts(won: number): { n: string; u: string } {
  const v = Math.round(won);
  const a = Math.abs(v);
  if (a >= 1e8) {
    const n = Math.round((v / 1e8) * 10) / 10;
    return { n: n.toLocaleString("ko-KR", { maximumFractionDigits: 1 }), u: "억 원" };
  }
  if (a >= 1e4) return { n: Math.round(v / 1e4).toLocaleString("ko-KR"), u: "만 원" };
  return { n: v.toLocaleString("ko-KR"), u: "원" };
}

/** 15.7억 · 8,400만 — 좁은 칸에 붙여 쓰는 짧은 꼴 */
export function fmtShort(won: number): string {
  const { n, u } = fmtShortParts(won);
  return u === "원" ? n : n + u.replace(" 원", "");
}

export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

export const pad2 = (n: number) => String(n).padStart(2, "0");

export const isoOf = (d: Date) =>
  `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

export const mdOf = (d: Date) => `${pad2(d.getMonth() + 1)}.${pad2(d.getDate())}`;

export const todayISO = () => isoOf(new Date());

export function daysBetween(fromISO: string, toISO: string) {
  const a = new Date(fromISO + "T00:00:00");
  const b = new Date(toISO + "T00:00:00");
  return Math.round((b.getTime() - a.getTime()) / 86400000);
}

/** 요일 한 글자 — 2026-12-31 → 목 */
export const weekdayOf = (iso: string) =>
  "일월화수목금토"[new Date(iso + "T00:00:00").getDay()];

// 2026-06-01 → 2026.06.01
export const dots = (iso: string) => iso.replaceAll("-", ".");
