/* 밝은 화면 / 어두운 화면 — 해와 달 두 칸짜리 단추.
   지금 켜진 쪽이 도드라져 보입니다. 로그인 화면과 위쪽 줄에 같은 것을 씁니다. */
import { useState } from "react";
import { currentTheme, setTheme, type Theme } from "../lib/theme";

export default function ThemeToggle() {
  const [theme, set] = useState<Theme>(() => currentTheme());
  const pick = (t: Theme) => set(setTheme(t));

  return (
    <div className="theme-toggle" role="group" aria-label="화면 밝기">
      <button type="button" className={theme === "light" ? "on" : ""}
              aria-pressed={theme === "light"} aria-label="밝은 화면" title="밝은 화면"
              onClick={() => pick("light")}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
             strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
        </svg>
      </button>
      <button type="button" className={theme === "dark" ? "on" : ""}
              aria-pressed={theme === "dark"} aria-label="어두운 화면" title="어두운 화면"
              onClick={() => pick("dark")}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
             strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M20 14.5A8 8 0 019.5 4a8 8 0 1010.5 10.5z" />
        </svg>
      </button>
    </div>
  );
}
