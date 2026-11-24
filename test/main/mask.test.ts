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

  // Realistic leaks found in review: one row per shape. `tok` has no known token
  // format, so only the shape rule can hide it; gh is a known GitHub format.
  const tok = 'Zq9' + 'FAKE'.repeat(6) + 'x7';
  const hookRows: [string, string][] = [
    ['GITHUB_TOKEN=' + tok + ' npm publish', 'GITHUB_TOKEN=${GITHUB_TOKEN} npm publish'],
    ['curl -H "X-Api-Key: ' + tok + '" https://api.example.com', 'curl -H "X-Api-Key: ${X_API_KEY}" https://api.example.com'],
    ["curl -H 'Cookie: sid=" + tok + "' x", "curl -H 'Cookie: ${COOKIE}' x"],
    ['curl -u admin:' + tok + ' https://example.com', 'curl -u admin:${PASSWORD} https://example.com'],
    ['psql postgres://u:' + tok + '@h/db', 'psql postgres://u:${URL_PASSWORD}@h/db'],
    [
      'curl -X POST https://hooks.slack.com/services/T0/B0/' + tok,
      'curl -X POST https://hooks.slack.com/services/${SLACK_WEBHOOK_URL}',
    ],
    ['curl -H "Authorization: token ' + tok + '" x', 'curl -H "Authorization: token ${AUTHORIZATION}" x'],
    ['echo "Authorization: token ' + tok + '"', 'echo "Authorization: token ${AUTHORIZATION}"'],
    ['cd x && OPENAI_KEY="' + tok + '" run', 'cd x && OPENAI_KEY="${OPENAI_KEY}" run'],
    ['STRIPE_SECRET_KEY=' + tok + ';run', 'STRIPE_SECRET_KEY=${STRIPE_SECRET_KEY};run'],
    ['DATABASE_URL=postgres://u:' + tok + '@h/db run', 'DATABASE_URL=${DATABASE_URL} run'],
    ['PASS=' + tok + ' login', 'PASS=${PASS} login'],
    ['export SECRET_KEY=' + gh + ' && run', 'export SECRET_KEY=${SECRET_KEY} && run'],
  ];

  it('masks secrets in realistic hook commands', () => {
    for (const [command, expected] of hookRows) {
      const r = mask(hookCommand(command), 'json');
      expect(r.content, command).toBe(hookCommand(expected));
      expect(r.masked).toBe(true);
    }
  });

  const mdRows: [string, string][] = [
    // On a line of its own, `KEY=a;b` is a whole `key=value` line: all of it is masked.
    ...hookRows.filter(([c]) => !c.includes(';')),
    ['STRIPE_SECRET_KEY=' + tok + ';run', 'STRIPE_SECRET_KEY=${STRIPE_SECRET_KEY}'],
    ['export API_KEY=' + tok + ' && run', 'export API_KEY=${API_KEY} && run'],
    ['- token: ' + tok, '- token: ${TOKEN}'],
    ['* password: "' + tok + '"', '* password: "${PASSWORD}"'],
    ['API_KEY=' + tok + ' # from the dashboard', 'API_KEY=${API_KEY} # from the dashboard'],
    ['"password": "pa\\"ss' + tok + '"', '"password": "${PASSWORD}"'],
    ['SECRET_KEY: ' + tok, 'SECRET_KEY: ${SECRET_KEY}'],
    ['STRIPE_SECRET_KEY: ' + tok, 'STRIPE_SECRET_KEY: ${STRIPE_SECRET_KEY}'],
    ['OPENAI_KEY = "' + tok + '"', 'OPENAI_KEY = "${OPENAI_KEY}"'],
    ['DATABASE_URL: postgres://u:' + tok + '@h/db', 'DATABASE_URL: ${DATABASE_URL}'],
    ['PASS: ' + tok, 'PASS: ${PASS}'],
    ['pwd: ' + tok, 'pwd: ${PWD}'],
    ['session: ' + tok, 'session: ${SESSION}'],
    ['Run `API_KEY=' + tok + ' npm start`.', 'Run `API_KEY=${API_KEY} npm start`.'],
  ];

  it('masks secrets in realistic markdown', () => {
    for (const [text, expected] of mdRows) {
      const r = mask(text, 'markdown');
      expect(r.content, text).toBe(expected);
      expect(r.masked).toBe(true);
    }
  });

  it('masks widened secret keys in JSON', () => {
    const doc = json({
      env: {
        SECRET_KEY: tok,
        STRIPE_SECRET_KEY: tok,
        OPENAI_KEY: tok,
        DATABASE_URL: 'postgres://u:' + tok + '@h/db',
        PASS: tok,
        pwd: tok,
      },
    });
    const r = mask(doc, 'json');
    expect(r.content).not.toContain(tok);
    expect(JSON.parse(r.content).env).toEqual({
      SECRET_KEY: '${SECRET_KEY}',
      STRIPE_SECRET_KEY: '${STRIPE_SECRET_KEY}',
      OPENAI_KEY: '${OPENAI_KEY}',
      DATABASE_URL: '${DATABASE_URL}',
      PASS: '${PASS}',
      pwd: '${PWD}',
    });
  });

  it('leaves look-alikes and safe values alone', () => {
    const texts = [
      'author: Jane',
      'max_tokens: lots',
      'keyboard: dvorak',
      'monkey: george',
      'primary_key: user_id',
      'DATABASE_URL: postgres://localhost/db',
      'Run AUTHOR=jane MAX_TOKENS=lots KEYBOARD=us make',
      'PRIMARY_KEY=user_id make',
      'DATABASE_URL=postgres://h:5432/db run',
      'Session: 2',
      'Visit https://example.com:8080/path for details.',
      'TOKEN=$(cat ~/.token) run',
      'TOKEN="$(security find-generic-password -w)" run',
      'GITHUB_TOKEN=${{ secrets.GITHUB_TOKEN }} run',
      'curl -H "X-Api-Key: $API_KEY" x',
      'curl -H "Content-Type: application/json" x',
      'curl -u admin:$PASSWORD x',
      'psql postgres://u:${DB_PASSWORD}@h/db',
      'The pass mark is 80 percent. Bypass: none.',
      'Cookies and sessions are explained below.',
    ];
    for (const text of texts) {
      expect(mask(text, 'markdown'), text).toEqual({ content: text, masked: false });
    }
    const doc = json({
      author: 'Jane',
      max_tokens: '4096',
      keyboard: 'us',
      monkey: 'george',
      primary_key: 'user_id',
      base_url: 'https://example.com/api',
      hooks: { PreToolUse: [{ command: 'MAX_TOKENS=lots AUTHOR=jane run' }] },
    });
    expect(mask(doc, 'json')).toEqual({ content: doc, masked: false });
  });

  it('is stable on the new shapes', () => {
    for (const [text] of mdRows) {
      const once = mask(text, 'markdown').content;
      expect(mask(once, 'markdown'), text).toEqual({ content: once, masked: false });
    }
    for (const [command] of hookRows) {
      const once = mask(hookCommand(command), 'json').content;
      expect(mask(once, 'json'), command).toEqual({ content: once, masked: false });
    }
  });

  it('two different secrets mask the new shapes to the same text', () => {
    const other = 'Wy2' + 'ZZZZ'.repeat(6) + 'k3';
    for (const [text] of mdRows) {
      const swapped = text.split(tok).join(other).split(gh).join(gh2);
      expect(mask(swapped, 'markdown').content, text).toBe(mask(text, 'markdown').content);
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
