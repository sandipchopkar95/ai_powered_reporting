import type { AnalysisRecord, Statement } from '../models/ReportingModels';
import { escapeHtml } from '../utils/text';

const BASIS_LABEL: Record<Statement['basis'], string> = {
  fact: 'Confirmed',
  hypothesis: 'AI hypothesis',
  undetermined: 'Undetermined',
};

function sourceLabel(r: AnalysisRecord): string {
  if (r.source === 'ai' && r.reusedFrom) return `AI analysis reused from identical failure "${r.reusedFrom.title}" (same error at the same location; no separate AI call)`;
  if (r.source === 'ai') return `AI analysis (${r.provider ?? 'provider'}${r.model ? ` · ${r.model}` : ''})`;
  return `Rule-based analysis (AI not used${r.aiError ? `: ${r.aiError}` : ''})`;
}

function mdStatement(s: Statement): string {
  const refs = s.evidenceRefs?.length ? ` (evidence: ${s.evidenceRefs.join(', ')})` : '';
  return `[${BASIS_LABEL[s.basis]}] ${s.text}${refs}`;
}

/**
 * Plain-text rendering (markdown-compatible headings and lists, no inline markup), because
 * Playwright HTML and Reporting-Labs display text attachments verbatim.
 */
export function renderAnalysisText(r: AnalysisRecord): string {
  const a = r.analysis;
  const lines: string[] = [];
  lines.push(`# AI Failure Analysis — ${a.testCaseName}`);
  lines.push('');
  lines.push(`Source: ${sourceLabel(r)}`);
  lines.push(`Classification: ${a.classification} (confidence ${Math.round(a.confidence * 100)}%)`);
  lines.push(`Test: ${r.titlePath.join(' › ')}${r.retry ? ` · analyzed attempt: retry #${r.retry}` : ''}`);
  lines.push(`Legend: [Confirmed] = taken from execution evidence · [AI hypothesis] = inferred, verify before acting · [Undetermined] = not in the evidence`);
  lines.push('');
  lines.push('## A. Test case understanding');
  lines.push(`- Objective: ${mdStatement(a.objective)}`);
  lines.push(`- Scenario: ${mdStatement(a.scenario)}`);
  lines.push('- Steps executed:');
  if (a.steps.length) a.steps.forEach((s, i) => lines.push(`  ${i + 1}. ${mdStatement(s)}`));
  else lines.push('  (no steps recorded)');
  lines.push(`- Expected result: ${mdStatement(a.expectedResult)}`);
  lines.push(`- Actual result: ${mdStatement(a.actualResult)}`);
  lines.push('');
  lines.push('## B. Failure analysis');
  lines.push(`- Failure point: ${mdStatement(a.failurePoint)}`);
  lines.push(`- Root cause: ${mdStatement(a.rootCause)}`);
  lines.push(`- Classification: ${a.classification}`);
  lines.push('- Suggested resolution:');
  if (a.suggestedResolution.length) a.suggestedResolution.forEach((s, i) => lines.push(`  ${i + 1}. ${mdStatement(s)}`));
  else lines.push('  (none)');
  lines.push('');
  lines.push('## Failure details [Confirmed]');
  lines.push(a.failureDetails.errorMessage);
  if (a.failureDetails.stackExcerpt) {
    lines.push('');
    lines.push(a.failureDetails.stackExcerpt);
  }
  lines.push('');
  lines.push('## Evidence');
  if (a.evidence.length) a.evidence.forEach(e => lines.push(`- ${e.name} (${e.type})`));
  else lines.push('- (no attachments)');
  lines.push('');
  lines.push(`Key: ${r.key} · Group: ${r.groupId}`);
  return lines.join('\n');
}

export const ANALYSIS_CSS = `
.aifa{font:14px/1.5 -apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#1f2328}
.aifa h2{font-size:16px;margin:18px 0 8px;border-bottom:1px solid #d0d7de;padding-bottom:4px}
.aifa h1{font-size:18px;margin:0 0 6px}
.aifa .meta{color:#57606a;font-size:12px;margin-bottom:10px}
.aifa .chip{display:inline-block;padding:1px 8px;border-radius:10px;font-size:12px;font-weight:600;margin-right:6px;border:1px solid transparent}
.aifa .cat{background:#fff1e5;color:#953800;border-color:#ffd8b5}
.aifa .b-fact{background:#dafbe1;color:#116329}
.aifa .b-hypothesis{background:#fff8c5;color:#7d4e00}
.aifa .b-undetermined{background:#eaeef2;color:#57606a}
.aifa dl{display:grid;grid-template-columns:170px 1fr;gap:6px 14px;margin:0}
.aifa dt{font-weight:600;color:#57606a}
.aifa dd{margin:0}
.aifa ol{margin:4px 0;padding-left:22px}
.aifa pre{background:#f6f8fa;border:1px solid #d0d7de;border-radius:6px;padding:10px;overflow:auto;white-space:pre-wrap;font-size:12px}
.aifa .refs{color:#57606a;font-size:11px}
.aifa .legend{font-size:12px;color:#57606a;margin:6px 0 0}
.aifa .warn{background:#fff8c5;border:1px solid #d4a72c;border-radius:6px;padding:6px 10px;font-size:12px;margin:8px 0}
`;

function htmlStatement(s: Statement): string {
  const refs = s.evidenceRefs?.length ? ` <span class="refs">evidence: ${escapeHtml(s.evidenceRefs.join(', '))}</span>` : '';
  return `<span class="chip b-${s.basis}">${BASIS_LABEL[s.basis]}</span>${escapeHtml(s.text)}${refs}`;
}

/** HTML fragment for one analysis (no <html> wrapper). Used in the standalone report. */
export function renderAnalysisFragment(r: AnalysisRecord): string {
  const a = r.analysis;
  const list = (items: Statement[], empty: string) => (items.length ? `<ol>${items.map(s => `<li>${htmlStatement(s)}</li>`).join('')}</ol>` : `<em>${empty}</em>`);
  return `<div class="aifa">
<div class="meta"><span class="chip cat">${escapeHtml(a.classification)}</span>confidence ${Math.round(a.confidence * 100)}% · ${escapeHtml(sourceLabel(r))}${r.retry ? ` · analyzed attempt: retry #${r.retry}` : ''}</div>
${r.source !== 'ai' && r.aiError ? `<div class="warn">AI analysis was not available for this test (${escapeHtml(r.aiError)}). The analysis below comes from the built-in rules.</div>` : ''}
<h2>A. Test case understanding</h2>
<dl>
<dt>Objective</dt><dd>${htmlStatement(a.objective)}</dd>
<dt>Scenario</dt><dd>${htmlStatement(a.scenario)}</dd>
<dt>Steps executed</dt><dd>${list(a.steps, 'No steps recorded')}</dd>
<dt>Expected result</dt><dd>${htmlStatement(a.expectedResult)}</dd>
<dt>Actual result</dt><dd>${htmlStatement(a.actualResult)}</dd>
</dl>
<h2>B. Failure analysis</h2>
<dl>
<dt>Failure point</dt><dd>${htmlStatement(a.failurePoint)}</dd>
<dt>Root cause</dt><dd>${htmlStatement(a.rootCause)}</dd>
<dt>Classification</dt><dd>${escapeHtml(a.classification)}</dd>
<dt>Suggested resolution</dt><dd>${list(a.suggestedResolution, 'None')}</dd>
<dt>Failure details</dt><dd><span class="chip b-fact">Confirmed</span><pre>${escapeHtml(a.failureDetails.errorMessage)}${a.failureDetails.stackExcerpt ? '\n\n' + escapeHtml(a.failureDetails.stackExcerpt) : ''}</pre></dd>
<dt>Evidence</dt><dd>${a.evidence.length ? `<ul>${a.evidence.map(e => `<li>${escapeHtml(e.name)} <span class="refs">(${escapeHtml(e.type)})</span></li>`).join('')}</ul>` : '<em>No attachments</em>'}</dd>
</dl>
<p class="legend">Confirmed = taken from execution evidence · AI hypothesis = inferred, verify before acting · Undetermined = not in the evidence · key ${escapeHtml(r.key)}</p>
</div>`;
}

/** Standalone HTML document for one analysis (used as the per-test text/html attachment). */
export function renderAnalysisHtmlDocument(r: AnalysisRecord): string {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>AI Failure Analysis — ${escapeHtml(r.title)}</title><style>body{margin:16px}${ANALYSIS_CSS}</style></head><body><div class="aifa"><h1>AI Failure Analysis — ${escapeHtml(r.analysis.testCaseName)}</h1><div class="meta">${escapeHtml(r.titlePath.join(' › '))}</div></div>${renderAnalysisFragment(r)}</body></html>`;
}
