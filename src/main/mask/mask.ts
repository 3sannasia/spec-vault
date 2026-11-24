import type { SpecFormat } from '../../shared/types';

/** A key that ends with one of these names holds a secret (`author`, `max_tokens` do not). */
const SECRET_KEY =
  /(token|secret|password|passwd|api[_-]?key|access[_-]?key|private[_-]?key|authorization|auth|bearer|credentials?)$/i;

/** `${NAME}` placeholder or `$VAR` env reference: already safe, never re-masked. */
const SAFE_VALUE = /^(\$\{[^}]*\}|\$[A-Za-z_][A-Za-z0-9_]*)$/;

/** Bare (unquoted) line values that are not secrets. */
const NON_SECRET_BARE = /^(true|false|null|yes|no|~|-?\d+(\.\d+)?)$/i;

/**
 * `key = "value"`, `key: 'value'`, `KEY=value`, optionally `export KEY=...`.
 * Bare values must be the only thing left on the line, so prose like
 * `Password: must be at least 8 characters` is not touched.
 */
const LINE_KEY_VALUE =
  /^([ \t]*(?:export[ \t]+)?)(["']?)([A-Za-z_][\w.-]*)\2([ \t]*[:=][ \t]*)(?:"([^"\n]*)"|'([^'\n]*)'|([^\s"'#,]+)(?=[ \t]*,?[ \t]*\r?$))/gm;

/** `--token X`, `--token=X`, `--api-key X`, `--password X` (optionally quoted). */
const FLAG_ARG =
  /(--(token|api[-_]key|password))(=|[ \t]+)(["']?)([^\s"'`]+)/gi;

/** Words that follow a flag name in prose, never a secret value. */
const PROSE_WORDS = new Set(
  (
    'a an and are as at be by can flag for from if in is it must not of on ' +
    'only option or parameter set should so that the then this to value when ' +
    'will with'
  ).split(' '),
);

/** `Authorization: Bearer X` / `Authorization: Basic X`. */
const AUTH_HEADER = /(Authorization:[ \t]*(?:Bearer|Basic)[ \t]+)([^\s"'`]+)/gi;

const B = '(?<![A-Za-z0-9_-])';
/** Known token formats; `sk-ant-` must come before `sk-`. */
const TOKEN_FORMATS: [RegExp, string][] = [
  [
    /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
    'PRIVATE_KEY',
  ],
  [new RegExp(B + 'sk-ant-[A-Za-z0-9_-]{20,}', 'g'), 'ANTHROPIC_API_KEY'],
  [new RegExp(B + 'sk-(proj-)?[A-Za-z0-9_-]{20,}', 'g'), 'OPENAI_API_KEY'],
  [new RegExp(B + 'gh[pousr]_[A-Za-z0-9]{36,}', 'g'), 'GITHUB_TOKEN'],
  [new RegExp(B + 'github_pat_[A-Za-z0-9_]{22,}', 'g'), 'GITHUB_TOKEN'],
  [new RegExp(B + 'xox[abprs]-[A-Za-z0-9-]{10,}', 'g'), 'SLACK_TOKEN'],
  [new RegExp(B + 'AKIA[0-9A-Z]{16}(?![A-Za-z0-9])', 'g'), 'AWS_ACCESS_KEY_ID'],
  [
    new RegExp(B + 'AIza[0-9A-Za-z_-]{35}(?![A-Za-z0-9_-])', 'g'),
    'GOOGLE_API_KEY',
  ],
  [new RegExp(B + 'xai-[A-Za-z0-9]{20,}', 'g'), 'XAI_API_KEY'],
];

/** `apiKey` → `API_KEY`, `x-api-key` → `X_API_KEY`, `GITHUB_TOKEN` → `GITHUB_TOKEN`. */
export function placeholderName(key: string): string {
  return key
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toUpperCase();
}

const placeholder = (key: string) => '${' + placeholderName(key) + '}';

/** Rules 2 and 3: command arguments and known token formats anywhere in a string. */
function maskInline(s: string): string {
  let out = s.replace(
    FLAG_ARG,
    (m, flag: string, name: string, sep: string, q: string, v: string) => {
      // Skip env refs, a following flag and doc placeholders (`<token>`). In the
      // space form only, also skip prose words (`Pass --token to the CLI`).
      if (SAFE_VALUE.test(v) || /^[-<[{]/.test(v)) return m;
      if (sep !== '=' && PROSE_WORDS.has(v.toLowerCase())) return m;
      return flag + sep + q + placeholder(name);
    },
  );
  out = out.replace(AUTH_HEADER, (m, prefix: string, v: string) =>
    SAFE_VALUE.test(v) ? m : prefix + '${AUTHORIZATION}',
  );
  for (const [re, name] of TOKEN_FORMATS)
    out = out.replace(re, '${' + name + '}');
  return out;
}

/** Rule 1 by line, then rules 2 and 3. Used for markdown, TOML and unparseable JSON. */
function maskText(text: string): string {
  const out = text.replace(
    LINE_KEY_VALUE,
    (
      m,
      lead: string,
      q: string,
      key: string,
      sep: string,
      dq?: string,
      sq?: string,
      bare?: string,
    ) => {
      if (!SECRET_KEY.test(key)) return m;
      const value = dq ?? sq ?? bare ?? '';
      if (value === '' || SAFE_VALUE.test(value)) return m;
      if (bare !== undefined && NON_SECRET_BARE.test(bare)) return m;
      const quote = dq !== undefined ? '"' : sq !== undefined ? "'" : '';
      return lead + q + key + q + sep + quote + placeholder(key) + quote;
    },
  );
  return maskInline(out);
}

/** Rule 1 on keys of a parsed JSON value; rules 2 and 3 on every other string. */
function maskJsonValue(value: unknown, key?: string): unknown {
  if (typeof value === 'string') {
    if (
      key !== undefined &&
      SECRET_KEY.test(key) &&
      value !== '' &&
      !SAFE_VALUE.test(value)
    ) {
      return placeholder(key);
    }
    return maskInline(value);
  }
  if (Array.isArray(value)) return value.map((v) => maskJsonValue(v));
  if (value !== null && typeof value === 'object') {
    // fromEntries defines own properties, so a `__proto__` key stays a plain key.
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, maskJsonValue(v, k)]),
    );
  }
  return value;
}

/**
 * Replace secrets with `${NAME}` placeholders. The same file with a different
 * secret masks to the same text, and masking masked text changes nothing.
 * When nothing is masked the input is returned unchanged.
 */
export function mask(
  content: string,
  format: SpecFormat,
): { content: string; masked: boolean } {
  if (format === 'json') {
    let parsed: unknown;
    let ok = true;
    try {
      parsed = JSON.parse(content);
    } catch {
      ok = false;
    }
    if (ok) {
      const before = JSON.stringify(parsed);
      const after = maskJsonValue(parsed);
      if (JSON.stringify(after) === before) return { content, masked: false };
      const trailing = content.endsWith('\n') ? '\n' : '';
      return {
        content: JSON.stringify(after, null, 2) + trailing,
        masked: true,
      };
    }
  }
  const out = maskText(content);
  return { content: out, masked: out !== content };
}
