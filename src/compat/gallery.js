// Static gallery generated from out/compatibility/report.json (real engine frames only).
const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const MODE_LABEL = { bangle2: "Bangle.js 2", original: "C16 Original", enhanced: "C16 Enhanced", adaptive: "C16 Adaptive" };

function card(r) {
  const ref = r.runs?.bangle2;
  const errors = [...new Set(Object.values(r.runs || {}).flatMap(run => run.errors || []))];
  const apis = [...new Set(Object.values(r.runs || {}).flatMap(run => run.missingApis || []))];
  const modeErrors = Object.entries(r.runs || {}).filter(([m, run]) => m !== "bangle2" && (run.errors || []).length && !(ref?.errors || []).length).map(([m]) => MODE_LABEL[m]);
  const shots = Object.entries(r.runs || {}).map(([mode, run]) => {
    const s = run.screenshots || {}; const data = Object.fromEntries(Object.entries(s).map(([k, v]) => [k, { n: v.name, b: v.blank }]));
    const first = s.initial || Object.values(s)[0];
    return `<figure data-shots='${esc(JSON.stringify(data))}' class="${mode === "bangle2" ? "ref" : ""}">${first ? `<img loading="lazy" src="../png/${esc(first.name)}" alt="${esc(r.id)} ${MODE_LABEL[mode]}">` : `<div class="noimg">no frame</div>`}<figcaption>${MODE_LABEL[mode]}<span class="blank"${first?.blank ? "" : " hidden"}> · blank</span></figcaption></figure>`;
  }).join("");
  const mem = ref?.memory ? `${ref.memory.usage}/${ref.memory.budget} vars` : "";
  return `<article data-status="${esc(r.status)}" data-type="${esc(r.type)}" data-render="${esc(ref?.render || r.status)}" data-search="${esc(`${r.id} ${r.name} ${r.type}`.toLowerCase())}">
<header>${r.icon ? `<img class="icon" src="../icons/${esc(r.icon)}" alt="">` : `<span class="icon"></span>`}<div><h2>${esc(r.name || r.id)}</h2><code>${esc(r.id)}</code> · ${esc(r.type)}</div></header>
<p class="badges"><span class="b ${esc(r.status)}">${esc(r.status)}</span><span class="b">${esc(ref?.render || r.kind)}</span>${mem ? `<span class="b">${esc(mem)}</span>` : ""}${r.cached ? "" : ""}</p>
<div class="shots">${shots}</div>
${errors.length || apis.length || modeErrors.length || (r.missingDependencies || []).length ? `<details><summary>Diagnostics</summary>${apis.length ? `<p>Missing/failed APIs: <code>${esc(apis.join(", "))}</code></p>` : ""}${modeErrors.length ? `<p>Errors only in: ${esc(modeErrors.join(", "))}</p>` : ""}${(r.missingDependencies || []).length ? `<p>Missing dependencies: ${esc(r.missingDependencies.join(", "))}</p>` : ""}${errors.slice(0, 6).map(e => `<pre>${esc(e)}</pre>`).join("")}</details>` : ""}
</article>`;
}

