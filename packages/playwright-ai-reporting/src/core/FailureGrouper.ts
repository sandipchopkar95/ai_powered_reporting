import type { AnalysisRecord, FailureCategory, FailureGroup } from '../models/ReportingModels';
import { shortHash, stripAnsi } from '../utils/text';

/**
 * Normalizes an error message so that failures differing only in volatile details
 * (numbers, ids, timings, URLs' query strings, temp paths) share a signature.
 */
export function normalizeMessage(message: string): string {
  const firstLines = stripAnsi(message)
    .split('\n')
    .map(l => l.trim())
    .filter(l => l && !/^(Call log|=+ logs|-\s|at\s)/i.test(l))
    .slice(0, 3)
    .join(' ');
  return firstLines
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<uuid>')
    .replace(/\b0x[0-9a-f]+\b/gi, '<hex>')
    .replace(/\b[0-9a-f]{16,}\b/gi, '<hash>')
    .replace(/(https?:\/\/[^\s?#"']+)\?[^\s"']*/g, '$1?<query>')
    .replace(/[A-Za-z]:\\[^\s"']+|\/(?:tmp|var|private|Users|home)\/[^\s"']+/g, '<path>')
    .replace(/\d+(\.\d+)?\s?(ms|s|px)\b/g, '<n>$2')
    .replace(/\b\d+\b/g, '<n>')
    .replace(/\s+/g, ' ')
    .slice(0, 300)
    .trim();
}

export function failureSignature(message: string): string {
  return normalizeMessage(message) || 'no-error-message';
}

export function groupIdFor(signature: string): string {
  return 'G-' + shortHash(signature, 8);
}

export function buildGroups(records: AnalysisRecord[]): FailureGroup[] {
  const map = new Map<string, FailureGroup & { cats: Map<FailureCategory, number> }>();
  for (const r of records) {
    let g = map.get(r.groupId);
    if (!g) {
      g = { groupId: r.groupId, signature: r.signature, sampleMessage: r.analysis.failureDetails.errorMessage.split('\n')[0] ?? '', category: r.analysis.classification, testIds: [], count: 0, cats: new Map() };
      map.set(r.groupId, g);
    }
    g.testIds.push(r.testId);
    g.count++;
    g.cats.set(r.analysis.classification, (g.cats.get(r.analysis.classification) ?? 0) + 1);
  }
  return [...map.values()]
    .map(({ cats, ...g }) => ({ ...g, category: [...cats.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? g.category }))
    .sort((a, b) => b.count - a.count);
}
