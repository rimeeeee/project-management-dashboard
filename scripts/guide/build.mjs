// 가이드 HTML 을 만들고 Edge 로 PDF 인쇄합니다.
//   node build.mjs <msedge.exe> <shots 폴더> <출력 pdf> <앱 폴더(c:\사업관리 대시보드)>
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { launch, sleep } from "./lib.mjs";
import { TITLE, VERSION, DATE, CHAPTERS } from "./content.mjs";

const [, , exe, shotsDir, outPdf, appDir] = process.argv;
const font = pathToFileURL(join(appDir, "frontend/public/fonts/NotoSansKR-VF.ttf")).href;
const logo = pathToFileURL(join(appDir, "frontend/public/brand/logo.svg")).href;
const img = (n) => pathToFileURL(join(shotsDir, n + ".jpg")).href;
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
// **굵게**, [단추] 를 꾸밉니다
const inline = (s) => esc(s)
  .replace(/\*\*(.+?)\*\*/g, "<b>$1</b>")
  .replace(/\[([^\]]+)\]/g, '<span class="btn">$1</span>');

function block(b) {
  if (typeof b === "string") return `<p>${inline(b)}</p>`;
  if (b.fig) {
    if (!existsSync(join(shotsDir, b.fig + ".jpg"))) throw new Error("그림 없음: " + b.fig);
    const list = (b.items || []).map((t, i) =>
      `<li><span class="no">${i + 1}</span><span>${inline(t)}</span></li>`).join("");
    const cap = b.caption ? `<figcaption>${inline(b.caption)}</figcaption>` : "";
    if (b.side) {
      // 좁은 화면은 그림 옆에 설명을 둡니다
      return `<div class="figrow"><figure style="width:${b.width || "45%"}"><div class="shot"><img src="${img(b.fig)}" alt=""></div>${cap}</figure>
        ${list ? `<ol class="calls">${list}</ol>` : `<div class="calls">${(b.text || []).map((t) => `<p>${inline(t)}</p>`).join("")}</div>`}</div>`;
    }
    const w = b.width ? ` style="width:${b.width}"` : "";
    return `<div class="figblock"><figure><div class="shot"${w}><img src="${img(b.fig)}" alt=""></div>${cap}</figure>
      ${list ? `<ol class="calls">${list}</ol>` : ""}</div>`;
  }
  if (b.steps) return `<ol class="steps">${b.steps.map((t) => `<li>${inline(t)}</li>`).join("")}</ol>`;
  if (b.bullets) return `<ul class="bul">${b.bullets.map((t) => `<li>${inline(t)}</li>`).join("")}</ul>`;
  if (b.note) return `<div class="note"><b>${esc(b.title || "알아 두기")}</b>${
    (Array.isArray(b.note) ? b.note : [b.note]).map((t) => `<p>${inline(t)}</p>`).join("")}</div>`;
  if (b.table) return `<table class="tbl"><thead><tr>${b.table[0].map((h) => `<th>${inline(h)}</th>`).join("")}</tr></thead>
    <tbody>${b.table.slice(1).map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
  if (b.break) return `<div class="pb"></div>`;
  throw new Error("모르는 블록 " + JSON.stringify(b).slice(0, 80));
}

const toc = CHAPTERS.map((c, i) => `<li><span class="t">${i + 1}. ${esc(c.title)}</span>
  <ol>${c.sections.map((s, j) => `<li>${i + 1}.${j + 1} ${esc(s.title)}</li>`).join("")}</ol></li>`).join("");

const body = CHAPTERS.map((c, i) => `<section class="chap">
  <h1><span class="num">${i + 1}</span>${esc(c.title)}</h1>
  ${c.lead ? `<p class="lead">${inline(c.lead)}</p>` : ""}
  ${c.sections.map((s, j) => `<h2>${i + 1}.${j + 1}&nbsp; ${esc(s.title)}</h2>${s.body.map(block).join("\n")}`).join("\n")}
</section>`).join("\n");

const html = `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><title>${esc(TITLE)}</title>
<style>
@font-face{font-family:"Noto Sans KR";src:url("${font}") format("truetype");font-weight:100 900}
@page{size:A4;margin:16mm 17mm 18mm}
*{box-sizing:border-box}
html{-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{margin:0;font-family:"Noto Sans KR",sans-serif;font-size:10.2pt;line-height:1.72;color:#1f2633;word-break:keep-all;overflow-wrap:break-word}
b{font-weight:700;color:#111827}
.cover{height:257mm;display:flex;flex-direction:column;justify-content:center;padding:0 6mm;break-after:page;position:relative}
.cover img{width:34mm;margin-bottom:14mm}
.cover .k{font-size:12pt;color:#1b64da;font-weight:700;letter-spacing:.02em}
.cover h1{font-size:30pt;line-height:1.3;margin:4mm 0 6mm;font-weight:800;color:#111827}
.cover .v{font-size:11pt;color:#5b6475}
.cover .bar{position:absolute;left:6mm;right:6mm;bottom:10mm;border-top:1px solid #d6dbe4;padding-top:4mm;font-size:9pt;color:#7a8394}
.tocp{break-after:page}
.tocp h1{font-size:17pt;margin:0 0 7mm;font-weight:800}
.tocp > ol{list-style:none;padding:0;margin:0;columns:2;column-gap:12mm}
.tocp > ol > li{break-inside:avoid;margin:0 0 4.5mm}
.tocp .t{font-weight:700;font-size:11pt;color:#111827}
.tocp ol ol{list-style:none;padding:1mm 0 0 5mm;margin:0;color:#4b5563;font-size:9.6pt;line-height:1.8}
.chap{break-before:page}
h1{font-size:18pt;font-weight:800;margin:0 0 3mm;display:flex;align-items:center;gap:3.5mm;color:#111827}
h1 .num{display:inline-flex;align-items:center;justify-content:center;width:10mm;height:10mm;border-radius:2.6mm;background:#1b64da;color:#fff;font-size:14pt}
.lead{color:#4b5563;margin:0 0 6mm;padding-bottom:4mm;border-bottom:1px solid #e3e7ee}
h2{font-size:12.6pt;font-weight:800;margin:7mm 0 2.5mm;color:#111827;break-after:avoid}
p{margin:0 0 2.4mm}
figure{margin:3mm 0 3mm;break-inside:avoid}
figure .shot{margin:0 auto}
.figblock{break-inside:avoid}
.figrow{display:flex;gap:7mm;align-items:flex-start;margin:3mm 0 4mm;break-inside:avoid}
.figrow figure{flex:none;margin:0}
.figrow .shot{width:100%}
.figrow .calls{flex:1;margin:0;padding-top:1mm}
.shot{border:1px solid #d6dbe4;border-radius:2.4mm;overflow:hidden;background:#f2f4f7;box-shadow:0 .6mm 2mm rgba(17,24,39,.06)}
.shot img{display:block;width:100%}
figcaption{font-size:8.6pt;color:#7a8394;margin-top:1.6mm;text-align:center}
ol.calls{list-style:none;padding:0;margin:0 0 4mm;break-inside:avoid-page}
ol.calls li{display:flex;gap:2.6mm;margin:0 0 1.6mm;align-items:flex-start}
ol.calls .no{flex:none;width:5.2mm;height:5.2mm;border-radius:50%;background:#f76707;color:#fff;font-size:8.2pt;font-weight:700;display:inline-flex;align-items:center;justify-content:center;margin-top:.9mm}
ol.steps{margin:0 0 3mm;padding-left:6mm}
ol.steps li{margin:0 0 1.2mm;padding-left:1mm}
ul.bul{margin:0 0 3mm;padding-left:5mm}
ul.bul li{margin:0 0 1.1mm}
.btn{display:inline-block;padding:0 1.6mm;border:1px solid #c9d1de;border-radius:1.4mm;background:#f5f7fa;font-size:9pt;font-weight:600;line-height:1.55;color:#1f2633;white-space:nowrap}
.note{border-left:1.2mm solid #1b64da;background:#eef4fd;border-radius:0 2mm 2mm 0;padding:3mm 4mm;margin:3mm 0 4mm;break-inside:avoid}
.note > b{display:block;color:#1b64da;margin-bottom:1mm;font-size:9.6pt}
.note p{margin:0 0 1mm;font-size:9.6pt}
.tbl{width:100%;border-collapse:collapse;margin:2mm 0 4mm;font-size:9.4pt;break-inside:avoid}
.tbl th{background:#f2f4f7;font-weight:700;text-align:left;padding:2mm 2.6mm;border-bottom:1px solid #d6dbe4}
.tbl td{padding:2mm 2.6mm;border-bottom:1px solid #e8ebf0;vertical-align:top}
.pb{break-after:page}
</style></head><body>
<div class="cover">
  <img src="${logo}" alt="">
  <div class="k">사용자 가이드</div>
  <h1>${esc(TITLE)}</h1>
  <div class="v">버전 ${esc(VERSION)} · ${esc(DATE)}</div>
  <div class="bar">이 안내서의 화면은 설명을 위해 만든 예시 자료입니다. 실제 사업 · 계정과 관계없습니다.</div>
</div>
<div class="tocp"><h1>목차</h1><ol>${toc}</ol></div>
${body}
</body></html>`;

const htmlPath = outPdf.replace(/\.pdf$/i, ".html");
writeFileSync(htmlPath, html, "utf8");

const b = await launch(exe, { port: 9341, width: 1100, height: 1400, dpr: 1 });
await b.send("Page.navigate", { url: pathToFileURL(htmlPath).href });
await sleep(2500);
await b.js(`document.fonts.ready.then(() => Promise.all([...document.images].map((i) => i.decode().catch(() => 0)))).then(() => 1)`);
const footer = `<div style="width:100%;font-family:'Noto Sans KR',sans-serif;font-size:7.5pt;color:#8a93a3;padding:0 17mm;display:flex;justify-content:space-between">
  <span>${esc(TITLE)} 사용자 가이드</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>`;
const r = await b.send("Page.printToPDF", {
  printBackground: true, preferCSSPageSize: true, displayHeaderFooter: true,
  headerTemplate: "<span></span>", footerTemplate: footer,
});
if (!r.result?.data) throw new Error("PDF 실패 " + JSON.stringify(r.error || {}));
writeFileSync(outPdf, Buffer.from(r.result.data, "base64"));
console.log("pdf", outPdf, Math.round(Buffer.from(r.result.data, "base64").length / 1024) + "KB", "errors", JSON.stringify(b.errors));
b.close();