export function renderGallery(report) {
  const values = key => [...new Set(report.results.map(r => key(r)))].filter(Boolean).sort();
  const options = list => list.map(v => `<option>${esc(v)}</option>`).join("");
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>C16 compatibility gallery</title>
<style>
:root{--bg:#f5f5f2;--card:#fff;--fg:#1d1d1b;--muted:#6b6b66;--line:#ddd;--ok:#2e7d32;--warn:#b26a00;--bad:#c62828}
@media (prefers-color-scheme:dark){:root{--bg:#121212;--card:#1e1e1e;--fg:#eee;--muted:#a0a09a;--line:#333;--ok:#81c784;--warn:#ffb74d;--bad:#ef9a9a}}
body{margin:0;font:14px/1.4 system-ui,sans-serif;background:var(--bg);color:var(--fg)}
header.top{position:sticky;top:0;background:var(--bg);padding:12px 16px;border-bottom:1px solid var(--line);display:flex;flex-wrap:wrap;gap:8px;align-items:center;z-index:1}
header.top h1{font-size:16px;margin:0 12px 0 0}input,select{font:inherit;padding:4px 6px;background:var(--card);color:var(--fg);border:1px solid var(--line);border-radius:4px}
main{display:grid;grid-template-columns:repeat(auto-fill,minmax(330px,1fr));gap:12px;padding:16px}
article{background:var(--card);border:1px solid var(--line);border-radius:8px;padding:10px}
article header{display:flex;gap:8px;align-items:center}article h2{font-size:15px;margin:0}.icon{width:32px;height:32px;image-rendering:pixelated}
code{font-size:12px;color:var(--muted)}.badges{margin:6px 0}.b{display:inline-block;border:1px solid var(--line);border-radius:10px;padding:0 7px;margin-right:4px;font-size:12px}
.b.passed{color:var(--ok)}.b.degraded{color:var(--warn)}.b.failed,.b.not-runnable{color:var(--bad)}
.shots{display:flex;gap:4px}figure{margin:0;flex:1;min-width:0;text-align:center;cursor:zoom-in}figure img{width:100%;image-rendering:pixelated;background:#000;display:block}
figure.ref img{aspect-ratio:1}.noimg{aspect-ratio:240/280;display:grid;place-items:center;background:var(--line);color:var(--muted);font-size:11px}
figcaption{font-size:11px;color:var(--muted)}.blank{color:var(--bad)}details pre{white-space:pre-wrap;font-size:11px;background:var(--bg);padding:4px;margin:4px 0}
dialog{border:none;border-radius:8px;background:var(--card);color:var(--fg);padding:12px}dialog img{width:min(90vw,480px);image-rendering:pixelated}
.summary{color:var(--muted);font-size:12px}
</style>
<header class="top"><h1>C16 compatibility gallery</h1>
<input id="q" placeholder="Search apps" aria-label="Search apps">
<select id="status" aria-label="Status"><option value="">All statuses</option>${options(values(r => r.status))}</select>
<select id="type" aria-label="Type"><option value="">All types</option>${options(values(r => r.type))}</select>
<select id="render" aria-label="Render class"><option value="">All render classes</option>${options(values(r => r.runs?.bangle2?.render || r.status))}</select>
<select id="state" aria-label="Capture state">${report.steps.filter(s => s.action === "capture").map(s => `<option>${esc(s.label)}</option>`).join("")}</select>
<span class="summary" id="count"></span>
<span class="summary">${esc(report.engine)} · ${esc(report.generatedAt)} · ${esc(JSON.stringify(report.summary.status))}</span></header>
<main>${report.results.map(card).join("\n")}</main>
<dialog id="zoom"><img alt=""><p></p><form method="dialog"><button>Close</button></form></dialog>
<script>
const $=s=>document.querySelector(s),cards=[...document.querySelectorAll("article")];
function filter(){const q=$("#q").value.toLowerCase(),st=$("#status").value,ty=$("#type").value,re=$("#render").value;let n=0;
cards.forEach(a=>{const show=(!q||a.dataset.search.includes(q))&&(!st||a.dataset.status===st)&&(!ty||a.dataset.type===ty)&&(!re||a.dataset.render===re);a.hidden=!show;if(show)n++;});$("#count").textContent=n+" shown";}
function state(){const s=$("#state").value;document.querySelectorAll("figure[data-shots]").forEach(f=>{const d=JSON.parse(f.dataset.shots)[s],img=f.querySelector("img"),b=f.querySelector(".blank");if(img&&d){img.src="../png/"+d.n;}if(b)b.hidden=!(d&&d.b);});}
["#q","#status","#type","#render"].forEach(s=>$(s).addEventListener("input",filter));$("#state").addEventListener("input",state);
document.querySelector("main").addEventListener("click",e=>{const img=e.target.closest("figure")?.querySelector("img");if(!img)return;const z=$("#zoom");z.querySelector("img").src=img.src;z.querySelector("p").textContent=img.alt;z.showModal();});
filter();
</script></html>`;
}
