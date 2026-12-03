import * as fs from 'node:fs';
import * as path from 'node:path';
import type { AIReport, AnalysisRecord } from '../models/ReportingModels';
import { FAILURE_CATEGORIES } from '../models/ReportingModels';
import { ANALYSIS_CSS, renderAnalysisFragment } from './render';
import { escapeHtml, shortHash } from '../utils/text';

export const HTML_REPORT_FILE = 'index.html';

/** Stable anchor for a result, used for deep links from other reports: index.html#<anchor>. */
export function anchorFor(key: string): string {
  return 't-' + shortHash(key, 12);
}

const CSS = `
:root{--surface:#ffffff;--surface-2:#f6f8fa;--border:#d0d7de;--text:#191919;--text-2:#666666;--bar:#257de0;--good:#0aac23;--warning:#fbb315;--critical:#dc3c3d;--neutral:#8c959f}
@media (prefers-color-scheme: dark){:root{--surface:#191919;--surface-2:#222426;--border:#3a3f44;--text:#efefef;--text-2:#9c9c9c;--bar:#338ced}
 .aifa{color:var(--text)!important}.aifa pre{background:#111!important;border-color:var(--border)!important}.aifa dt,.aifa .meta,.aifa .refs,.aifa .legend{color:var(--text-2)!important}
 .aifa .b-fact{background:#12361b;color:#7ee28f}.aifa .b-hypothesis{background:#3d3200;color:#f5d36b}.aifa .b-undetermined{background:#30363d;color:#c9d1d9}.aifa .cat{background:#3d2410;color:#ffb37a;border-color:#6b3d17}}
*{box-sizing:border-box}
body{margin:0;background:var(--surface);color:var(--text);font:14px/1.5 -apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif}
header{padding:20px 24px 8px}
h1{margin:0;font-size:22px}
.sub{color:var(--text-2);font-size:12px;margin-top:4px}
main{padding:0 24px 40px;max-width:1280px}
section{margin-top:22px}
section>h2{font-size:16px;margin:0 0 10px}
.tiles{display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:12px}
.tile{border:1px solid var(--border);border-radius:8px;padding:12px 14px;background:var(--surface)}
.tile .v{font-size:28px;font-weight:600;line-height:1.1}
.tile .l{color:var(--text-2);font-size:12px;display:flex;align-items:center;gap:6px}
.dot{width:8px;height:8px;border-radius:50%;display:inline-block}
.bars{display:grid;grid-template-columns:minmax(180px,240px) 1fr 48px;gap:6px 12px;align-items:center}
.bars .name{font-size:13px}
.bars .track{height:14px;position:relative}
.bars .fill{height:14px;background:var(--bar);border-radius:0 4px 4px 0;min-width:2px}
.bars .fill.zero{background:transparent}
.bars .n{font-variant-numeric:tabular-nums;color:var(--text);text-align:right;font-size:13px}
.bars .row{display:contents}
.bars .row:hover .name{text-decoration:underline}
table{border-collapse:collapse;width:100%;font-size:13px}
th,td{border-bottom:1px solid var(--border);padding:6px 8px;text-align:left;vertical-align:top}
th{color:var(--text-2);font-weight:600}
.filters{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin-bottom:12px}
.filters input,.filters select{padding:6px 8px;border:1px solid var(--border);border-radius:6px;background:var(--surface);color:var(--text);font:inherit}
.filters input{min-width:260px}
.count{color:var(--text-2);font-size:12px}
details.failure{border:1px solid var(--border);border-radius:8px;margin-bottom:10px;background:var(--surface)}
details.failure>summary{cursor:pointer;padding:10px 14px;display:flex;gap:10px;align-items:center;flex-wrap:wrap;list-style:none}
details.failure>summary::-webkit-details-marker{display:none}
details.failure>summary::before{content:'▸';color:var(--text-2)}
details.failure[open]>summary::before{content:'▾'}
details.failure .body{padding:4px 16px 14px;border-top:1px solid var(--border)}
.tname{font-weight:600}
.tpath{color:var(--text-2);font-size:12px;width:100%;padding-left:18px}
.pill{font-size:11px;padding:1px 8px;border-radius:10px;border:1px solid var(--border);color:var(--text-2)}
.pill.cat{border-color:#ffd8b5;background:#fff1e5;color:#953800}
@media (prefers-color-scheme: dark){.pill.cat{background:#3d2410;color:#ffb37a;border-color:#6b3d17}}
.status{display:inline-flex;align-items:center;gap:4px;font-size:12px;font-weight:600}
.empty{color:var(--text-2);font-style:italic}
.notice{border:1px solid var(--border);background:var(--surface-2);border-radius:8px;padding:8px 12px;font-size:12px;color:var(--text-2)}
`;

