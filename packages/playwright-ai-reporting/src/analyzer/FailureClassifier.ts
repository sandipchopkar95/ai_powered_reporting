import type { CollectedTest } from '../models/FailureModels';
import type { FailureAnalysis, FailureCategory, Statement } from '../models/ReportingModels';
import { UNDETERMINED_TEXT } from '../models/ReportingModels';
import { stripAnsi, trimStack } from '../utils/text';
import { isPageSnapshot } from '../collectors/AttachmentCollector';
import type { ModelAnalysis } from './validate';

interface Rule {
  category: FailureCategory;
  test: RegExp;
  cause: string;
  confidence: number;
  resolutions: string[];
}

/** Ordered: first match wins. All results are hypotheses derived from error-message patterns. */
const RULES: Rule[] = [
  {
    category: 'Configuration Issue',
    test: /Executable doesn't exist|Please run the following command to download new browsers|browserType\.launch|Cannot navigate to invalid URL|Invalid URL|baseURL|No tests found|Cannot find module|ERR_MODULE_NOT_FOUND/i,
    cause: 'The error points to a setup/configuration problem (browser installation, URL/baseURL, or module resolution) rather than the application.',
    confidence: 0.6,
    resolutions: ['Check playwright.config (baseURL, projects, use options) and environment variables.', 'Run "npx playwright install --with-deps" if browsers are missing.', 'Verify module paths and dependencies are installed in this environment.'],
  },
  {
    category: 'Environment Issue',
    test: /net::ERR_(?!ABORTED)|ECONNREFUSED|ECONNRESET|ENOTFOUND|EAI_AGAIN|getaddrinfo|socket hang up|ERR_NAME_NOT_RESOLVED|ERR_CONNECTION|ERR_INTERNET_DISCONNECTED|\b50[234]\b.*(Bad Gateway|Service Unavailable|Gateway Timeout)|Target page, context or browser has been closed|browser has disconnected|Out of memory/i,
    cause: 'The error indicates a network, service availability or browser/infrastructure problem in the test environment.',
    confidence: 0.6,
    resolutions: ['Check that the application and its dependencies were reachable from the test runner at run time.', 'Look at server/infrastructure logs for the failure time window.', 'Re-run to confirm whether the problem is transient.'],
  },
  {
    category: 'Automation Issue',
    test: /strict mode violation|resolved to \d+ elements|Unknown engine|is not a valid selector|Unexpected token .* while parsing selector|is not a function|ReferenceError|TypeError: Cannot read propert|Cannot read properties of (undefined|null)|page\.\w+: Target closed|frame was detached|Element is not attached to the DOM|Test ended|fixture .* not found/i,
    cause: 'The error comes from test code or locators (ambiguous/invalid selector, script error, or interaction with a detached element) rather than an application assertion.',
    confidence: 0.55,
    resolutions: ['Make the locator unique and resilient (getByRole/getByTestId, filter, nth only as last resort).', 'Check the test code at the failing line for logic errors.', 'Open the trace (npx playwright show-trace) to see the DOM at the failure point.'],
  },
  {
    category: 'Timeout / Synchronization Issue',
    test: /Timeout \d+ms exceeded|Timeout:\s*\d+ms|<element\(s\) not found>|timed out|Test timeout of \d+ms exceeded|waiting for (locator|selector|navigation|event)|exceeded while waiting/i,
    cause: 'The test waited for a condition (element, navigation or assertion) that did not occur within the timeout. This can be a slow environment, a synchronization gap in the test, or the expected state never appearing in the application.',
    confidence: 0.45,
    resolutions: ['Open the trace/screenshot to see the page state when the wait expired.', 'Wait on a meaningful condition (web-first assertions, waitForResponse) instead of fixed delays.', 'If the element never appeared, check whether the application flow changed (possible application bug).'],
  },
  {
    category: 'Test Data Issue',
    test: /test data|already exists|duplicate key|unique constraint|no such user|user not found|invalid credentials|account locked|out of stock|\bseed\b/i,
    cause: 'The error mentions data state (existing/duplicate/missing records or credentials), which suggests the test data did not match what the test assumed.',
    confidence: 0.45,
    resolutions: ['Verify the data the test depends on exists and is in the expected state.', 'Make the test create/clean up its own data, or use unique values per run.'],
  },
  {
    category: 'Application Bug',
    test: /expect\(.*\)\.(not\.)?to\w+\(|Expected[^\n]*\n[^\n]*Received|Expected:|Received:/i,
    cause: 'An assertion compared the application state with the expected value and they differed. This may be an application defect, or an outdated expectation/test data — confirm against the requirements.',
    confidence: 0.35,
    resolutions: ['Compare expected vs received values against the current requirements.', 'Reproduce manually to confirm whether the application behavior is wrong.', 'If the behavior changed intentionally, update the test expectation.'],
  },
];

const hyp = (text: string, refs: string[] = []): Statement => ({ text, basis: 'hypothesis', evidenceRefs: refs });
const fact = (text: string, refs: string[]): Statement => ({ text, basis: 'fact', evidenceRefs: refs });
const und = (): Statement => ({ text: UNDETERMINED_TEXT, basis: 'undetermined', evidenceRefs: [] });

const ruleFor = (c: FailureCategory) => RULES.find(r => r.category === c)!;

/** The test waited for something (a locator, an assertion, the test itself) and the wait ran out. */
const WAIT_EXPIRED = /element\(s\) not found|Timeout \d+ms exceeded|Timeout:\s*\d+ms|Test timeout of \d+ms exceeded|exceeded while waiting/i;
const ELEMENT_NOT_FOUND = /element\(s\) not found/i;
/**
 * Lines Playwright adds when the test timeout closes the page while a wait is still running. They
 * are a consequence of the expired wait, not its cause, and whether they appear depends on timing.
 */
const TEARDOWN_NOISE = /^.*(Target page, context or browser has been closed|page\.\w+: Target closed|browser has disconnected|Test ended).*$/gim;

/**
 * Classifies by the main failure, not by incidental wording: the same root cause must get the same
 * category however Playwright happened to phrase the error.
 */
export function classifyByRules(message: string): { rule?: Rule; category: FailureCategory } {
  let m = stripAnsi(message);
  // A real value mismatch (Received is a concrete value, not "element(s) not found") is an
  // assertion failure even though Playwright also prints "Timeout: 5000ms" and a call log.
  const { received } = extractExpectedReceived(m);
  if (received && !/not found|<element\(s\) not found>|^\s*$/i.test(received) && !/Test timeout of \d+ms exceeded/i.test(m)) {
    const assertion = ruleFor('Application Bug');
    return { rule: assertion, category: assertion.category };
  }
  if (WAIT_EXPIRED.test(m)) {
    m = m.replace(TEARDOWN_NOISE, '');
    // A locator that never matched within its timeout: the wait itself is the failure.
    if (ELEMENT_NOT_FOUND.test(m) && !/strict mode violation/i.test(m)) {
      const timeout = ruleFor('Timeout / Synchronization Issue');
      return { rule: timeout, category: timeout.category };
    }
  }
  const rule = RULES.find(r => r.test.test(m));
  return { rule, category: rule?.category ?? 'Unknown' };
}

/**
 * Text a page shows when the application or a service behind it is down. Only availability wording:
 * a generic "something went wrong" may just as well be an application bug.
 */
const OUTAGE_TEXT = /temporarily unavailable|service (is )?unavailable|currently unavailable|(under|down for|scheduled) maintenance|bad gateway|gateway time-?out|site can.?t be reached|this page isn.?t working|server is (busy|overloaded)|please try again later/i;

/** Finds an outage message in the page snapshot (preferred) or the error text. */
export function findOutageMessage(test: CollectedTest): { text: string; ref: string } | undefined {
  const sources: { body: string; ref: string }[] = [];
  for (const a of test.attachments) if (isPageSnapshot(a) && a.textBody) sources.push({ body: a.textBody, ref: `attachment:${a.name}` });
  test.errors.forEach((e, i) => sources.push({ body: stripAnsi(e.message), ref: `error[${i}].message` }));
  for (const { body, ref } of sources) {
    const line = body.split('\n').find(l => OUTAGE_TEXT.test(l));
    if (!line) continue;
    // Snapshot lines look like `- paragraph: Personalization is temporarily unavailable`.
    const text = line.trim().replace(/^-\s*/, '').replace(/^[\w-]+(?:\s+"[^"]*")?(?:\s*\[[^\]]*\])*:\s*/, '').replace(/^"(.*)"$/, '$1');
    return { text: text.length > 200 ? `${text.slice(0, 199)}…` : text, ref };
  }
  return undefined;
}

/** Categories an outage message on the page overrides: the failure is a symptom of the outage. */
const OUTAGE_OVERRIDES = new Set<FailureCategory>(['Timeout / Synchronization Issue', 'Application Bug', 'Environment Issue', 'Unknown']);

/** Extracts "Expected: X" / "Received: Y" lines from Playwright assertion messages. */
export function extractExpectedReceived(message: string): { expected?: string; received?: string } {
  const m = stripAnsi(message);
  const expected = /^\s*Expected(?: string| value| pattern| substring)?:\s*(.+)$/im.exec(m)?.[1]?.trim();
  const received = /^\s*Received(?: string| value)?:\s*(.+)$/im.exec(m)?.[1]?.trim();
  return { expected, received };
}

/** Rule-based analysis used when AI is disabled, unavailable or returns unusable output. */
export function analyzeByRules(test: CollectedTest): ModelAnalysis {
  const error = test.errors[0];
  const message = error?.message ?? '';
  // All errors of the final attempt: a test timeout and the wait it interrupted are often separate errors.
  const classified = classifyByRules(test.errors.map(e => `${e.message}\n${e.stack ?? ''}`).join('\n'));
  let { category } = classified;
  let rootCause = classified.rule ? hyp(classified.rule.cause, ['error[0].message']) : und();
  let confidence = classified.rule?.confidence ?? 0;
  let resolutions = classified.rule?.resolutions;
  const outage = OUTAGE_OVERRIDES.has(category) ? findOutageMessage(test) : undefined;
  if (outage) {
    category = 'Environment Issue';
    rootCause = hyp(
      `When the test failed the page showed "${outage.text}". The application, or a service it depends on, was most likely unavailable, so the page never reached the state the test expected.`,
      [outage.ref],
    );
    confidence = 0.65;
    resolutions = ['Check the availability of the application and the service named in the message at the time of the run.', 'Re-run the affected tests once the service is available again.', 'Consider a health check before the suite, so an outage fails fast instead of every test waiting for its timeout.'];
  }
  const { expected, received } = extractExpectedReceived(message);
  const fp = test.steps.find(s => s.isFailurePoint);
  const ctx = test.context;

  const objective = ctx?.feature || ctx?.action
    ? fact(`Verify ${[ctx.feature, ctx.action].filter(Boolean).join(' — ')}.`, ['test.context'])
    : hyp(`Inferred from the test title: verify that "${test.title}" works as intended.`, ['test.title']);

  return {
    testCaseName: test.title,
    objective,
    scenario: ctx?.notes ? fact(String(ctx.notes), ['test.context']) : und(),
    steps: test.steps
      .filter(s => s.category === 'test.step' || s.category === 'expect' || s.category === 'pw:api')
      .filter(s => s.depth <= 1)
      .slice(0, 40)
      .map((s, i) => fact(s.title, [`step[${i}]`])),
    expectedResult: ctx?.expected
      ? fact(String(ctx.expected), ['test.context'])
      : expected
        ? fact(`Expected: ${expected}`, ['error[0].message'])
        : und(),
    actualResult: ctx?.actual
      ? fact(String(ctx.actual), ['test.context'])
      : received
        ? fact(`Received: ${received}`, ['error[0].message'])
        : message
          ? fact(message.split('\n')[0]!, ['error[0].message'])
          : und(),
    failurePoint: fp ? fact(`${fp.category}: ${fp.title}`, ['steps']) : error?.location ? fact(`${error.location.file.split(/[\\/]/).pop()}:${error.location.line}`, ['error[0].location']) : und(),
    rootCause,
    classification: category,
    confidence,
    suggestedResolution: (resolutions ?? ['Open the trace and screenshot for the failing step to investigate.', 'Re-run the test locally with --debug to reproduce.']).map(t => hyp(t)),
  };
}

/** Facts owned by the package (never taken from the AI): exact error and stack, evidence references. */
export function failureDetailsFor(test: CollectedTest): FailureAnalysis['failureDetails'] {
  const e = test.errors[0];
  // Stack frames only: the message is already shown in full, and stacks usually start with it.
  const frames = trimStack(e?.stack, 6)
    ?.split('\n')
    .filter(l => /^\s+at\s/.test(l))
    .join('\n');
  return { errorMessage: e?.message ?? 'No error message was captured.', stackExcerpt: frames || undefined };
}
