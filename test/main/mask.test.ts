import { describe, it, expect } from 'vitest';
import { mask } from '../../src/main/mask/mask';

// Fake tokens are built at runtime; no real-looking literal is ever committed.
const gh = 'ghp_' + 'FAKE'.repeat(9);
const gh2 = 'ghp_' + 'ZZZZ'.repeat(9);
const json = (x: unknown) => JSON.stringify(x, null, 2) + '\n';
const hookCommand = (command: string) =>
  json({
    hooks: {
      PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command }] }],
    },
  });

describe('mask', () => {
  it('masks a token key in JSON hooks', () => {
    const r = mask(json({ hooks: { env: { GITHUB_TOKEN: gh } } }), 'json');
    expect(r.content).toContain('"${GITHUB_TOKEN}"');
    expect(r.content).not.toContain(gh);
    expect(r.masked).toBe(true);
  });

  it('masks a command argument', () => {
    // Full JSON document (hook command string) ...
    const r = mask(hookCommand('deploy --token ' + gh), 'json');
    expect(r.content).toContain('deploy --token ${TOKEN}');
    expect(r.content).not.toContain(gh);
    expect(r.masked).toBe(true);
    // ... and the brief's fragment as markdown text.
    const t = mask('"command": "deploy --token ' + gh + '"', 'markdown');
    expect(t.content).toBe('"command": "deploy --token ${TOKEN}"');
    expect(t.masked).toBe(true);
  });

  it('masks lowercase-only flag values', () => {
    const r = mask(
      'run --token=lowercasevalue --password lowercasepassphrase --api-key abcdefgh',
      'markdown',
    );
    expect(r.content).toBe(
      'run --token=${TOKEN} --password ${PASSWORD} --api-key ${API_KEY}',
    );
    expect(r.masked).toBe(true);
    // The `=` form is never prose, even with a prose-like word.
    expect(mask('--token=to', 'markdown').content).toBe('--token=${TOKEN}');
  });

  it('leaves prose words after a flag alone', () => {
    for (const text of [
      'Pass --token to the CLI when needed.',
      'Use --password or --api-key when prompted.',
      'The --token flag is optional.',
    ]) {
      expect(mask(text, 'markdown')).toEqual({ content: text, masked: false });
    }
  });

  it('masks --flag=value, --api-key and --password', () => {
    const r = mask(
      'run --token=abc123 --api-key k3y456 --password hunter2',
      'markdown',
    );
    expect(r.content).toBe(
      'run --token=${TOKEN} --api-key ${API_KEY} --password ${PASSWORD}',
    );
  });

  it('masks a bearer header', () => {
    const r = mask('curl -H "Authorization: Bearer abc123def456"', 'markdown');
    expect(r.content).toBe('curl -H "Authorization: Bearer ${AUTHORIZATION}"');
    expect(r.masked).toBe(true);
    const b = mask('curl -H "Authorization: Basic dXNlcjpwYXNz"', 'markdown');
    expect(b.content).toBe('curl -H "Authorization: Basic ${AUTHORIZATION}"');
  });

  it('masks a pasted key in markdown', () => {
    const r = mask('Use key sk-ant-' + 'x'.repeat(30) + ' here', 'markdown');
    expect(r.content).toBe('Use key ${ANTHROPIC_API_KEY} here');
    expect(r.masked).toBe(true);
  });

  it('masks each known token format', () => {
    const cases: [string, string][] = [
      ['sk-proj-' + 'a'.repeat(24), '${OPENAI_API_KEY}'],
      ['sk-' + 'b'.repeat(24), '${OPENAI_API_KEY}'],
      [gh, '${GITHUB_TOKEN}'],
      ['github_pat_' + 'C'.repeat(30), '${GITHUB_TOKEN}'],
      ['xoxb-' + '1'.repeat(12), '${SLACK_TOKEN}'],
      ['AKIA' + 'D'.repeat(16), '${AWS_ACCESS_KEY_ID}'],
      ['AIza' + 'e'.repeat(35), '${GOOGLE_API_KEY}'],
      ['xai-' + 'f'.repeat(24), '${XAI_API_KEY}'],
      [
        '-----BEGIN RSA PRIVATE KEY-----\n' +
          'G'.repeat(40) +
          '\n-----END RSA PRIVATE KEY-----',
        '${PRIVATE_KEY}',
      ],
    ];
    for (const [secret, placeholder] of cases) {
      expect(mask('a ' + secret + ' b', 'markdown').content).toBe(
        'a ' + placeholder + ' b',
      );
    }
  });

  it('masks a pasted key inside a JSON string value', () => {
    const r = mask(hookCommand('echo ' + gh), 'json');
    expect(r.content).toContain('echo ${GITHUB_TOKEN}');
    expect(r.masked).toBe(true);
  });

  it('masks a TOML key', () => {
    const r = mask('api_key = "abcdef123456"', 'toml');
    expect(r.content).toBe('api_key = "${API_KEY}"');
    expect(r.masked).toBe(true);
  });

  it('masks key: value and KEY=value lines', () => {
    expect(mask('password: hunter2', 'markdown').content).toBe(
      'password: ${PASSWORD}',
    );
    expect(mask('export GITHUB_TOKEN=abc123', 'markdown').content).toBe(
      'export GITHUB_TOKEN=${GITHUB_TOKEN}',
    );
  });

  it('names placeholders from the key', () => {
    const r = mask(
      json({ apiKey: 'a1', 'x-api-key': 'b2', clientSecret: 'c3' }),
      'json',
    );
    expect(JSON.parse(r.content)).toEqual({
      apiKey: '${API_KEY}',
      'x-api-key': '${X_API_KEY}',
      clientSecret: '${CLIENT_SECRET}',
    });
  });

  it('leaves placeholders and env refs alone', () => {
    for (const [text, format] of [
      ['"token": "${GITHUB_TOKEN}"', 'markdown'],
      [json({ token: '${GITHUB_TOKEN}' }), 'json'],
      ['--token $GH_TOKEN', 'markdown'],
      [json({ token: '$GH_TOKEN' }), 'json'],
    ] as const) {
      const r = mask(text, format);
      expect(r.content).toBe(text);
      expect(r.masked).toBe(false);
    }
  });

  it('leaves ordinary prose alone', () => {
    for (const text of [
      'The password field must be validated.',
      'Password: must be at least 8 characters long.',
      'Use the task-management-and-tracking-system for this.',
      'Pass --token to the CLI when needed.',
    ]) {
      const r = mask(text, 'markdown');
      expect(r.content).toBe(text);
      expect(r.masked).toBe(false);
    }
  });

  it('leaves look-alike keys alone', () => {
    const fm = '---\nauthor: Jane\nname: helper\n---\nBody\n';
    expect(mask(fm, 'markdown')).toEqual({ content: fm, masked: false });
    const doc = json({ max_tokens: '4096', author: 'Jane' });
    expect(mask(doc, 'json')).toEqual({ content: doc, masked: false });
  });

  it('returns unparseable JSON masked by the text rules', () => {
    const r = mask('{"GITHUB_TOKEN": "' + gh + '",', 'json');
    expect(r.content).not.toContain(gh);
    expect(r.masked).toBe(true);
  });

  it('keeps the JSON trailing newline and leaves clean JSON byte-identical', () => {
    const masked = mask(json({ env: { API_TOKEN: 'abc' } }), 'json').content;
    expect(masked.endsWith('}\n')).toBe(true);
    const compact = '{"hooks":{}}';
    expect(mask(compact, 'json')).toEqual({ content: compact, masked: false });
  });

  it('is stable', () => {
    const inputs: [string, 'markdown' | 'toml' | 'json'][] = [
      [json({ hooks: { env: { GITHUB_TOKEN: gh } } }), 'json'],
      [hookCommand('deploy --token ' + gh), 'json'],
      ['api_key = "abcdef123456"\nmodel = "x"\n', 'toml'],
      ['curl -H "Authorization: Bearer abc123def456" ' + gh + '\n', 'markdown'],
    ];
    for (const [x, format] of inputs) {
      const once = mask(x, format).content;
      expect(mask(once, format).content).toBe(once);
      expect(mask(once, format).masked).toBe(false);
    }
  });

  it('two different secrets mask to the same text', () => {
    const file = (t: string) =>
      json({ hooks: { env: { GITHUB_TOKEN: t } }, note: 'echo ' + t });
    expect(mask(file(gh), 'json').content).toBe(
      mask(file(gh2), 'json').content,
    );
    const md = (t: string) => 'Use ' + t + ' and --token ' + t + '\n';
    expect(mask(md(gh), 'markdown').content).toBe(
      mask(md(gh2), 'markdown').content,
    );
  });
});
