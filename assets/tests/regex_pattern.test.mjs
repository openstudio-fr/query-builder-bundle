import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toLowerCasePattern } from '../controllers/regex_pattern.js';

test('the letters of a pattern are put in lower case', () => {
    assert.equal(toLowerCasePattern('ABC'), 'abc');
    assert.equal(toLowerCasePattern('^Foo[A-Z]+$'), '^foo[a-z]+$');
    assert.equal(toLowerCasePattern('École|ÉTÉ'), 'école|été');
});

test('an escape sequence keeps its case', () => {
    assert.equal(toLowerCasePattern('^\\D+$'), '^\\D+$');
    assert.equal(toLowerCasePattern('A\\SB\\WC\\BD'), 'a\\Sb\\Wc\\Bd');
    assert.equal(toLowerCasePattern('\\AX\\Z'), '\\Ax\\Z');
    // An escaped backslash is the sequence: the letter after it is a letter of the pattern.
    assert.equal(toLowerCasePattern('C:\\\\Data'), 'c:\\\\data');
    assert.equal(toLowerCasePattern('A\\'), 'a\\');
});

test('the name of a property and a code point keep their case', () => {
    assert.equal(toLowerCasePattern('\\p{Lu}X'), '\\p{Lu}x');
    assert.equal(toLowerCasePattern('\\P{L}+A'), '\\P{L}+a');
    assert.equal(toLowerCasePattern('\\x{C9}T'), '\\x{C9}t');
});

test('the letters that open a group and a verb keep their case, a group name follows its references', () => {
    assert.equal(toLowerCasePattern('(?P<Year>\\d+)-(?P=Year)'), '(?P<year>\\d+)-(?P=year)');
    assert.equal(toLowerCasePattern('(?<Name>A)\\k<Name>\\g{Name}'), '(?<name>a)\\k<name>\\g{name}');
    assert.equal(toLowerCasePattern('(?U)A+(?-i:B)'), '(?U)a+(?-i:b)');
    assert.equal(toLowerCasePattern('(*UTF8)A'), '(*UTF8)a');
    assert.equal(toLowerCasePattern('(A|B)(?:C)'), '(a|b)(?:c)');
});

test('a value that is not a text is read as one', () => {
    assert.equal(toLowerCasePattern(null), '');
    assert.equal(toLowerCasePattern(undefined), '');
    assert.equal(toLowerCasePattern(12), '12');
});
