/**
 * Masks secrets in any text before it is sent to an AI provider or written to a report.
 * Built-in patterns are conservative (tokens, keys, passwords, cookies); projects add their own via `redact`.
 *
 * Convention: when a pattern has capture group 1, that group is a prefix (e.g. `password=`) that is kept,
 * and only the rest of the match is replaced with [REDACTED].
 */
const BUILT_IN: RegExp[] = [
  // Authorization headers
  /(\b(?:authorization|proxy-authorization)\s*[:=]\s*)["']?(?:bearer\s+|basic\s+|token\s+)?[A-Za-z0-9._~+/=-]{8,}["']?/gi,
  // Bare bearer tokens
  /\bbearer\s+[A-Za-z0-9._~+/=-]{12,}/gi,
  // Common API key formats
  /\bsk-ant-[A-Za-z0-9_-]{10,}/g,
  /\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bgh[pousr]_[A-Za-z0-9]{30,}\b/g,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/g,
  // JWTs
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g,
  // key=value / "key": "value" for sensitive key names
  /(["']?(?:password|passwd|pwd|secret|api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|cookie|set-cookie|session[_-]?id)["']?\s*[:=]\s*)(?:"[^"\n]*"|'[^'\n]*'|[^\s,;&"'}\]]+)/gi,
];

export class Redactor {
  private readonly patterns: RegExp[];
  private readonly literalSecrets: string[];

  /**
   * @param extra project-specific patterns
   * @param secretValues exact values (e.g. the API key) that must never appear anywhere
   */
  constructor(extra: RegExp[] = [], secretValues: (string | undefined)[] = []) {
    this.patterns = [...BUILT_IN, ...extra];
    this.literalSecrets = secretValues.filter((v): v is string => !!v && v.length >= 6);
  }

  redact(text: string): string;
  redact(text: string | undefined): string | undefined;
  redact(text: string | undefined): string | undefined {
    if (!text) return text;
    let out = text;
    for (const s of this.literalSecrets) out = out.split(s).join('[REDACTED]');
    for (const p of this.patterns) {
      p.lastIndex = 0;
      out = out.replace(p, (_match: string, g1: unknown) => (typeof g1 === 'string' ? `${g1}[REDACTED]` : '[REDACTED]'));
    }
    return out;
  }

  /** Deep-redacts all string values of a JSON-compatible object. */
  redactDeep<T>(value: T): T {
    if (typeof value === 'string') return this.redact(value) as unknown as T;
    if (Array.isArray(value)) return value.map(v => this.redactDeep(v)) as unknown as T;
    if (value && typeof value === 'object') {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(value)) out[k] = this.redactDeep(v);
      return out as T;
    }
    return value;
  }
}
