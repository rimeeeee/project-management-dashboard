// 사용자 가이드 화면 캡처 — 새로 만든 guide.db(예시 자료) 위에서 처음부터 끝까지 한 번에 돕니다.
//   node capture.mjs <msedge.exe> <shots 폴더> [http://localhost:8766]
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { launch, sleep } from "./lib.mjs";

const [, , exe, OUT, BASE = "http://localhost:8766"] = process.argv;
const W = 1440, H = 900, DPR = 1.5;
const b = await launch(exe, { port: 9342, width: W, height: H, dpr: DPR });
const S = JSON.stringify;
const shot = (name, opts) => b.shot(OUT, name, opts);
const PW = { admin: "guide-admin-2026", kim: "guide-kim-2026", lee: "guide-lee-2026" };

const viewport = (h) => b.send("Emulation.setDeviceMetricsOverride", { width: W, height: h, deviceScaleFactor: DPR, mobile: false });
async function open(hash = "") {
  // 주소 뒤 #만 다르면 새로 읽지 않으므로 한 번 비우고 엽니다
  await b.send("Page.navigate", { url: "about:blank" });
  await sleep(200);
  await b.send("Page.navigate", { url: BASE + "/" + hash });
  await sleep(1900);
}
async function waitFor(sel, ms = 5000) {
  for (let t = 0; t < ms; t += 150) { if (await b.exists(sel)) return; await sleep(150); }
  throw new Error("기다려도 없음: " + sel);
}
async function login(id, pw) {
  await waitFor("#uid");
  await b.type("#uid", id);
  await b.type("#pw", pw);
  await b.clickSel(".login-box .btn-primary");
  await sleep(1700);
}
async function forcedChange(cur, next) {
  await b.type("#pwCur", cur);
  await b.type("#pwNew", next);
  await b.type("#pwAgain", next);
  await b.clickSel(".login-box .btn-primary");
  await sleep(1700);
}
async function openFirstPost() {
  await waitFor(".post-head");
  for (let k = 0; k < 6; k++) {
    await sleep(400);
    if (await b.exists(".post.open")) return;
    await b.js('document.querySelector(".post-head").click(), 1');
  }
  throw new Error("글이 안 펼쳐집니다");
}
async function logout() {
  await b.api("POST", "/api/auth/logout");
  await open();
}
const must = (r, what) => {
  if (!r || r.status >= 300) throw new Error(what + " 실패 " + JSON.stringify(r).slice(0, 300));
  return r.body;
};
const scrollTop = () => b.js("scrollTo(0, 0), 1");
const scrollTo = (sel, off = 90) => b.js(`(() => { const el = document.querySelector(${S(sel)});
  if (!el) throw new Error("없음 " + ${S(sel)}); scrollTo(0, el.getBoundingClientRect().top + scrollY - ${off}); return 1; })()`);
// n 번째 칸에 값 넣기
const typeAt = (sel, i, v) => b.js(`(() => { const el = document.querySelectorAll(${S(sel)})[${i}];
  if (!el) throw new Error("칸 없음: " + ${S(sel)} + " #" + ${i});
  const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : el.tagName === "SELECT" ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value").set.call(el, ${S(v)});
  el.dispatchEvent(new Event(el.tagName === "SELECT" ? "change" : "input", { bubbles: true })); return 1; })()`);
// 카드 안 내용만 감싸는 영역(카드가 줄 높이만큼 늘어나 아래가 비는 것을 잘라 냅니다)
const contentClip = (sel, pad = 22) => b.js(`(() => { const c = document.querySelector(${S(sel)});
  if (!c) throw new Error("없음 " + ${S(sel)});
  const o = c.getBoundingClientRect(); const kids = [...c.children].filter((k) => k.getClientRects().length);
  const bottom = Math.max(...kids.map((k) => k.getBoundingClientRect().bottom));
  const m = 12;
  return { x: o.left + scrollX - m, y: o.top + scrollY - m, w: o.width + m * 2, h: bottom - o.top + ${pad} + m * 2 }; })()`);
// 오른쪽 위 묶음(밝기 · 내 계정 …) 영역
const topRight = () => b.js(`(() => { const ks = [...document.querySelectorAll(".topbar > *")].filter((k) => k.getClientRects().length).map((k) => k.getBoundingClientRect());
  const l = Math.min(...ks.map((r) => r.left)), t = Math.min(...ks.map((r) => r.top)), r = Math.max(...ks.map((r) => r.right)), bt = Math.max(...ks.map((r) => r.bottom));
  return { x: l + scrollX, y: t + scrollY, w: r - l, h: bt - t }; })()`);