const SCRIPT = `
(function(){
  var q=document.getElementById('f-text'),c=document.getElementById('f-cat'),p=document.getElementById('f-project'),s=document.getElementById('f-source');
  var items=[].slice.call(document.querySelectorAll('details.failure')),cnt=document.getElementById('f-count');
  function apply(){
    var t=(q.value||'').toLowerCase(),n=0;
    items.forEach(function(el){
      var ok=(!t||el.getAttribute('data-search').indexOf(t)>=0)&&(!c.value||el.getAttribute('data-category')===c.value)&&(!p.value||el.getAttribute('data-project')===p.value)&&(!s.value||el.getAttribute('data-source')===s.value);
      el.style.display=ok?'':'none'; if(ok)n++;
    });
    cnt.textContent=n+' of '+items.length+' shown';
  }
  [q,c,p,s].forEach(function(el){el&&el.addEventListener('input',apply);});
  document.querySelectorAll('[data-filter-cat]').forEach(function(el){el.addEventListener('click',function(){c.value=el.getAttribute('data-filter-cat');apply();document.getElementById('failures').scrollIntoView();});});
  function openHash(){var h=location.hash.slice(1);if(!h)return;var el=document.getElementById(h);if(el&&el.tagName==='DETAILS'){el.open=true;el.scrollIntoView();}}
  window.addEventListener('hashchange',openHash);openHash();apply();
})();
`;

function tile(label: string, value: number | string, color?: string, icon?: string): string {
  return `<div class="tile"><div class="v">${escapeHtml(value)}</div><div class="l">${color ? `<span class="dot" style="background:${color}" aria-hidden="true"></span>` : ''}${icon ? `<span aria-hidden="true">${icon}</span>` : ''}${escapeHtml(label)}</div></div>`;
}

