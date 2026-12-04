// @vitest-environment jsdom
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = path.join(dir, name);
    return statSync(p).isDirectory()
      ? files(p)
      : /\.tsx?$/.test(name)
        ? [p]
        : [];
  });
}

/** Every string literal, template piece and JSX text in a source file that holds a semicolon. */
function semicolonStrings(file: string): string[] {
  const src = ts.createSourceFile(
    file,
    readFileSync(file, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
    file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const hits: string[] = [];
  const visit = (n: ts.Node) => {
    if (
      (ts.isStringLiteral(n) ||
        ts.isNoSubstitutionTemplateLiteral(n) ||
        ts.isTemplateHead(n) ||
        ts.isTemplateMiddle(n) ||
        ts.isTemplateTail(n) ||
        ts.isJsxText(n)) &&
      n.text.includes(';') &&
      !/&#?\w+;/.test(n.text)
    ) {
      hits.push(`${path.basename(file)}: ${n.text.trim().slice(0, 80)}`);
    }
    ts.forEachChild(n, visit);
  };
  visit(src);
  return hits;
}

describe('wording', () => {
  it('[WORD-01] no visible text or accessible name contains a semicolon', () => {
    // Every string the app can show lives in the renderer, the main process
    // (dialogs, status problems, errors, the library README) or shared code.
    const hits = ['src/renderer', 'src/main', 'src/shared']
      .flatMap(files)
      .flatMap(semicolonStrings);
    expect(hits).toEqual([]);
  });

  it('[WORD-01] the README has no semicolons outside code blocks', () => {
    const text = readFileSync('README.md', 'utf8')
      .replace(/```[\s\S]*?```/g, '')
      .replace(/`[^`]*`/g, '');
    expect(text.split('\n').filter((l) => l.includes(';'))).toEqual([]);
  });
});
