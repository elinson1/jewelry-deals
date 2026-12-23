// Builds spec.html from spec.md. Run: node build-spec.mjs
import { readFileSync, writeFileSync } from 'node:fs';
const here = (f) => new URL(f, import.meta.url);
const lines = readFileSync(here('spec.md'), 'utf8').replace(/\r/g, '').split('\n');

const esc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const inline = (t) => t.split(/(`[^`]+`)/).map((part) => part.startsWith('`')
  ? `<code dir="ltr">${esc(part.slice(1, -1))}</code>`
  : esc(part)
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/\$[\d,.]*\d/g, '<bdi dir="ltr">$&</bdi>')
      .replace(/\([a-z_ /]+\)/g, '<bdi dir="ltr">$&</bdi>')
      .replace(/🔹/g, '<span class="prop">הצעה</span>')).join('');

const diagram = `<figure class="arch" aria-label="תרשים ארכיטקטורה">
<div class="node"><b>טלפון, אייפד או מחשב</b><span>דפדפן</span></div><div class="arrow"></div>
<div class="node"><b>Cloudflare Access</b><span>כניסה עם קוד למייל</span></div><div class="arrow"></div>
<div class="node main"><b>Cloudflare Worker</b><span>אתר + API</span></div><div class="arrow"></div>
<div class="stack"><div class="node"><b>D1</b><span>נתונים</span></div><div class="node"><b>R2</b><span>תמונות</span></div><div class="node ext"><b>בנק ישראל</b><span>שער יציג</span></div></div>
</figure>`;

const chips = { 'חובה': 'req', 'בחירה': 'opt', 'מותנה': 'cond' };
const cells = (l) => l.trim().slice(1, -1).split('|').map((c) => c.trim());
const toc = [], out = [];
let title = '', i = 0, open = false;