function failureCard(r: AnalysisRecord): string {
  const search = [r.title, r.titlePath.join(' '), r.file, r.analysis.classification, r.analysis.failureDetails.errorMessage.split('\n')[0]].join(' ').toLowerCase();
  return `<details class="failure" id="${anchorFor(r.key)}" data-category="${escapeHtml(r.analysis.classification)}" data-project="${escapeHtml(r.projectName)}" data-source="${r.source}" data-search="${escapeHtml(search)}">
<summary><span class="status" style="color:var(--critical)"><span aria-hidden="true">✖</span>Failed</span><span class="tname">${escapeHtml(r.title)}</span><span class="pill cat">${escapeHtml(r.analysis.classification)}</span>${r.projectName ? `<span class="pill">${escapeHtml(r.projectName)}</span>` : ''}<span class="pill">${r.source === 'ai' ? (r.reusedFrom ? 'AI (reused)' : 'AI') : 'Rules'}</span>${r.retry ? `<span class="pill">retry #${r.retry}</span>` : ''}<span class="pill">${escapeHtml(r.groupId)}</span>
<span class="tpath">${escapeHtml(r.titlePath.join(' › '))}</span></summary>
<div class="body">${renderAnalysisFragment(r)}</div></details>`;
}

export function renderHTMLReport(report: AIReport, title: string): string {
  const s = report.stats;
  const maxCat = Math.max(1, ...Object.values(report.categories));
  const projects = [...new Set(report.failures.map(f => f.projectName).filter(Boolean))].sort();
  const aiLine = report.ai.enabled
    ? `AI: ${escapeHtml(report.ai.provider ?? '')} · ${escapeHtml(report.ai.model ?? '')} · ${report.ai.analyzed} analyzed by AI${report.ai.reused ? `, ${report.ai.reused} reused from identical failures` : ''}, ${report.ai.fallbacks} by rules`
    : 'AI analysis disabled — rule-based analysis only';

  const catBars = FAILURE_CATEGORIES.map(cat => {
    const n = report.categories[cat] ?? 0;
    const w = Math.round((n / maxCat) * 100);
    return `<div class="row" title="${escapeHtml(cat)}: ${n} failure${n === 1 ? '' : 's'}"><div class="name">${n ? `<a href="#failures" data-filter-cat="${escapeHtml(cat)}">${escapeHtml(cat)}</a>` : escapeHtml(cat)}</div><div class="track"><div class="fill${n ? '' : ' zero'}" style="width:${w}%"></div></div><div class="n">${n}</div></div>`;
  }).join('');

  const groups = report.groups.filter(g => g.count > 1);
  const groupsHtml = groups.length
    ? `<table><thead><tr><th>Group</th><th>Tests</th><th>Category</th><th>Representative error</th></tr></thead><tbody>${groups
        .map(g => `<tr><td>${escapeHtml(g.groupId)}</td><td>${g.count}</td><td>${escapeHtml(g.category)}</td><td>${escapeHtml(g.sampleMessage.slice(0, 220))}</td></tr>`)
        .join('')}</tbody></table>`
    : '<p class="empty">No duplicate failures: every failure has a distinct error signature.</p>';

  const rootHtml = report.rootCauseSummary.length
    ? `<table><thead><tr><th>Category</th><th>Failures</th><th>Most common root causes</th></tr></thead><tbody>${report.rootCauseSummary
        .map(r => `<tr><td>${escapeHtml(r.category)}</td><td>${r.count}</td><td><ul style="margin:0;padding-left:18px">${r.topCauses.map(c => `<li>${escapeHtml(c)}</li>`).join('')}</ul></td></tr>`)
        .join('')}</tbody></table>`
    : '<p class="empty">No failures.</p>';

  const flakyHtml = report.flakyTests.length
    ? `<table><thead><tr><th>Test</th><th>Project</th><th>Attempts</th><th>Errors before passing</th></tr></thead><tbody>${report.flakyTests
        .map(f => `<tr><td>${escapeHtml(f.titlePath.join(' › '))}</td><td>${escapeHtml(f.projectName)}</td><td>${f.attempts}</td><td>${escapeHtml(f.failedAttemptErrors.join(' | ').slice(0, 300))}</td></tr>`)
        .join('')}</tbody></table>`
    : '<p class="empty">No flaky tests.</p>';

  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)}</title><style>${ANALYSIS_CSS}${CSS}</style></head>
<body>
<header><h1>${escapeHtml(title)}</h1>
<div class="sub">Generated ${escapeHtml(report.generatedAt.replace('T', ' ').slice(0, 19))} UTC · run status: ${escapeHtml(s.status)} · duration ${(s.durationMs / 1000).toFixed(1)}s · ${aiLine}</div></header>
<main>
<section aria-label="Summary"><div class="tiles">
${tile('Total tests', s.total)}
${tile('Passed', s.passed, 'var(--good)', '✔')}
${tile('Failed', s.failed, 'var(--critical)', '✖')}
${tile('Flaky', s.flaky, 'var(--warning)', '⚠')}
${tile('Skipped', s.skipped, 'var(--neutral)', '⤼')}
${s.interrupted ? tile('Interrupted', s.interrupted, 'var(--neutral)', '■') : ''}
</div></section>
${report.ai.errors.length ? `<section><div class="notice"><strong>AI notices:</strong> ${escapeHtml(report.ai.errors.slice(0, 5).join(' · '))}${report.ai.errors.length > 5 ? ` (+${report.ai.errors.length - 5} more)` : ''}</div></section>` : ''}
<section><h2>Failures by category</h2><div class="bars" role="table" aria-label="Failures by category">${catBars}</div></section>
<section><h2>Root cause summary</h2>${rootHtml}</section>
<section><h2>Similar failures (grouped by error signature)</h2>${groupsHtml}</section>
<section><h2>Flaky tests (failed, then passed on retry)</h2>${flakyHtml}</section>
<section id="failures"><h2>Failed tests — AI failure analysis</h2>
<div class="filters">
<input id="f-text" type="search" placeholder="Filter by test name, file or error…" aria-label="Filter by test name">
<select id="f-cat" aria-label="Failure category"><option value="">All categories</option>${FAILURE_CATEGORIES.map(c => `<option>${escapeHtml(c)}</option>`).join('')}</select>
<select id="f-project" aria-label="Project"><option value="">All projects</option>${projects.map(p => `<option>${escapeHtml(p)}</option>`).join('')}</select>
<select id="f-source" aria-label="Analysis source"><option value="">AI and rules</option><option value="ai">AI</option><option value="rules">Rules</option></select>
<span class="count" id="f-count"></span></div>
${report.failures.length ? report.failures.map(failureCard).join('\n') : '<p class="empty">No failed tests in this run.</p>'}
</section>
<section><div class="notice">Evidence sent to the AI provider in this run: ${report.evidenceSent.length ? escapeHtml(report.evidenceSent.join(', ')) : 'none'}. "Confirmed" statements come from execution evidence; "AI hypothesis" statements are inferences to verify.</div></section>
</main>
<script>${SCRIPT}</script>
</body></html>`;
}

export async function writeHTMLReport(report: AIReport, outputDir: string, title: string): Promise<string> {
  await fs.promises.mkdir(outputDir, { recursive: true });
  const file = path.join(outputDir, HTML_REPORT_FILE);
  await fs.promises.writeFile(file, renderHTMLReport(report, title), 'utf8');
  return file;
}
