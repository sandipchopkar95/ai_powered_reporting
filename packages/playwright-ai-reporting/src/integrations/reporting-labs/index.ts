/**
 * Reporting-Labs integration (verified against reporting-labs 0.6.26 source).
 *
 * Reporting-Labs builds its report in onEnd and renders text/* attachments inline as text
 * (up to 20,000 chars). With the AI reporter listed BEFORE 'reporting-labs', each failed test's
 * detail view shows the "AI Failure Analysis" attachment (markdown text) — no extra setup.
 *
 * Reporting-Labs also supports report-level `sections: { title, html }[]`. This helper builds a
 * section that links to the standalone AI report, for teams that want a visible entry point:
 *
 *   ['reporting-labs', { sections: [aiReportSection({ href: '../ai-failure-report/index.html' })] }]
 */
export function aiReportSection(opts: { href?: string; title?: string } = {}): { title: string; html: string } {
  const href = (opts.href ?? '../ai-failure-report/index.html').replace(/"/g, '%22');
  return {
    title: opts.title ?? 'AI Failure Analysis',
    html: `<p>AI analysis of failed tests is attached to each failed test (attachment "AI Failure Analysis").</p><p><a href="${href}" target="_blank" rel="noreferrer">Open the full AI Failure Analysis report</a> (categories, grouped failures, root-cause summary, filters).</p>`,
  };
}
