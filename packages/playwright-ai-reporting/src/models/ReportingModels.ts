import type { CollectedTest } from './FailureModels';

export const FAILURE_CATEGORIES = [
  'Application Bug',
  'Automation Issue',
  'Environment Issue',
  'Test Data Issue',
  'Configuration Issue',
  'Timeout / Synchronization Issue',
  'Unknown',
] as const;

export type FailureCategory = (typeof FAILURE_CATEGORIES)[number];

/** Whether a statement is backed by execution evidence or is an AI inference. */
export type Basis = 'fact' | 'hypothesis' | 'undetermined';

export interface Statement {
  text: string;
  basis: Basis;
  /** References to the evidence a fact came from, e.g. "error.message", "step[3]", "attachment:screenshot". */
  evidenceRefs?: string[];
}

export const UNDETERMINED_TEXT = 'Could not be determined from the available evidence.';

/** The AI (or rule-based fallback) analysis for one final failed test. */
export interface FailureAnalysis {
  testCaseName: string;
  objective: Statement;
  scenario: Statement;
  steps: Statement[];
  expectedResult: Statement;
  actualResult: Statement;
  failurePoint: Statement;
  failureDetails: {
    errorMessage: string;
    stackExcerpt?: string;
  };
  rootCause: Statement;
  classification: FailureCategory;
  /** 0..1, self-reported by the model or set by the rule engine. */
  confidence: number;
  suggestedResolution: Statement[];
  evidence: { name: string; type: string; reference: string }[];
}

export type AnalysisSource = 'ai' | 'rules' | 'none';

export interface AnalysisRecord {
  /** Key used to associate the analysis with a Playwright result: `${testId}#${retry}`. */
  key: string;
  testId: string;
  retry: number;
  title: string;
  titlePath: string[];
  projectName: string;
  file: string;
  source: AnalysisSource;
  provider?: string;
  model?: string;
  /** Present when AI analysis failed and the rules fallback was used. */
  aiError?: string;
  analysis: FailureAnalysis;
  /**
   * Set when this record reuses the AI root cause, category and resolution of an identical failure
   * (same normalized error at the same location) analyzed earlier in the run, instead of a new AI call.
   */
  reusedFrom?: { key: string; title: string };
  /** Signature used to group similar failures. */
  signature: string;
  groupId: string;
  durationMs?: number;
  createdAt: string;
}

export interface FailureGroup {
  groupId: string;
  signature: string;
  /** Representative normalized error message. */
  sampleMessage: string;
  category: FailureCategory;
  testIds: string[];
  count: number;
}

export interface RunStatistics {
  total: number;
  passed: number;
  failed: number;
  skipped: number;
  flaky: number;
  interrupted: number;
  /** Failed tests that were expected to fail (test.fail()) count as passed for the run. */
  expectedFailures: number;
  durationMs: number;
  startTime: string;
  status: 'passed' | 'failed' | 'timedout' | 'interrupted';
}

export type FlakyTestSummary = Pick<CollectedTest, 'testId' | 'title' | 'titlePath' | 'projectName' | 'file'> & {
  attempts: number;
  /** Error messages of the failed attempts before the passing retry. */
  failedAttemptErrors: string[];
};

export interface AIReport {
  schemaVersion: 1;
  generator: { name: string; version: string };
  generatedAt: string;
  stats: RunStatistics;
  categories: Record<FailureCategory, number>;
  failures: AnalysisRecord[];
  flakyTests: FlakyTestSummary[];
  groups: FailureGroup[];
  rootCauseSummary: { category: FailureCategory; count: number; topCauses: string[] }[];
  ai: {
    enabled: boolean;
    provider?: string;
    model?: string;
    /** Failures analyzed by their own AI call. */
    analyzed: number;
    /** Failures that reused the AI analysis of an identical failure (no extra AI call). */
    reused?: number;
    fallbacks: number;
    errors: string[];
  };
  /** Evidence types sent to the AI provider in this run (privacy audit). */
  evidenceSent: string[];
}