while (i < lines.length) {
  const l = lines[i];
  let m;
  if (!l.trim()) { i++; continue; }
  if ((m = l.match(/^(#{1,3}) (.+)/))) {
    if (m[1].length === 1) title = m[2];
    else if (m[1].length === 2) {
      const id = 's' + (toc.length + 1);
      toc.push(`<li><a href="#${id}">${inline(m[2])}</a></li>`);
      out.push(`${open ? '</section>' : ''}<section id="${id}"><h2>${inline(m[2])}</h2>`);
      open = true;
    } else out.push(`<h3>${inline(m[2])}</h3>`);
    i++;
  } else if (l.startsWith('```')) {
    i++; while (!lines[i].startsWith('```')) i++;
    i++; out.push(diagram);
  } else if (l.startsWith('|')) {
    const rows = []; while (lines[i]?.startsWith('|')) rows.push(cells(lines[i++]));
    const [head, , ...body] = rows;
    const tr = (r) => {
      const group = r[0] === '' && r[1].startsWith('**');
      if (group) return `<tr class="group"><th colspan="${head.length}" scope="colgroup">${inline(r[1])} <small>${inline(r[3] ?? '')}</small></th></tr>`;
      return `<tr>${r.map((c) => `<td>${chips[c] ? `<span class="chip ${chips[c]}">${c}</span>` : inline(c)}</td>`).join('')}</tr>`;
    };
    out.push(`<div class="table${head[0] === '#' ? ' fields' : ''}" tabindex="0"><table><thead><tr>${head.map((h) => `<th scope="col">${inline(h)}</th>`).join('')}</tr></thead><tbody>${body.map(tr).join('')}</tbody></table></div>`);
  } else if (/^(- |\d+\. )/.test(l)) {
    const tag = l.startsWith('- ') ? 'ul' : 'ol', re = tag === 'ul' ? /^- / : /^\d+\. /, items = [];
    while (re.test(lines[i] ?? '')) items.push(lines[i++].replace(re, ''));
    const check = items[0].startsWith('[ ] ');
    out.push(`<${tag}${check ? ' class="check"' : ''}>${items.map((t) => `<li>${inline(t.replace(/^\[ \] /, ''))}</li>`).join('')}</${tag}>`);
  } else { out.push(`<p>${inline(l)}</p>`); i++; }
}
if (open) out.push('</section>');
const firstSection = out.findIndex((x) => x.startsWith('<section'));
const intro = out.splice(0, firstSection).join('\n');

const css = `
:root{--ink:#1d2736;--soft:#566274;--line:#dde3ea;--navy:#12284c;--teal:#0f737b;--tint:#f3f7fa;color-scheme:light}
*{box-sizing:border-box}html{scroll-behavior:smooth;scroll-padding-top:24px}
body{margin:0;background:#fff;color:var(--ink);font:17px/1.7 "Segoe UI",Heebo,Arial,sans-serif}
.page{display:grid;grid-template-columns:250px minmax(0,860px);gap:56px;max-width:1230px;margin:auto;padding:40px 32px 96px}
nav{position:sticky;top:24px;align-self:start;max-height:calc(100vh - 48px);overflow:auto;font-size:15px}
nav summary{font-weight:600;color:var(--navy);cursor:pointer;padding:4px 10px}
nav ul{list-style:none;margin:8px 0 0;padding:0}nav li{margin:0}
nav a{display:block;padding:5px 10px;border-radius:6px;color:var(--soft);text-decoration:none}
nav a:hover{background:var(--tint);color:var(--navy)}nav a.on{background:#e3f0f3;color:var(--navy);font-weight:600}
a:focus-visible,.table:focus-visible,summary:focus-visible{outline:2px solid var(--teal);outline-offset:2px}
h1{font-size:34px;line-height:1.25;color:var(--navy);margin:0 0 12px;text-wrap:balance}
h2{font-size:25px;line-height:1.3;color:var(--navy);margin:56px 0 14px;padding-top:20px;border-top:1px solid var(--line)}
h3{font-size:19px;color:var(--teal);margin:30px 0 8px}
strong{font-weight:700;unicode-bidi:isolate}p{margin:0 0 12px}header p{color:var(--soft)}
ul,ol{margin:0 0 16px;padding-inline-start:24px}li{margin:5px 0}li::marker{color:var(--teal)}
code{font:14px/1.5 Consolas,monospace;background:var(--tint);border:1px solid var(--line);border-radius:4px;padding:1px 5px;unicode-bidi:isolate;overflow-wrap:anywhere}
.table{overflow-x:auto;margin:14px 0 20px;border:1px solid var(--line);border-radius:8px}
table{border-collapse:collapse;width:100%;font-size:15.5px;line-height:1.55}
th,td{text-align:start;vertical-align:top;padding:9px 13px;border-bottom:1px solid var(--line)}
tbody tr:last-child td{border-bottom:0}thead th{background:var(--navy);color:#fff;font-weight:600;white-space:nowrap}
.group th{background:#e3f0f3;color:var(--navy)}.group small{font-weight:400;color:var(--soft);font-size:14px;margin-inline-start:8px}
.fields td:first-child{color:var(--soft);white-space:nowrap}.fields td:nth-child(2){font-weight:600;min-width:150px}
.chip,.prop{display:inline-block;border-radius:4px;padding:0 8px;font-size:13.5px;font-weight:600;white-space:nowrap}
.req{background:#12284c;color:#fff}.cond{background:#fdf0d2;color:#6b4700}.opt{background:#eef1f4;color:#4b5666}
.prop{background:#d9eff0;color:#0b5a61}
.check{list-style:none;padding:0}.check li{position:relative;padding-inline-start:30px}
.check li::before{content:"";position:absolute;inset-inline-start:2px;top:7px;width:15px;height:15px;border:2px solid var(--teal);border-radius:3px}
.arch{display:flex;align-items:center;margin:18px 0 24px;padding:22px;background:var(--tint);border-radius:8px}
.node{flex:1;background:#fff;border:1px solid #b9c6d3;border-radius:6px;padding:10px;text-align:center;line-height:1.4;font-size:15px}
.node b,.node span{display:block}.node span{color:var(--soft);font-size:13.5px}.node.main{background:var(--navy);border-color:var(--navy);color:#fff}.node.main span{color:#d5e3f0}
.node.ext{border-style:dashed}.stack{flex:1;display:grid;gap:8px}
.arrow{flex:0 0 30px;height:2px;background:var(--teal);position:relative;margin:0 5px}
.arrow::after{content:"";position:absolute;left:0;top:-4px;border:5px solid transparent;border-right-color:var(--teal);border-left:0}
@media(max-width:900px){.page{display:block;padding:20px 16px 64px}nav{position:static;max-height:none;margin-bottom:28px;border:1px solid var(--line);border-radius:8px;padding:8px}h1{font-size:27px}h2{font-size:22px;margin-top:40px}
.arch{flex-direction:column;align-items:stretch}.stack,.node{flex:none}.arrow{flex:none;width:2px;height:24px;margin:5px auto}.arrow::after{left:-4px;top:auto;bottom:0;border:5px solid transparent;border-top-color:var(--teal);border-bottom:0}}
@media(max-width:600px){.fields thead{display:none}.fields table,.fields tbody{display:block}.fields tr{display:grid;grid-template-columns:38px 1fr auto;border-bottom:1px solid var(--line);padding:9px 12px}.fields tr:last-child{border:0}
.fields tr.group{display:block;padding:0}.fields .group th{display:block;border:0}.fields td{border:0;padding:0}.fields td:nth-child(2){min-width:0}.fields td:nth-child(4){grid-column:2/-1;color:var(--soft)}}
@media print{nav{display:none}.page{display:block;padding:0}body{font-size:11pt}h2,h3{break-after:avoid}tr,.arch{break-inside:avoid}.table{overflow:visible}*{print-color-adjust:exact}}
@media(prefers-reduced-motion:reduce){html{scroll-behavior:auto}}`;

const js = `const d=document.querySelector('nav details');if(innerWidth<=900)d.open=false;
const links=[...document.querySelectorAll('nav a')],secs=[...document.querySelectorAll('section')];
const mark=()=>{let c=secs.findLastIndex(s=>s.getBoundingClientRect().top<140);if(innerHeight+scrollY>=document.body.scrollHeight-4)c=secs.length-1;links.forEach((a,i)=>{a.classList.toggle('on',i===c);i===c?a.setAttribute('aria-current','true'):a.removeAttribute('aria-current')})};
addEventListener('scroll',mark,{passive:true});mark();`;

writeFileSync(here('spec.html'), `<!DOCTYPE html>
<html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>${css}</style></head>
<body><div class="page"><nav aria-label="תוכן העניינים"><details open><summary>תוכן העניינים</summary><ul>${toc.join('')}</ul></details></nav>
<main><header><h1>${inline(title)}</h1>${intro}</header>
${out.join('\n')}
</main></div><script>${js}</script></body></html>
`);
