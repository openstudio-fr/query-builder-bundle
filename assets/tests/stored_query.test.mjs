import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toBounds, toStoredQuery, toValidationMap } from '../controllers/stored_query.js';

const fields = { dateFields: ['created_at'], numberFields: ['total'] };
const group = (rules, combinator = 'and', extra = {}) => ({ combinator, rules, ...extra });
const rule = (field, operator, value) => ({ field, operator, value });
const complete = rule('email', '=', 'a@example.com');

// The rules a group keeps, to state an expectation in one line.
const stored = (rules, combinator = 'and') => toStoredQuery(group(rules, combinator), fields).rules;

test('a complete rule is stored as the editor holds it', () => {
    assert.deepEqual(stored([complete]), [complete]);
});

test('a rule without a field or an operator picked yet is left out', () => {
    assert.deepEqual(stored([complete, rule('~', '~', ''), rule('email', '~', '')]), [complete]);
});

test('"is empty" and "is not empty" need no value, and store none', () => {
    const rules = [rule('email', 'null', null), rule('total', 'notNull', ''), rule('created_at', 'null', '')];

    assert.deepEqual(stored(rules), [rule('email', 'null', null), rule('total', 'notNull', null), rule('created_at', 'null', null)]);
    // What the rule held before its operator became "is empty".
    assert.deepEqual(stored([rule('email', 'notNull', 'a@example.com')]), [rule('email', 'notNull', null)]);
});

test('a "List of values" select left on its placeholder is left out', () => {
    assert.deepEqual(stored([complete, rule('status', 'valuesList', '~')]), [complete]);
    assert.deepEqual(stored([complete, rule('status', 'valuesList', '')]), [complete]);
    assert.deepEqual(stored([complete, rule('status', 'valuesList', null)]), [complete]);
});

test('a picked "List of values" rule is stored', () => {
    assert.deepEqual(stored([rule('status', 'valuesList', 'draft')]), [rule('status', 'valuesList', 'draft')]);
});

test('an "in" or "notIn" rule with no value is left out', () => {
    assert.deepEqual(stored([complete, rule('status', 'in', [])]), [complete]);
    assert.deepEqual(stored([complete, rule('status', 'notIn', '')]), [complete]);
    assert.deepEqual(stored([complete, rule('status', 'in', ' \n,')]), [complete]);
    // The placeholder a rule switched from an unpicked "List of values" select still holds.
    assert.deepEqual(stored([complete, rule('status', 'in', '~')]), [complete]);
});

test('on a date or a number field, every value of a list is of that type', () => {
    const dates = rule('created_at', 'in', '2026-01-01\n2026-02-01');
    const numbers = rule('total', 'notIn', ['1', '2.5', '0']);

    assert.deepEqual(stored([dates, numbers]), [rule('created_at', 'in', ['2026-01-01', '2026-02-01']), numbers]);
    assert.deepEqual(stored([complete, rule('created_at', 'in', '2026-01-01\n2026-02')]), [complete]);
    assert.deepEqual(stored([complete, rule('total', 'in', ['1', 'abc'])]), [complete]);
    // A text field takes any value.
    assert.deepEqual(stored([rule('ref', 'in', ['1', 'abc'])]), [rule('ref', 'in', ['1', 'abc'])]);
});

test('on a number field, a value of a list is a number written in decimal', () => {
    const decimals = rule('total', 'in', ['0', '12', '-3', '+2', '2.50', '.5', '007']);

    assert.deepEqual(stored([decimals]), [decimals]);
    // What JavaScript reads as a number and a column would not: another base, an exponent, a
    // dangling point, a word.
    for (const notDecimal of ['0x10', '0b11', '0o7', '1e3', '1.', '.', '-', '1 000', '1.2.3', 'Infinity', 'NaN']) {
        assert.deepEqual(stored([complete, rule('total', 'in', ['1', notDecimal])]), [complete], notDecimal);
        assert.deepEqual(stored([complete, rule('total', 'notIn', `1\n${notDecimal}`)]), [complete], notDecimal);
    }
});

test('the bounds of a "between" keep the looser reading of a number', () => {
    // Two inputs of type number hold them: what the browser accepts there is a bound.
    assert.deepEqual(stored([rule('total', 'between', ['1e3', '5'])]), [rule('total', 'between', ['5', '1e3'])]);
});

test('an "in" or "notIn" list is stored as an array, whatever its editor', () => {
    assert.deepEqual(stored([rule('status', 'in', ['draft', 'Dupont, Jean'])]), [rule('status', 'in', ['draft', 'Dupont, Jean'])]);
    assert.deepEqual(stored([rule('ref', 'notIn', 'A\nB')]), [rule('ref', 'notIn', ['A', 'B'])]);
    assert.deepEqual(stored([rule('ref', 'in', 'A, B\n\nC,')]), [rule('ref', 'in', ['A', 'B', 'C'])]);
});

