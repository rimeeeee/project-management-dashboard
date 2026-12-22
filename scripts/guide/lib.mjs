// 가이드 캡처 공통 — 머리 없는 Edge 를 CDP 로 몰고, 요소 위에 번호 · 테두리를 얹어 잘라 찍습니다.
import { spawn } from "node:child_process";
import { writeFileSync, mkdtempSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function launch(exe, { port = 9340, width = 1280, height = 860, dpr = 2 } = {}) {
  const profile = mkdtempSync(join(tmpdir(), "edge-guide-"));
  const child = spawn(exe, [
    "--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
    `--window-size=${width},${height}`, "--hide-scrollbars", "--no-first-run", "about:blank",
  ], { stdio: "ignore" });
  let target;
  for (let i = 0; i < 60 && !target; i++) {
    await sleep(250);
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
      target = list.find((t) => t.type === "page");
    } catch { /* 아직 */ }
  }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let seq = 0;
  const pending = new Map();
  const errors = [];
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); }
    if (d.method === "Runtime.exceptionThrown") errors.push(d.params.exceptionDetails.exception?.description ?? "exception");
    if (d.method === "Runtime.consoleAPICalled" && d.params.type === "error")
      errors.push(d.params.args.map((a) => a.value ?? a.description).join(" "));
  };
  const send = (method, params = {}) => new Promise((res) => {
    const id = ++seq; pending.set(id, res); ws.send(JSON.stringify({ id, method, params }));
  });
  await send("Page.enable"); await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: dpr, mobile: false });

  const js = async (expr) => {
    const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? expr);
    return r.result?.result?.value;
  };
  const S = JSON.stringify;
  const type = (sel, v) => js(`(() => { const el = document.querySelector(${S(sel)});
    if (!el) throw new Error("칸 없음: " + ${S(sel)});
    const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : el.tagName === "SELECT" ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value").set.call(el, ${S(v)});
    el.dispatchEvent(new Event(el.tagName === "SELECT" ? "change" : "input", { bubbles: true })); return 1; })()`);
  const click = (text, sel = "button") => js(`(() => { const els = [...document.querySelectorAll(${S(sel)})];
    const el = els.find((b) => b.textContent.replace(/\\s+/g, " ").trim() === ${S(text)}) || els.find((b) => b.textContent.includes(${S(text)}));
    if (!el) throw new Error("단추 없음: " + ${S(text)}); el.scrollIntoView({ block: "center" }); el.click(); return 1; })()`);
  const clickSel = (sel) => js(`(() => { const el = document.querySelector(${S(sel)});
    if (!el) throw new Error("요소 없음: " + ${S(sel)}); el.click(); return 1; })()`);
  const exists = (sel) => js(`!!document.querySelector(${S(sel)})`);
  const go = async (hash) => { await js(`history.pushState(null, "", ${S(hash)}); window.dispatchEvent(new PopStateEvent("popstate")); 1`); await sleep(900); };
  const api = (method, path, body) => js(`fetch(${S(path)}, { method: ${S(method)}, credentials: "include",
    headers: { "Content-Type": "application/json" }, body: ${body === undefined ? "undefined" : S(S(body))} })
    .then(async (r) => ({ status: r.status, body: r.status === 204 ? null : await r.json().catch(() => null) }))`);

  /* 번호 표시. marks: [{ sel | rect, n, pad, at: "tl"|"tr"|"bl"|"br"|"l"|"r", box: true }]
     rect 는 문서 좌표 {x,y,w,h}. 번호는 테두리 바깥 모서리에 붙입니다. */
  const mark = (marks) => js(`(() => {
    document.getElementById("__gmarks")?.remove();
    const root = document.createElement("div"); root.id = "__gmarks";
    root.style.cssText = "position:absolute;left:0;top:0;width:0;height:0;z-index:2147483647;pointer-events:none";
    document.body.appendChild(root);
    const missing = [];
    for (const m of ${S(marks)}) {
      let r;
      if (m.rect) r = { left: m.rect.x - scrollX, top: m.rect.y - scrollY, width: m.rect.w, height: m.rect.h };
      else {
        const el = [...document.querySelectorAll(m.sel)].filter((e) => e.getClientRects().length)[m.i || 0];
        if (!el) { missing.push(m.sel); continue; }
        r = el.getBoundingClientRect();
      }
      const p = m.pad ?? 4;
      const x = r.left + scrollX - p, y = r.top + scrollY - p, w = r.width + p * 2, h = r.height + p * 2;
      if (m.box !== false) {
        const b = document.createElement("div");
        b.style.cssText = "position:absolute;border:2.5px solid #f76707;border-radius:10px;box-shadow:0 0 0 3px rgba(247,103,7,.18);"
          + "left:" + x + "px;top:" + y + "px;width:" + w + "px;height:" + h + "px";
        root.appendChild(b);
      }
      const d = 24, at = m.at || "tl";
      let bx = x - d / 2, by = y - d / 2;
      if (at.includes("r")) bx = x + w - d / 2;
      if (at.includes("b")) by = y + h - d / 2;
      if (at === "l") { bx = x - d - 4; by = y + h / 2 - d / 2; }
      if (at === "r") { bx = x + w + 4; by = y + h / 2 - d / 2; }
      const c = document.createElement("div");
      c.textContent = m.n;
      c.style.cssText = "position:absolute;width:" + d + "px;height:" + d + "px;border-radius:50%;background:#f76707;color:#fff;"
        + "font:700 14px/24px 'Noto Sans KR',sans-serif;text-align:center;box-shadow:0 1px 3px rgba(0,0,0,.35);border:2px solid #fff;"
        + "left:" + bx + "px;top:" + by + "px";
      root.appendChild(c);
    }
    return missing;
  })()`);
  const unmark = () => js(`document.getElementById("__gmarks")?.remove(), 1`);

  // 잘라 낼 영역(문서 좌표). sel 여러 개의 합집합 + 여백. 없으면 지금 보이는 화면 전체.
  const region = (sels, margin = 16) => js(`(() => {
    const rs = ${S(sels || [])}.flatMap((s) => [...document.querySelectorAll(s)].filter((e) => e.getClientRects().length).slice(0, 1))
      .map((e) => e.getBoundingClientRect());
    if (!rs.length) return { x: scrollX, y: scrollY, w: innerWidth, h: innerHeight };
    const l = Math.min(...rs.map((r) => r.left)), t = Math.min(...rs.map((r) => r.top));
    const rr = Math.max(...rs.map((r) => r.right)), b = Math.max(...rs.map((r) => r.bottom));
    const m = ${margin};
    return { x: Math.max(0, l + scrollX - m), y: Math.max(0, t + scrollY - m), w: rr - l + m * 2, h: b - t + m * 2 };
  })()`);

  const shots = [];
  /* name: 파일 이름, opts: { clip: [sel...] | {x,y,w,h} | null(화면), margin, marks } */
  async function shot(outDir, name, opts = {}) {
    mkdirSync(outDir, { recursive: true });
    await sleep(opts.wait ?? 450);
    if (opts.marks?.length) {
      const missing = await mark(opts.marks);
      if (missing.length) console.log("  ! 표시 못 함", name, missing.join(", "));
    }
    await sleep(150);
    let c = opts.clip;
    if (Array.isArray(c)) c = await region(c, opts.margin ?? 16);
    if (!c) c = await js(`({ x: scrollX, y: scrollY, w: innerWidth, h: innerHeight })`);
    const r = await send("Page.captureScreenshot", {
      format: "jpeg", quality: 90, captureBeyondViewport: true,
      clip: { x: c.x, y: c.y, width: c.w, height: c.h, scale: 1 },
    });
    if (!r.result?.data) throw new Error("캡처 실패 " + name + " " + JSON.stringify(r.error || {}));
    writeFileSync(join(outDir, name + ".jpg"), Buffer.from(r.result.data, "base64"));
    shots.push({ name, w: Math.round(c.w), h: Math.round(c.h) });
    console.log("shot", name, Math.round(c.w) + "x" + Math.round(c.h));
    await unmark();
  }

  const close = () => { try { ws.close(); } catch {} child.kill(); };
  return { send, js, type, click, clickSel, exists, go, api, mark, unmark, region, shot, shots, errors, close };
}
