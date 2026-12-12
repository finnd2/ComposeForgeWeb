/**
 * The text helpers the Kotlin emitter is assembled from.
 *
 * These were untested while they lived in `kotlinExporter.ts` — the golden files cover their output,
 * but a golden diff tells you *that* something changed, not *which rule* broke. Every case below is a
 * rule that a golden file would only reveal as an unreadable 200-line diff.
 */
import { describe, it, expect } from 'vitest';
import {
  commentLine,
  indentLines,
  localDecl,
  normalizeImport,
  oneLine,
  ratio,
  stateDecl,
} from './kotlinText';

describe('ratio', () => {
  it('never emits NaN for a zero denominator', () => {
    // A zero-width screen used to put `NaN` into the generated Kotlin, which is unparseable.
    expect(ratio(10, 0)).toBe('0');
  });

  it('trims trailing zeros', () => {
    expect(ratio(180, 360)).toBe('0.5');
    expect(ratio(360, 360)).toBe('1');
  });

  it('keeps small fractions meaningful', () => {
    expect(ratio(1, 3)).toBe('0.333333');
  });

  it('handles zero numerator', () => {
    expect(ratio(0, 360)).toBe('0');
  });
});

describe('indentLines', () => {
  it('does not add trailing whitespace to blank lines', () => {
    expect(indentLines(['a', '', 'b'], 2)).toEqual(['  a', '', '  b']);
  });
});

describe('oneLine / commentLine', () => {
  it('collapses newlines into spaces', () => {
    expect(oneLine('a\nb\r\nc')).toBe('a b c');
  });

  it('adds the comment marker only once', () => {
    expect(commentLine('hello')).toBe('// hello');
    expect(commentLine('// already')).toBe('// already');
  });

  it('an empty comment is empty, not a bare marker', () => {
    expect(commentLine('   ')).toBe('');
  });
});

describe('localDecl', () => {
  it('converts the author shorthand into a typed val', () => {
    expect(localDecl('count: Int = 0')).toBe('val count: Int = 0');
  });

  it('converts an untyped shorthand', () => {
    expect(localDecl('name = "x"')).toBe('val name = "x"');
  });

  it('passes an author-written declaration through untouched', () => {
    // Wrapping this again would emit `val x: Int = val x: Int = 0`.
    expect(localDecl('val x: Int = 0')).toBe('val x: Int = 0');
    expect(localDecl('var y = 2')).toBe('var y = 2');
  });

  it('a declaration with no initialiser still compiles', () => {
    expect(localDecl('placeholder')).toBe('val placeholder = Unit');
  });

  it('sanitises the identifier', () => {
    expect(localDecl('my name = 1')).toBe('val my_name = 1');
  });

  it('an empty entry produces nothing rather than a broken line', () => {
    expect(localDecl('   ')).toBe('');
  });
});

describe('stateDecl', () => {
  it('wraps the shorthand in remember + mutableStateOf', () => {
    expect(stateDecl('visible: Boolean = false')).toBe(
      'var visible: Boolean by remember { mutableStateOf(false) }',
    );
  });

  it('does not double-wrap an author-written declaration', () => {
    const written = 'var x by remember { mutableStateOf(0) }';
    expect(stateDecl(written)).toBe(written);
  });

  it('a declaration with no initialiser becomes Unit state', () => {
    expect(stateDecl('flag')).toBe('var flag by remember { mutableStateOf(Unit) }');
  });
});

describe('normalizeImport', () => {
  it('strips the import keyword', () => {
    expect(normalizeImport('import androidx.compose.ui.Modifier')).toBe('androidx.compose.ui.Modifier');
  });

  it('accepts a bare dotted path', () => {
    expect(normalizeImport('  androidx.compose.ui.Modifier  ')).toBe('androidx.compose.ui.Modifier');
  });

  it.each([
    ['a semicolon', 'androidx.compose.ui.Modifier;'],
    ['an inner space', 'androidx compose Modifier'],
    ['empty', '   '],
  ])('rejects %s', (_label, input) => {
    // An import is pasted verbatim into a generated file: this is the gate that keeps junk out.
    expect(normalizeImport(input)).toBeNull();
  });
});