test('a "between" or "notBetween" rule missing a bound is left out', () => {
    assert.deepEqual(stored([complete, rule('total', 'between', '1,')]), [complete]);
    assert.deepEqual(stored([complete, rule('total', 'between', ['1', ''])]), [complete]);
    assert.deepEqual(stored([complete, rule('total', 'notBetween', ['1'])]), [complete]);
    assert.deepEqual(stored([complete, rule('total', 'between', '')]), [complete]);
    assert.deepEqual(stored([complete, rule('total', 'between', '1,2,3')]), [complete]);
    // The placeholder the editor holds in place of the bound not typed yet.
    assert.deepEqual(stored([complete, rule('total', 'between', ['5', '~'])]), [complete]);
    assert.deepEqual(stored([complete, rule('total', 'between', ['~', '5'])]), [complete]);
});

test('the two bounds are stored as an array', () => {
    assert.deepEqual(stored([rule('total', 'between', '1,5')]), [rule('total', 'between', ['1', '5'])]);
    assert.deepEqual(stored([rule('total', 'notBetween', ['1', '5'])]), [rule('total', 'notBetween', ['1', '5'])]);
    assert.deepEqual(stored([rule('name', 'between', 'a, b')]), [rule('name', 'between', ['a', 'b'])]);
});

test('a bound of 0 is a bound', () => {
    assert.deepEqual(stored([rule('total', 'between', ['0', '5'])]), [rule('total', 'between', ['0', '5'])]);
    assert.deepEqual(stored([rule('total', 'between', [0, 5])]), [rule('total', 'between', [0, 5])]);
});

test('numeric bounds typed the wrong way round are stored in ascending order', () => {
    assert.deepEqual(stored([rule('total', 'between', ['5', '1'])]), [rule('total', 'between', ['1', '5'])]);
    assert.deepEqual(stored([rule('total', 'between', '10,9')]), [rule('total', 'between', ['9', '10'])]);
    // Not numbers: kept as typed.
    assert.deepEqual(stored([rule('name', 'between', ['b', 'a'])]), [rule('name', 'between', ['b', 'a'])]);
});

test('bounds change places only when both are numbers and the second is the smaller', () => {
    const asTyped = (bounds) => assert.deepEqual(stored([rule('name', 'between', bounds)]), [rule('name', 'between', bounds)], bounds.join());

    // The same number written two ways: neither is the smaller.
    asTyped(['5.0', '5']);
    // One bound that is not a number, on either side.
    asTyped(['a', '5']);
    asTyped(['5', 'a']);
    // What Number() reads and isNumeric does not: a text, compared as a text.
    asTyped(['Infinity', '5']);
});

test('on a date field, both bounds have to be dates', () => {
    const range = rule('created_at', 'between', ['2026-01-01', '2026-02-01']);

    assert.deepEqual(stored([range]), [range]);
    assert.deepEqual(stored([complete, rule('created_at', 'between', ['2026-01-01', '2026-02'])]), [complete]);
});

test('an "ndays" rule without a number is left out', () => {
    assert.deepEqual(stored([complete, rule('created_at', '<=ndays', '')]), [complete]);
    assert.deepEqual(stored([complete, rule('created_at', '>=ndays', null)]), [complete]);
    // The date a rule held before its operator became a number of days.
    assert.deepEqual(stored([complete, rule('created_at', '<=ndays', '2026-01-01')]), [complete]);
});

test('an "ndays" rule with a number is stored, 0 included', () => {
    assert.deepEqual(stored([rule('created_at', '<=ndays', '7')]), [rule('created_at', '<=ndays', '7')]);
    assert.deepEqual(stored([rule('created_at', '>=ndays', '0')]), [rule('created_at', '>=ndays', '0')]);
    assert.deepEqual(stored([rule('created_at', '>=ndays', 0)]), [rule('created_at', '>=ndays', 0)]);
});

test('on a date field, a rule without a whole date is left out', () => {
    assert.deepEqual(stored([complete, rule('created_at', '=', '')]), [complete]);
    assert.deepEqual(stored([complete, rule('created_at', '>', '2026-01')]), [complete]);
    assert.deepEqual(stored([rule('created_at', '>', '2026-01-15')]), [rule('created_at', '>', '2026-01-15')]);
});

test('on a number field, a rule without a value is left out, and 0 is a value', () => {
    assert.deepEqual(stored([complete, rule('total', '=', '')]), [complete]);
    assert.deepEqual(stored([complete, rule('total', '>', null)]), [complete]);
    assert.deepEqual(stored([rule('total', '=', '0')]), [rule('total', '=', '0')]);
    assert.deepEqual(stored([rule('total', '=', 0)]), [rule('total', '=', 0)]);
});

test('spaces alone are no value where a number, a pick or a number of days is expected', () => {
    assert.deepEqual(stored([complete, rule('total', '=', '   ')]), [complete]);
    assert.deepEqual(stored([complete, rule('status', 'valuesList', '  ')]), [complete]);
    assert.deepEqual(stored([complete, rule('created_at', '<=ndays', '  ')]), [complete]);
});

