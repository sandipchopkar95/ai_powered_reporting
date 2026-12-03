import { FAILURE_CATEGORIES, UNDETERMINED_TEXT } from '../models/ReportingModels';
import type { Basis, FailureAnalysis, FailureCategory, Statement } from '../models/ReportingModels';

export type ModelAnalysis = Omit<FailureAnalysis, 'failureDetails' | 'evidence'>;

export class AnalysisValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AnalysisValidationError';
  }
}

const BASES: Basis[] = ['fact', 'hypothesis', 'undetermined'];

function toStatement(v: unknown, field: string): Statement {
  if (typeof v === 'string') return { text: v, basis: 'hypothesis', evidenceRefs: [] };
  if (!v || typeof v !== 'object') throw new AnalysisValidationError(`"${field}" must be an object`);
  const o = v as Record<string, unknown>;
  const text = typeof o.text === 'string' ? o.text.trim() : '';
  let basis: Basis = BASES.includes(o.basis as Basis) ? (o.basis as Basis) : 'hypothesis';
  const evidenceRefs = Array.isArray(o.evidenceRefs) ? o.evidenceRefs.filter((x): x is string => typeof x === 'string').slice(0, 10) : [];
  if (!text || basis === 'undetermined') return { text: UNDETERMINED_TEXT, basis: 'undetermined', evidenceRefs: [] };
  // Grounding rule: a "fact" must cite evidence; otherwise it is downgraded to a hypothesis.
  if (basis === 'fact' && evidenceRefs.length === 0) basis = 'hypothesis';
  return { text: text.slice(0, 2000), basis, evidenceRefs };
}

function toStatements(v: unknown, field: string, max: number): Statement[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) throw new AnalysisValidationError(`"${field}" must be an array`);
  return v.slice(0, max).map((x, i) => toStatement(x, `${field}[${i}]`)).filter(s => s.basis !== 'undetermined');
}

/** Validates and normalizes the model's JSON. Throws AnalysisValidationError if unusable. */
export function validateModelAnalysis(json: unknown): ModelAnalysis {
  if (!json || typeof json !== 'object' || Array.isArray(json)) throw new AnalysisValidationError('response is not a JSON object');
  const o = json as Record<string, unknown>;
  const classification: FailureCategory = FAILURE_CATEGORIES.includes(o.classification as FailureCategory) ? (o.classification as FailureCategory) : 'Unknown';
  const confidenceRaw = typeof o.confidence === 'number' ? o.confidence : Number(o.confidence);
  const confidence = Number.isFinite(confidenceRaw) ? Math.min(1, Math.max(0, confidenceRaw > 1 && confidenceRaw <= 100 ? confidenceRaw / 100 : confidenceRaw)) : 0;
  for (const required of ['rootCause', 'actualResult']) {
    if (!(required in o)) throw new AnalysisValidationError(`missing "${required}"`);
  }
  return {
    testCaseName: typeof o.testCaseName === 'string' ? o.testCaseName : '',
    objective: toStatement(o.objective ?? '', 'objective'),
    scenario: toStatement(o.scenario ?? '', 'scenario'),
    steps: toStatements(o.steps, 'steps', 100),
    expectedResult: toStatement(o.expectedResult ?? '', 'expectedResult'),
    actualResult: toStatement(o.actualResult, 'actualResult'),
    failurePoint: toStatement(o.failurePoint ?? '', 'failurePoint'),
    rootCause: toStatement(o.rootCause, 'rootCause'),
    classification,
    confidence,
    suggestedResolution: toStatements(o.suggestedResolution, 'suggestedResolution', 8),
  };
}
