// 사용자 가이드 PDF 를 처음부터 다시 만듭니다.
//   node scripts/guide/make.mjs ["C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"]
//
// 1) 임시 폴더에 빈 시연 DB 를 만들고 프로토타입 예시 자료(가상의 사업 2건 · 공고)를 넣습니다.
//    실제 사업 자료(개발 DB)는 쓰지 않습니다.
// 2) 그 DB 로 시연 서버를 8766 에 띄웁니다(AI · 공용 비밀번호는 끕니다).
// 3) capture.mjs 가 머리 없는 Edge 로 화면을 찍고, build.mjs 가 PDF 로 묶습니다.
//    → docs/사업관리대시보드_사용자가이드.pdf
//
// 예시 자료의 날짜는 2026년 12월에 맞춰 두었습니다(capture.mjs). 한참 뒤에 다시 만들면
// 할 일 · 보고 날짜를 오늘에 맞게 고쳐 주세요. 글은 content.mjs 에 있습니다.
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../..");
const exe = process.argv[2] || "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const py = process.platform === "win32" ? join(root, ".venv/Scripts/python.exe") : join(root, ".venv/bin/python");
const PORT = 8766;
const work = mkdtempSync(join(tmpdir(), "bizdash-guide-"));
const shots = join(work, "shots");
mkdirSync(shots);
const out = join(root, "docs", "사업관리대시보드_사용자가이드.pdf");

const env = {
  ...process.env,
  DATABASE_URL: "sqlite+pysqlite:///" + join(work, "guide.db").replace(/\\/g, "/"),
  APP_PASSWORD_HASH: "",          // 첫 관리자는 개발용 기본 비밀번호로 만들어집니다
  GEMINI_API_KEY: "",
  COOKIE_SECURE: "false",
  ROLE: "all",
  CORS_ORIGINS: `http://localhost:${PORT}`,
  SECRET_KEY: "guide-only-" + randomUUID(),
};
const run = (cmd, args, opts = {}) => {
  const r = spawnSync(cmd, args, { stdio: "inherit", env, ...opts });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(" ")} 실패 (${r.status})`);
};

console.log("작업 폴더", work);
run(py, [join(here, "mktables.py")]);
run(py, ["scripts/seed/load_seed.py"], { cwd: root });

const server = spawn(py, ["-m", "uvicorn", "app.main:app", "--port", String(PORT)],
  { cwd: join(root, "backend"), env, stdio: "ignore" });
try {
  let up = false;
  for (let i = 0; i < 60 && !up; i++) {
    await new Promise((r) => setTimeout(r, 500));
    try { up = (await fetch(`http://localhost:${PORT}/api/auth/session`)).ok; } catch { /* 아직 */ }
  }
  if (!up) throw new Error("시연 서버가 뜨지 않았습니다");
  run(process.execPath, [join(here, "capture.mjs"), exe, shots, `http://localhost:${PORT}`]);
  run(process.execPath, [join(here, "build.mjs"), exe, shots, join(work, "guide.pdf"), root]);
  run(process.execPath, ["-e", `require("fs").copyFileSync(${JSON.stringify(join(work, "guide.pdf"))}, ${JSON.stringify(out)})`]);
  console.log("완성", out);
} finally {
  server.kill();
}
