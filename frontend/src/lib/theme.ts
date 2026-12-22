/* 화면 테마. 기본은 밝은 화면이고, 오른쪽 위 해/달 단추로 바꿉니다.
   고른 값은 이 브라우저에 남습니다. 저장 키(bizDash.v3.theme)는 프로토타입 때부터
   쓰던 것 그대로라, 이미 고른 분의 설정이 이어집니다.
   새로고침할 때 번쩍이지 않도록 처음 적용은 index.html 의 인라인 스크립트가 합니다. */
const STORE_KEY = "bizDash.v3";

export type Theme = "light" | "dark";

export function currentTheme(): Theme {
  return document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
}

export function setTheme(next: Theme): Theme {
  document.documentElement.setAttribute("data-theme", next);
  try {
    localStorage.setItem(STORE_KEY + ".theme", next);
  } catch {
    /* 프라이빗 모드 — 이번 방문에만 적용됩니다 */
  }
  return next;
}