try {
  // ============================================================ 1. 로그인
  await open();
  await shot("login", { clip: [".login-box"], margin: 36, marks: [
    { sel: "#uid", n: 1, at: "tr" }, { sel: "#pw", n: 2, at: "tr" }, { sel: ".login-remember", n: 3, at: "tr" },
    { sel: ".login-box .btn-primary", n: 4, at: "tr" }, { sel: ".login-foot", n: 5, at: "tr" },
  ] });

  // 관리자 첫 로그인 → 새 비밀번호
  await login("admin", "bizdash2026");
  if (!(await b.exists("#pwNew"))) throw new Error("관리자 첫 로그인인데 새 비밀번호 화면이 아닙니다");
  await forcedChange("bizdash2026", PW.admin);
  console.log("admin lands", await b.js("location.hash"));

  // ============================================================ 2. 관리자 준비
  const teamRes = must(await b.api("POST", "/api/admin/teams", { name: "보건정책팀" }), "팀 추가");
  const teams = (teamRes.teams || must(await b.api("GET", "/api/admin/overview"), "overview").teams);
  const T1 = teams.find((t) => t.name === "디지털전략팀").id;
  const T2 = teams.find((t) => t.name === "보건정책팀").id;

  // 계정 추가 (화면으로)
  await open("#/admin/users");
  await waitFor(".adm-table");
  await b.click("+ 계정 추가", "button");
  await sleep(500);
  await b.type("#admUid", "kim.dd");
  await b.type("#admName", "김담당");
  await b.type("#admTeam", String(T1));
  await b.click("담당자", ".seg-pick button");
  await shot("adm-user-form", { clip: [".scrim.on .modal"], margin: 22, marks: [
    { sel: "#admUid", n: 1, at: "tr" }, { sel: "#admName", n: 2, at: "tr" }, { sel: "#admTeam", n: 3, at: "tr" },
    { sel: ".seg-pick", n: 4, at: "tr" }, { sel: ".scrim.on .acts .ok", n: 5, at: "tr" },
  ] });
  await b.clickSel(".scrim.on .acts .ok");
  await sleep(900);
  const kimTemp = await b.js(`document.querySelector(".temp-box .pw")?.textContent || ""`);
  if (!kimTemp) throw new Error("임시 비밀번호 창이 안 떴습니다");
  await shot("adm-temp", { clip: [".scrim.on .modal"], margin: 22, marks: [
    { sel: ".temp-box", n: 1, at: "tr" }, { sel: ".scrim.on .acts .no", n: 2, at: "tr" }, { sel: ".scrim.on .acts .ok", n: 3, at: "tr" },
  ] });
  await b.clickSel(".scrim.on .acts .ok");
  await sleep(500);

  // 나머지 계정은 API 로
  const lee = must(await b.api("POST", "/api/admin/users", { username: "lee.tw", name: "이팀원", role: "member", teamId: T1 }), "팀원");
  const leeTemp = lee.tempPassword;
  must(await b.api("POST", "/api/admin/users", { username: "park.bj", name: "박보건", role: "manager", teamId: T2 }), "다른 팀");
  must(await b.api("POST", "/api/admin/users", { username: "choi.tw", name: "최팀원", role: "member", teamId: T1 }), "팀원2");
  if (!leeTemp) throw new Error("팀원 임시 비밀번호를 못 읽었습니다");

  // 공지 · 릴리즈 노트
  must(await b.api("POST", "/api/support/posts", { kind: "notice", pinned: true, title: "12월 26일(토) 오전 서버 점검 안내",
    body: "12월 26일(토) 오전 9시 ~ 11시에 서버를 점검합니다.\n점검 중에는 로그인할 수 없습니다. 입력 중인 보고는 미리 저장해 주세요." }), "공지1");
  must(await b.api("POST", "/api/support/posts", { kind: "notice", title: "1.0.0 업데이트 — 계정 · 팀 기능이 생겼습니다",
    body: "이제 각자 받은 아이디로 로그인합니다.\n같은 팀 사람만 같은 사업을 봅니다." }), "공지2");
  must(await b.api("POST", "/api/support/posts", { kind: "release", version: "0.9.0", title: "회의록 · 검토중 사업",
    body: "· 사업마다 회의록을 적고 문서로 받을 수 있습니다.\n· 공고를 검토 목록에 담아 둘 수 있습니다." }), "릴리즈2");
  must(await b.api("POST", "/api/support/posts", { kind: "release", version: "1.0.0", title: "계정 · 팀, 고객 지원, 첫 화면 개편",
    body: "· 아이디와 비밀번호로 로그인합니다. 처음 들어오면 새 비밀번호를 정합니다.\n· 팀마다 자기 사업만 봅니다. 관리자는 다른 팀도 볼 수 있습니다.\n· 고객 지원(공지사항 · Release Note · 버그 신고)이 생겼습니다.\n· 전체 사업 현황 화면을 새로 꾸몄습니다." }), "릴리즈1");

  // 팀 관리 화면
  await open("#/admin/teams");
  await waitFor(".adm-table");
  await shot("adm-teams", { clip: [".adm-head", ".adm-table"], margin: 16, marks: [
    { sel: ".adm-head .btn-solid", n: 1, at: "tr" }, { sel: ".adm-table tbody tr td.r", n: 2, i: 0, at: "tr" },
  ] });

  // 공지 올리기 창
  await open("#/admin/notices");
  await waitFor(".post-head");
  await b.click("+ 공지 올리기", "button");
  await sleep(400);
  await b.type("#postTitle", "1월 정기 보고 마감 안내");
  await b.type("#postBody", "1월 보고는 1월 9일(금)까지 입력해 주세요.");
  await shot("adm-notice-form", { clip: [".scrim.on .modal"], margin: 22, marks: [
    { sel: "#postTitle", n: 1, at: "tr" }, { sel: "#postBody", n: 2, at: "tr" }, { sel: ".scrim.on .adm-check", n: 3, at: "tr" },
    { sel: ".scrim.on .acts .ok", n: 4, at: "tr" },
  ] });
  await b.clickSel(".scrim.on .acts .no");
  await sleep(300);

  await logout();

  // ============================================================ 3. 담당자 첫 로그인
  await login("kim.dd", kimTemp);
  if (!(await b.exists("#pwNew"))) throw new Error("담당자 첫 로그인인데 새 비밀번호 화면이 아닙니다");
  await b.type("#pwCur", kimTemp);
  await b.type("#pwNew", PW.kim);
  await b.type("#pwAgain", PW.kim);
  await shot("pw-forced", { clip: [".login-box"], margin: 36, marks: [
    { sel: "#pwCur", n: 1, at: "tr" }, { sel: "#pwNew", n: 2, at: "tr" }, { sel: "#pwAgain", n: 3, at: "tr" },
    { sel: ".login-box .btn-primary", n: 4, at: "tr" }, { sel: ".login-foot button", n: 5, at: "r" },
  ] });
  await b.clickSel(".login-box .btn-primary");
  await sleep(1800);

  // ---- 예시 자료 채우기 (담당자 권한으로)
  // 계정과목은 사업 수정 화면에서 넣습니다
  for (const [pid, acct] of [["p1", "연구개발비(국고보조금)"], ["p2", "정보화사업비(국고보조금)"]]) {
    await open("#/edit/" + pid);
    await waitFor("#rgAccount");
    await sleep(400);
    await b.type("#rgAccount", acct);
    await b.clickSel("#regSubmit");
    await sleep(1500);
    if (await b.exists("#modalOk")) { await b.clickSel("#modalOk"); await sleep(400); }
  }
  let p1 = must(await b.api("GET", "/api/projects/p1"), "p1");
  let p2 = must(await b.api("GET", "/api/projects/p2"), "p2");
  console.log("accounts", p1.account, "/", p2.account);
  const c1 = p1.categories.map((c) => c.name), k1 = p1.kpis.map((k) => k.name);
  const c2 = p2.categories.map((c) => c.name), k2 = p2.kpis.map((k) => k.name);
  const entry = (pid, key, e) => b.api("PUT", `/api/projects/${pid}/entries/${key}`, { baseVersion: 0, ...e });
  const p1Entries = [
    ["W2026-10-26", { spends: [{ cat: c1[0], amt: 18000000 }, { cat: c1[1], amt: 4200000 }], kpi: { [k1[3]]: 1 },
      act: "공동연구 기관 2차 실무협의, 연구장비 사양 확정", issue: "장비 납품 일정 지연 가능성", plan: "대체 공급사 견적 함께 받기" }],
    ["W2026-11-23", { spends: [{ cat: c1[0], amt: 21000000 }], kpi: { [k1[0]]: 1, [k1[1]]: 1 },
      act: "중간점검 자료 제출, 연구 인력 2명 추가 채용", issue: "", plan: "" }],
    ["W2026-12-07", { spends: [{ cat: c1[0], amt: 16500000 }, { cat: c1[2], amt: 3100000 }], kpi: { [k1[3]]: 1 },
      act: "기술이전 상담회 참가, 특허 출원 1건 준비", issue: "연말 집행 마감(12/29) 전 정산 서류 확인 필요", plan: "12/24까지 세목별 증빙 점검" }],
  ];
  for (const [key, e] of p1Entries) must(await entry("p1", key, e), "p1 " + key);
  const p2Entries = [
    ["M2026-09", { spends: [{ cat: c2[0], amt: 23000000 }], kpi: { [k2[0]]: 30 }, act: "협진 시범 병원 3곳 추가 연결", issue: "", plan: "" }],
    ["M2026-10", { spends: [{ cat: c2[0], amt: 19000000 }, { cat: c2[1], amt: 6000000 }], kpi: { [k2[0]]: 24 },
      act: "원격 협진 화면 개선, 의료진 교육 2회", issue: "병원 한 곳 회선 품질 불량", plan: "통신사와 회선 점검 일정 잡기" }],
    ["M2026-11", { spends: [{ cat: c2[0], amt: 21000000 }], kpi: { [k2[0]]: 41 }, act: "성과 공유회 개최, 최종보고서 목차 확정", issue: "", plan: "" }],
  ];
  for (const [key, e] of p2Entries) must(await entry("p2", key, e), "p2 " + key);

  // 진척: p1 은 계획만큼(확인사항이 남아 '점검 필요'), p2 는 거의 끝(확인사항 모두 해결 → '정상')
  p1 = must(await b.api("GET", "/api/projects/p1"), "p1");
  p2 = must(await b.api("GET", "/api/projects/p2"), "p2");
  const doneUpTo = async (pid, p, ratio) => {
    const need = Math.ceil(p.tasks.length * ratio);
    for (let i = 0; i < p.tasks.length; i++) {
      const want = i < need;
      if (p.tasks[i].done !== want) must(await b.api("PATCH", `/api/projects/${pid}/task`, { index: i, done: want }), "task");
    }
  };
  await doneUpTo("p1", p1, 0.6);
  await doneUpTo("p2", p2, 0.95);
  for (const e of p2.entries) {
    if (e.issue && !e.issueDone) must(await b.api("POST", `/api/projects/p2/entries/${e.periodKey}/issue-toggle`), "issue");
  }
  // 프로토타입에서 넘어온 오래된 할 일은 끝난 것으로
  for (const [pid, p] of [["p1", p1], ["p2", p2]]) {
    for (const t of p.todos) {
      if (!t.done && t.due && t.due < "2026-12-10") must(await b.api("PATCH", `/api/projects/${pid}/todos/${t.id}`), "todo done");
    }
  }
  const todo = (pid, text, due) => b.api("POST", `/api/projects/${pid}/todos`, { text, due });
  must(await todo("p1", "중간보고서 초안 작성", "2026-12-18"), "todo");
  must(await todo("p1", "세목별 집행 증빙 점검", "2026-12-24"), "todo");
  must(await todo("p1", "연말 정산 서류 제출", "2026-12-29"), "todo");
  must(await todo("p1", "2027년 1분기 연구계획 회의", "2027-01-08"), "todo");
  must(await todo("p2", "최종보고서 제출", "2026-12-30"), "todo");
  must(await todo("p2", "협진 병원 만족도 조사 결과 정리", "2027-01-05"), "todo");

  must(await b.api("POST", "/api/projects/p1/meetings", {
    title: "공동연구 기관 3차 실무협의", metOn: "2026-12-15", metStart: "14:00", metEnd: "15:30",
    place: "본관 3층 회의실", writer: "김담당", attendees: ["김담당", "이팀원", "협력기관 연구책임자"],
    bullets: ["연구장비 납품 일정을 1월 둘째 주로 확정", "기술이전 대상 기술 2건 선정", "중간보고서 역할 분담"],
    nextSteps: ["장비 검수 일정 공유", "중간보고서 초안 12/18까지"], memo: "", amount: 0,
  }), "회의록");
  must(await b.api("POST", "/api/projects/p1/meetings", {
    title: "연구장비 도입 사전 검토", metOn: "2026-11-27", metStart: "10:00", metEnd: "11:00",
    place: "화상회의", writer: "김담당", attendees: ["김담당", "장비 공급사 담당자"],
    bullets: ["장비 사양서 최종 확인", "설치 장소 전기 용량 점검 필요"], nextSteps: ["시설팀에 전기 용량 문의"], memo: "", amount: 0,
  }), "회의록2");

  // 검토중 사업 — 하나는 '부적합'
  must(await b.api("POST", "/api/reviews", { name: "디지털 헬스케어 실증 지원사업", agency: "보건복지부 · 한국보건산업진흥원",
    amount: 600000000, due: "2027-01-23", verdict: "ok", note: "컨소시엄 구성 필요" }), "검토1");
  must(await b.api("POST", "/api/reviews", { name: "의료 인공지능 학습데이터 구축", agency: "과학기술정보통신부",
    amount: 1500000000, due: "2027-01-15", verdict: "no", reason: "자격 요건(데이터 전문기업) 미충족" }), "검토2");

  // ============================================================ 4. 화면 구성 · 첫 화면
  await open("#/");
  await waitFor("#homeBody");
  await scrollTop();
  const L = await b.js(`(() => { const s = document.querySelector(".sidebar").getBoundingClientRect();
    const v = document.querySelector(".view.on").getBoundingClientRect();
    return { s: { x: s.left + 12, y: 12, w: s.width - 24, h: innerHeight - 24 },
             v: { x: v.left - 4, y: v.top - 6, w: v.width + 8, h: innerHeight - v.top - 6 } }; })()`);
  const TR = await topRight();
  await shot("layout", { clip: null, marks: [
    { rect: L.s, n: 1, pad: 0 }, { rect: TR, n: 2, at: "l" }, { rect: L.v, n: 3, pad: 0 },
  ] });
  await shot("sidebar", { clip: [".sidebar"], margin: 0, marks: [
    { sel: ".sidebar .nav-group", n: 1, i: 0, pad: -6, at: "tr" }, { sel: ".sidebar .nav-group", n: 2, i: 1, pad: -6, at: "tr" },
    { sel: ".sidebar .nav-group", n: 3, i: 2, pad: -6, at: "tr" }, { sel: ".sidebar .nav-group", n: 4, i: 3, pad: -6, at: "tr" },
  ] });
  await shot("home-tiles", { clip: ["#homeTiles"], margin: 18, marks: [
    { sel: "#homeTiles .h2-tile", n: 1, i: 0 }, { sel: "#homeTiles .h2-tile", n: 2, i: 1 },
    { sel: "#homeTiles .h2-tile", n: 3, i: 2 }, { sel: "#homeTiles .h2-tile", n: 4, i: 3 },
  ] });
  await shot("home-list", { clip: [".h2-list"], margin: 18, marks: [
    { sel: "#homeBody .h2-name", n: 1, i: 0 }, { sel: "#homeBody .pill", n: 2, i: 0 },
    { sel: "#homeBody .h2-bar", n: 3, i: 0, at: "bl" }, { sel: "#homeBody td.num", n: 4, i: 0 },
    { sel: "#homeBody td.num", n: 5, i: 1 }, { sel: "#homeBody .h2-issue", n: 6, i: 0, at: "bl" },
  ] });
  await shot("home-agenda", { clip: ["#calCard-home"], margin: 18, marks: [
    { sel: "#calCard-home .seg-tabs", n: 1, at: "tr" }, { sel: "#calCard-home .agenda-item", n: 2, i: 0 },
  ] });
  await b.click("달력", "#calCard-home .seg-tabs button");
  await sleep(500);
  await shot("home-cal", { clip: ["#calCard-home"], margin: 18 });
  await b.click("목록", "#calCard-home .seg-tabs button");

  // 내 계정 메뉴
  await b.clickSel(".me-btn");
  await sleep(300);
  await shot("me-menu", { clip: { x: W - 470, y: 0, w: 470, h: 210 }, marks: [
    { sel: ".theme-toggle", n: 1 }, { sel: ".me-btn", n: 2 }, { sel: ".me-menu", n: 3, at: "l" },
  ] });
  await b.click("비밀번호 변경", ".me-menu button");
  await sleep(400);
  await shot("pw-change", { clip: [".scrim.on .modal"], margin: 22 });
  await b.clickSel(".scrim.on .acts .no");
  await sleep(300);

  // ============================================================ 5. 사업 대시보드
  await open("#/dash/p1");
  await waitFor("#kpiGrid");
  await scrollTop();
  await shot("dash-head", { clip: [".proj-head", ".proj-tabs"], margin: 18, marks: [
    { sel: "#phMeta", n: 1, at: "bl" }, { sel: "#phPill", n: 2 }, { sel: ".proj-head .btn-ghost", n: 3 },
    { sel: "#inputToggle", n: 4, at: "tr" }, { sel: ".proj-tabs", n: 5 },
  ] });
  await shot("dash-top", { clip: null });
  const cards = await b.js(`[...document.querySelectorAll("#dashWrap .card")].map((c, i) => {
    c.setAttribute("data-gc", i); return (c.querySelector("h2")?.childNodes[0]?.textContent || c.className).trim(); })`);
  console.log("cards", JSON.stringify(cards));
  const ci = (title) => cards.findIndex((t) => t.startsWith(title));
  const cardShot = async (title, name, marks = []) => {
    const i = ci(title);
    if (i < 0) { console.log("  ! 카드 없음", title); return; }
    const sel = `[data-gc="${i}"]`;
    await scrollTo(sel);
    await shot(name, { clip: await contentClip(sel), marks });
  };
  await cardShot("성과지표", "dash-kpi", [{ sel: "#kpiGrid .kpi", n: 1, i: 0 }]);
  await scrollTo("#calCard-dash");
  await shot("dash-cal", { clip: await contentClip("#calCard-dash"), marks: [
    { sel: "#calCard-dash .cal-head", n: 1 }, { sel: "#calCard-dash .cal-zoom", n: 2, at: "tr" },
    { sel: "#calCard-dash .cal-todo", n: 3 },
  ] });
  await cardShot("예산 집행", "dash-budget", [{ sel: ".acct-line", n: 1 }, { sel: "#bdCats", n: 2 }]);
  await cardShot("월별 집행", "dash-monthly");
  for (let i = 0; i < cards.length; i++) {
    if (["성과지표", "사업 일정", "예산 집행", "월별 집행", "상태", "입력 내역"].some((t) => cards[i].startsWith(t))) continue;
    await scrollTo(`[data-gc="${i}"]`);
    await shot("dash-card" + i, { clip: await contentClip(`[data-gc="${i}"]`) });
  }
  await cardShot("상태", "dash-issue", [{ sel: "#issueList", n: 1 }]);
  await cardShot("입력 내역", "dash-hist", [{ sel: "#histBody tr", n: 1, i: 0 }, { sel: "#histBody button", n: 2, i: 0, at: "tr" }]);
  await scrollTo("#dashFoot");
  await shot("dash-foot", { clip: ["#dashFoot"], margin: 14 });

  // 보고 입력 (새 회차) — 창 전체가 보이게 화면을 길게
  await viewport(1500);
  await scrollTop();
  await b.clickSel("#inputToggle");
  await waitFor(".rp-box");
  await sleep(600);
  await typeAt("#wkSpends .sp-amt", 0, "8500000");
  await b.type("#wkAct", "공동연구 기관 3차 실무협의(12/15), 연구장비 납품 일정 확정");
  await typeAt("#wkKpis input", 3, "1");
  await sleep(300);
  await shot("report-new", { clip: [".rp-box"], margin: 12, marks: [
    { sel: "#wkPeriod", n: 1, at: "tr" }, { sel: ".rp-live", n: 2, pad: -6 }, { sel: ".rp-report", n: 3, pad: -6 },
    { sel: ".rp-save", n: 4, at: "tr" },
  ] });
  await shot("report-live", { clip: [".rp-live"], margin: 10, marks: [
    { sel: "#wkStage", n: 1, at: "tr" }, { sel: "#wkStageNotes", n: 2, at: "tr" }, { sel: "#wkTasks", n: 3, at: "tr" },
  ] });
  await shot("report-form", { clip: [".rp-report"], margin: 10, marks: [
    { sel: "#wkSpends", n: 1, at: "tr" }, { sel: "#wkAct", n: 2, at: "tr" }, { sel: "#wkKpis", n: 3, at: "tr" },
    { sel: "#wkIssue", n: 4, at: "tr" },
  ] });
  await b.clickSel(".rp-close");
  await sleep(500);
  if (await b.exists("#modalOk")) {
    await shot("report-close", { clip: ["#scrim .modal"], margin: 22 });
    await b.clickSel("#modalOk");
    await sleep(500);
  }
  await viewport(H);

  // 입력 내역에서 고치기
  await open("#/dash/p1");
  await waitFor("#histBody");
  await viewport(1500);
  await b.js(`document.querySelector("#histBody button")?.click(), 1`);
  await waitFor(".rp-box");
  await sleep(600);
  await shot("report-edit", { clip: [".rp-head"], margin: 10, marks: [{ sel: "#wkModeBadge", n: 1, at: "tr" }] });
  await b.clickSel(".rp-close");
  await sleep(400);
  if (await b.exists("#modalOk")) { await b.clickSel("#modalOk"); await sleep(300); }
  await viewport(H);

  // 회의록 — 하나를 열어 고치는 모습
  await open("#/dash/p1");
  await waitFor(".proj-tab");
  await b.click("회의록", ".proj-tab");
  await waitFor(".mt-list");
  await viewport(1500);
  await scrollTo(".mt-grid", 20);
  await b.click("수정", ".mt-list .mini-btn");
  await sleep(700);
  await shot("meetings", { clip: [".mt-grid"], margin: 14, marks: [
    { sel: ".mt-form", n: 1, pad: -4 }, { sel: ".mt-bullets", n: 2, pad: -4 }, { sel: ".mt-steps", n: 3, pad: -4 },
    { sel: ".mt-actions", n: 4, at: "tr" }, { sel: ".mt-list", n: 5, at: "tr" },
  ] });
  await shot("meeting-list", { clip: [".mt-list"], margin: 14 });
  await viewport(H);

  // ============================================================ 6. 사업 등록
  await open("#/register");
  await waitFor("#rgName");
  await b.type("#rgName", "지역 공공보건의료 협력 강화 사업");
  await b.type("#rgAgency", "보건복지부 · 지역공공보건의료지원단");
  await b.type("#rgAccount", "보건사업비(국고보조금)");
  await b.type("#rgStart", "2027-01-04");
  await b.type("#rgEnd", "2027-12-31");
  await b.type("#rgBudget", "300,000,000");
  await b.type("#rgCycle", "월간");
  await b.click("+ 지표 추가", "button"); await b.click("+ 지표 추가", "button");
  await sleep(200);
  const kp = [["협력기관 협약", "8", "곳"], ["주민 건강교실 운영", "24", "회"], ["건강교실 참여자", "600", "명"]];
  for (let i = 0; i < kp.length; i++) {
    await typeAt("#rgKpiRows .k-nm", i, kp[i][0]); await typeAt("#rgKpiRows .k-tg", i, kp[i][1]); await typeAt("#rgKpiRows .k-un", i, kp[i][2]);
  }
  for (let i = 0; i < 3; i++) await b.click("+ 추진과제 추가", "button");
  await sleep(200);
  const tk = ["협력 네트워크 구성 · 협약", "지역 보건의료 실태 조사", "주민 건강교실 운영", "성과 평가 및 결과 보고"];
  for (let i = 0; i < tk.length; i++) await typeAt("#rgTaskRows .t-nm", i, tk[i]);
  const catN = await b.js(`document.querySelectorAll("#rgCatRows .c-nm").length`);
  const cv = [["120,000,000", "30,000,000", "전담인력 2명 × 12개월"], ["60,000,000", "", "건강교실 24회 운영"], ["40,000,000", "10,000,000", ""], ["20,000,000", "", ""], ["20,000,000", "", "건강교실 운영 물품"]];
  for (let i = 0; i < Math.min(catN, cv.length); i++) {
    await typeAt("#rgCatRows .c-amt", i * 2, cv[i][0]);
    if (cv[i][1]) await typeAt("#rgCatRows .c-amt", i * 2 + 1, cv[i][1]);
    if (cv[i][2]) await typeAt("#rgCatRows .c-basis", i, cv[i][2]);
  }
  await sleep(300);
  await b.js(`[...document.querySelectorAll(".view.on form .card, .view.on .card")].forEach((c, i) => c.setAttribute("data-rc", i)), 1`);
  const rc = await b.js(`[...document.querySelectorAll("[data-rc]")].map((c) => c.querySelector("h2")?.childNodes[0]?.textContent.trim() || "")`);
  console.log("register cards", JSON.stringify(rc));
  const rcs = (t) => `[data-rc="${rc.findIndex((x) => x.startsWith(t))}"]`;
  await scrollTo(rcs("1 ·"));
  await shot("reg-basic", { clip: [rcs("1 ·")], margin: 12, marks: [
    { sel: "#rgName", n: 1, at: "tr" }, { sel: "#rgAccount", n: 2, at: "tr" }, { sel: "#rgFolder", n: 3, at: "tr" },
    { sel: "#rgStart", n: 4, at: "tr" }, { sel: "#rgBudget", n: 5, at: "tr" }, { sel: "#rgCycle", n: 6, at: "tr" },
  ] });
  await scrollTo(rcs("2 ·"));
  await shot("reg-kpi", { clip: [rcs("2 ·"), rcs("3 ·")], margin: 12 });
  await scrollTo(rcs("4 ·"));
  await shot("reg-cats", { clip: await contentClip(rcs("4 ·")), marks: [
    { sel: "#rgCatRows .c-amt", n: 1, i: 0, at: "tr" }, { sel: "#rgCatRows .c-basis", n: 2, i: 0, at: "tr" }, { sel: ".cat-sum", n: 3 },
  ] });
  await scrollTo(".reg-actions", 400);
  await shot("reg-actions", { clip: [".reg-actions"], margin: 14 });

  // ============================================================ 7. 검토중 사업 · 공고
  await open("#/reviews");
  await waitFor(".rv-table");
  await shot("reviews", { clip: [".rv-bar", ".rv-table"], margin: 16, marks: [
    { sel: ".rv-bar .tabs", n: 1 }, { sel: ".rv-table tbody select", n: 2, i: 0 },
    { sel: ".rv-acts", n: 3, i: 1, at: "tr" },
  ] });
  await open("#/ann");
  await waitFor("#annGrid, .ann-list, table");
  await scrollTop();
  await shot("ann-top", { clip: null, marks: [
    { sel: ".collect-bar", n: 1 }, { sel: ".filter-card", n: 2 }, { sel: ".ann-bar", n: 3 },
  ] });
  await scrollTo("#annCount", 20);
  await shot("ann-card", { clip: ["#annGrid > *"], margin: 14, marks: [
    { sel: "#annGrid > * .mini-btn", n: 1, i: 0, at: "tr" },
  ] });
  const annBtns = await b.js(`[...document.querySelectorAll("#annGrid > *:first-child button, #annGrid > *:first-child a")].map((x) => x.textContent.trim())`);
  console.log("ann card buttons", JSON.stringify(annBtns));

  // ============================================================ 8. 버그 신고 (담당자)
  await open("#/support/tickets");
  await waitFor(".tk-tabs");
  await b.click("+ 버그 신고", "button");
  await sleep(400);
  await b.type("#tkTitle", "보고 입력 창에서 집행액 합계가 안 바뀝니다");
  await b.type("#tkBody", "사업 대시보드 → [보고 입력] 에서 집행액 줄을 하나 지웠는데 아래 합계가 그대로입니다.\n창을 닫았다 다시 열면 맞게 나옵니다.");
  await shot("ticket-form", { clip: [".scrim.on .modal"], margin: 22, marks: [
    { sel: "#tkTitle", n: 1, at: "tr" }, { sel: "#tkBody", n: 2, at: "tr" }, { sel: ".scrim.on .acts .ok", n: 3, at: "tr" },
  ] });
  await b.clickSel(".scrim.on .acts .ok");
  await sleep(900);
  if (await b.exists("#modalOk")) { await b.clickSel("#modalOk"); await sleep(300); }
  must(await b.api("POST", "/api/support/tickets", { kind: "bug", title: "회의록 문서 받기에서 참석자 순서가 바뀝니다",
    body: "회의록 [문서 받기] 로 받은 파일에서 참석자 순서가 입력한 순서와 다릅니다." }), "신고2");

  await logout();

  // 잠긴 계정 만들기 — 팀원 계정에 틀린 비밀번호 5번
  for (let i = 0; i < 5; i++) await b.api("POST", "/api/auth/login", { username: "choi.tw", password: "wrong-" + i });

  // ============================================================ 9. 관리자 — 답변 · 계정 목록 · 다른 팀 보기
  await login("admin", PW.admin);
  await open("#/admin/tickets");
  await waitFor(".post-head");
  await b.js(`[...document.querySelectorAll(".post-head")].find((x) => x.textContent.includes("회의록"))?.click(), 1`);
  await sleep(500);
  const tid = await b.js(`document.querySelector(".post.open textarea")?.id || ""`);
  if (tid) await b.type("#" + tid, "알려 주셔서 고맙습니다. 다음 업데이트(1.0.1)에서 고치겠습니다.");
  await shot("adm-ticket", { clip: [".adm-head", ".tk-tabs", ".post-list"], margin: 16, marks: [
    { sel: ".tk-tabs", n: 1 }, { sel: ".post.open .post-head", n: 2 }, { sel: ".post.open textarea", n: 3, at: "tr" },
    { sel: ".post.open .post-acts", n: 4, at: "bl" },
  ] });
  await b.click("처리 중으로 저장", ".post.open .post-acts button");
  await sleep(700);

  await open("#/admin/users");
  await waitFor(".adm-table");
  await shot("adm-users", { clip: [".adm-head", ".adm-table", ".adm-roles"], margin: 16, marks: [
    { sel: ".adm-tools select", n: 1 }, { sel: ".adm-tools .btn-solid", n: 2, at: "tr" },
    { sel: ".adm-table tbody tr .role-chip", n: 3, i: 1 }, { sel: ".adm-table tbody tr .state", n: 4, i: 2 },
    { sel: ".adm-table .mini-btn.go", n: 5 }, { sel: ".adm-table tbody tr td.r .mini-btn:not(.go)", n: 6, i: 0, at: "tr" },
  ] });
  // 계정 수정 창
  await b.js(`[...document.querySelectorAll(".adm-table tbody tr")].find((r) => r.textContent.includes("lee.tw"))?.querySelector("td.r .mini-btn:not(.go)")?.click(), 1`);
  await sleep(500);
  await shot("adm-user-edit", { clip: [".scrim.on .modal"], margin: 22, marks: [
    { sel: ".scrim.on .adm-check", n: 1, at: "tr" }, { sel: ".scrim.on .adm-extra", n: 2, at: "tr" },
  ] });
  await b.clickSel(".scrim.on .acts .no");
  await sleep(300);

  // 대시보드로 돌아가서 다른 팀 보기
  await open("#/");
  await waitFor("#homeTiles");
  await shot("admin-topbar", { clip: { x: W - 640, y: 0, w: 640, h: 76 }, marks: [{ sel: ".team-switch", n: 1 }] });
  await shot("admin-sidebar", { clip: [".sidebar"], margin: 0, marks: [{ sel: ".sidebar .foot .nav-btn", n: 1, pad: -4 }] });
  await b.type(".team-switch select", String(T2));
  await sleep(1500);
  await shot("admin-otherteam", { clip: null, marks: [{ sel: ".team-switch", n: 1 }, { sel: ".ro-chip", n: 2 }] });
  await b.type(".team-switch select", String(T1));
  await sleep(1000);
  await logout();

  // ============================================================ 10. 팀원 (보기 전용)
  await login("lee.tw", leeTemp);
  if (await b.exists("#pwNew")) await forcedChange(leeTemp, PW.lee);
  await open("#/dash/p1");
  await waitFor("#kpiGrid");
  await shot("member-dash", { clip: null, marks: [{ sel: ".ro-chip", n: 1 }] });
  await shot("member-topbar", { clip: { x: W - 640, y: 0, w: 640, h: 76 }, marks: [{ sel: ".ro-chip", n: 1 }] });
  await logout();

  // 담당자로 다시 — 답이 달린 신고 · 공지 · 릴리즈 노트
  await login("kim.dd", PW.kim);
  await open("#/support/tickets");
  await waitFor(".post-head");
  await b.js(`[...document.querySelectorAll(".post-head")].find((x) => x.textContent.includes("회의록"))?.click(), 1`);
  await sleep(500);
  await shot("ticket-answer", { clip: [".adm-head", ".tk-tabs", ".post-list"], margin: 16, marks: [
    { sel: ".tk-tabs", n: 1 }, { sel: ".post.open .tag", n: 2 }, { sel: ".post.open .answer", n: 3, at: "tr" },
  ] });
  await open("#/support/notices");
  await openFirstPost();
  await shot("notices", { clip: [".adm-head", ".post-list"], margin: 16, marks: [{ sel: ".post .tag.pin", n: 1 }] });
  await open("#/support/releases");
  await openFirstPost();
  await shot("releases", { clip: [".adm-head", ".post-list"], margin: 16, marks: [{ sel: ".post .tag.ver", n: 1 }] });

  // 어두운 화면
  await open("#/");
  await waitFor("#homeTiles");
  await b.clickSel('.topbar .theme-toggle button[aria-label="어두운 화면"]');
  await sleep(700);
  await shot("dark", { clip: null });
  await b.clickSel('.topbar .theme-toggle button[aria-label="밝은 화면"]');
  await sleep(300);

  writeFileSync(join(OUT, "_shots.json"), JSON.stringify({ shots: b.shots, errors: b.errors }, null, 1));
  console.log("DONE", b.shots.length, "errors", JSON.stringify(b.errors));
} catch (e) {
  console.log("FAIL", e.message);
  await b.shot(OUT, "_fail", { clip: null }).catch(() => {});
  console.log("hash", await b.js("location.hash").catch(() => "?"), "errors", JSON.stringify(b.errors));
  process.exitCode = 1;
} finally {
  b.close();
}