test('an empty text and an unchecked box are values', () => {
    const rules = [rule('email', '=', ''), rule('email', '!=', ''), rule('active', '=', false)];

    assert.deepEqual(stored(rules), rules);
});

test('an empty pattern is left out', () => {
    for (const operator of ['contains', 'doesNotContain', 'beginsWith', 'endsWith', 'regex', 'notRegex']) {
        assert.deepEqual(stored([complete, rule('email', operator, '')]), [complete], operator);
        assert.deepEqual(stored([complete, rule('email', operator, null)]), [complete], operator);
        assert.deepEqual(stored([complete, rule('email', operator, undefined)]), [complete], operator);
        assert.deepEqual(stored([rule('email', operator, 'a')]), [rule('email', operator, 'a')], operator);
    }
});

test('a pattern made of spaces is a pattern', () => {
    assert.deepEqual(stored([rule('name', 'contains', ' ')]), [rule('name', 'contains', ' ')]);
});

test('a group left without rules is left out, at any depth', () => {
    const query = group([
        complete,
        group([]),
        group([rule('status', 'in', [])], 'or'),
        group([group([rule('status', 'valuesList', '~')])], 'and', { not: true }),
    ], 'or');

    assert.deepEqual(toStoredQuery(query, fields), group([complete], 'or'));
});

test('a nested group keeps its combinator, its negation and its complete rules', () => {
    const nested = group([complete, rule('total', '>', '3')], 'or', { not: true });

    assert.deepEqual(toStoredQuery(group([nested, rule('total', '=', '')]), fields), group([nested]));
});

test('a query with nothing complete is the root group with no rule', () => {
    assert.deepEqual(toStoredQuery(group([rule('status', 'in', []), group([])], 'or'), fields), group([], 'or'));
    assert.deepEqual(toStoredQuery(group([]), fields), group([]));
});

test('what is not a group with rules yet holds no rule', () => {
    assert.deepEqual(toStoredQuery(undefined, fields), { rules: [] });
    assert.deepEqual(toStoredQuery({ combinator: 'or' }, fields), group([], 'or'));
    assert.deepEqual(toValidationMap(undefined, fields), {});
    assert.deepEqual(toValidationMap({ combinator: 'or' }, fields), {});
});

test('the string of an independent combinator is left out', () => {
    assert.deepEqual(stored([complete, 'and', complete]), [complete, complete]);
});

test('without field types, only the operator is judged', () => {
    const rules = [rule('total', '=', ''), rule('created_at', '=', '')];

    assert.deepEqual(toStoredQuery(group(rules)).rules, rules);
    assert.deepEqual(toStoredQuery(group([rule('total', 'in', '')])).rules, []);
});

test('bounds are read from an array or from the comma-separated pair stored before 2.0', () => {
    assert.deepEqual(toBounds(['1', ' 5 ']), ['1', '5']);
    assert.deepEqual(toBounds('1,5'), ['1', '5']);
    assert.deepEqual(toBounds('Smith\\, A,Smith\\, Z'), ['Smith, A', 'Smith, Z']);
    assert.deepEqual(toBounds('1,'), ['1', '']);
    assert.deepEqual(toBounds(''), []);
    assert.deepEqual(toBounds(null), []);
});

test('the validation map lists the rules that are not stored, by id, at any depth', () => {
    const withId = (id, field, operator, value) => ({ id, ...rule(field, operator, value) });
    const query = group([
        withId('complete', 'email', '=', 'a@example.com'),
        withId('emptyList', 'status', 'in', []),
        withId('unpicked', '~', '~', ''),
        { id: 'emptyGroup', ...group([]) },
        { id: 'nested', ...group([withId('emptyPattern', 'email', 'contains', ''), withId('zero', 'total', '=', 0)], 'or') },
        'and',
    ]);

    assert.deepEqual(toValidationMap(query, fields), { emptyList: false, unpicked: false, emptyPattern: false });
});

test('the validation map and the stored query judge a rule the same way', () => {
    const rules = [
        rule('email', '=', ''), rule('email', 'contains', ''), rule('total', '=', ''), rule('total', '=', 0),
        rule('created_at', '>', '2026-01'), rule('total', 'between', ['5', '~']), rule('status', 'valuesList', '~'),
        rule('created_at', '<=ndays', '7'), rule('email', 'null', ''), rule('total', 'in', ['1', 'abc']),
    ].map((item, index) => ({ id: `r${index}`, ...item }));
    const storedIds = toStoredQuery(group(rules), fields).rules.map((item) => item.id);
    const markedIds = Object.keys(toValidationMap(group(rules), fields));

    assert.deepEqual([...storedIds, ...markedIds].sort(), rules.map((item) => item.id).sort());
    assert.equal(storedIds.filter((id) => markedIds.includes(id)).length, 0);
});

test('a rule without an id cannot be marked', () => {
    assert.deepEqual(toValidationMap(group([rule('status', 'in', [])]), fields), {});
});
