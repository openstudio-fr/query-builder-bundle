import { test } from 'node:test';
import assert from 'node:assert/strict';
import { likeEscapeCharacter, likeOperators, toLikePattern } from '../controllers/like_pattern.js';

test('each operator puts its wildcards around the text', () => {
    assert.equal(toLikePattern('contains', 'abc'), '%abc%');
    assert.equal(toLikePattern('doesNotContain', 'abc'), '%abc%');
    assert.equal(toLikePattern('beginsWith', 'abc'), 'abc%');
    assert.equal(toLikePattern('endsWith', 'abc'), '%abc');
});

test('a wildcard the user typed is escaped', () => {
    assert.equal(toLikePattern('contains', '50%'), '%50!%%');
    assert.equal(toLikePattern('beginsWith', 'a_b'), 'a!_b%');
    assert.equal(toLikePattern('endsWith', '%_'), '%!%!_');
});

test('the escape character itself is escaped', () => {
    assert.equal(likeEscapeCharacter, '!');
    assert.equal(toLikePattern('contains', 'wow!'), '%wow!!%');
    assert.equal(toLikePattern('contains', '!%'), '%!!!%%');
});

test('a backslash, a quote and a bracket are left as typed', () => {
    assert.equal(toLikePattern('contains', "a\\b'c[d]"), "%a\\b'c[d]%");
});

test('a value that is not a string is read as its text', () => {
    assert.equal(toLikePattern('contains', 0), '%0%');
    assert.equal(toLikePattern('beginsWith', null), '%');
});

test('any other operator has no pattern', () => {
    assert.equal(toLikePattern('=', 'abc'), null);
    assert.equal(toLikePattern('regex', 'abc'), null);
    assert.equal(toLikePattern('toString', 'abc'), null);
    assert.deepEqual(likeOperators, ['contains', 'doesNotContain', 'beginsWith', 'endsWith']);
});
