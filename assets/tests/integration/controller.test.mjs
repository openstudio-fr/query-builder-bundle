import { before, test } from 'node:test';
import assert from 'node:assert/strict';
import { consoleMessages, editorState, measure, mount, unmount } from './harness.mjs';
import { completeStates, incompleteStates, storedBefore2 } from './scenarios.mjs';

const processors = ['native', 'jsonLogic', 'parameterized'];
const measured = {};

before(async () => {
    for (const [name, conditions] of Object.entries({ ...completeStates, ...incompleteStates })) {
        measured[name] = await measure({ conditions });
    }
    for (const [name, scenario] of Object.entries(storedBefore2)) {
        measured[name] = await measure(scenario);
    }
});

// The rules a native tree holds, groups aside.
const nativeRules = (tree) => (tree.rules ?? [])
    .reduce((count, item) => count + (Array.isArray(item.rules) ? nativeRules(item) : 1), 0);

// The rules a JsonLogic tree holds: "and" and "or" are groups, "!" negates a group or a rule,
// anything else is the operation of one rule.
const jsonLogicRules = (node) => {
    const [operation] = Object.keys(node);
    if (undefined === operation) {
        return 0;
    }
    if ('and' === operation || 'or' === operation) {
        return node[operation].reduce((count, item) => count + jsonLogicRules(item), 0);
    }
    if ('!' === operation && ['and', 'or'].includes(Object.keys(node['!'])[0])) {
        return jsonLogicRules(node['!']);
    }
    return 1;
};

// The rules a SQL holds: the controller writes each of them as "( ... )", a group as "(...)".
const sqlRules = (parameterized) => (parameterized.parameterizedSql?.sql.match(/(?<!\w)\( /g) ?? []).length;

// Every set of three outputs a scenario produced: the first save, then each of them reopened.
const everyOutput = () => Object.entries(measured).flatMap(([name, scenario]) => [
    [name, scenario.out],
    ...processors.map((processor) => [`${name}, reopened from ${processor}`, scenario.roundTrip[processor]]),
]);

test('no SQL carries the neutral clause of an empty query', () => {
    for (const [name, out] of everyOutput()) {
        assert.ok(!JSON.stringify(out.parameterized).includes('1 = 1'), name);
    }
});

test('the tree, the SQL and the native tree carry the same rules', () => {
    for (const [name, out] of everyOutput()) {
        const stored = nativeRules(out.native);

        assert.equal(jsonLogicRules(out.jsonLogic), stored, `${name}: JsonLogic`);
        assert.equal(sqlRules(out.parameterized), stored, `${name}: SQL`);
        assert.deepEqual(out.parameterized.conditionTree ?? {}, out.jsonLogic, `${name}: wrapped tree`);
    }
});

test('a query with nothing to store is the same empty object under every processor', () => {
    for (const [name, out] of everyOutput()) {
        if (0 === nativeRules(out.native)) {
            assert.deepEqual(out, { native: {}, jsonLogic: {}, parameterized: {} }, name);
        }
    }
});

test('a complete rule is stored and carries no note', () => {
    for (const name of Object.keys(completeStates)) {
        const { editor, out } = measured[name];

        assert.equal(nativeRules(out.native), editor.length, name);
        assert.deepEqual(editor.filter((shown) => null !== shown.incompleteNote), [], name);
    }
});

test('the note is on the rules left out, and on those alone', () => {
    for (const [name, { editor, out }] of Object.entries(measured)) {
        const noted = editor.filter((shown) => null !== shown.incompleteNote);

        assert.equal(noted.length, editor.length - nativeRules(out.native), name);
        assert.deepEqual([...new Set(noted.map((shown) => shown.incompleteNote))], noted.length ? ['This rule is incomplete'] : [], name);
    }
});

// The rules and the nested groups of a native tree.
const nativeNodes = (tree) => (tree.rules ?? [])
    .reduce((count, item) => count + 1 + (Array.isArray(item.rules) ? nativeNodes(item) : 0), 0);

test('an incomplete state is stored without the rules and the groups that state nothing', () => {
    for (const [name, seeded] of Object.entries(incompleteStates)) {
        const stored = measured[name].out.native;

        assert.ok(nativeNodes(stored) < nativeNodes(seeded) || 0 === nativeNodes(seeded), name);
        assert.ok(!JSON.stringify(stored).includes('"rules":[]'), name);
    }
});

test('what is stored reopens and is stored again unchanged, under each processor', () => {
    for (const [name, scenario] of Object.entries(measured)) {
        for (const processor of processors) {
            assert.deepEqual(scenario.roundTrip[processor], scenario.out, `${name}, reopened from ${processor}`);
        }
    }
});

test('a wildcard typed in a text is escaped in the LIKE, and left as typed in the trees', () => {
    const { out } = measured['contains wildcards'];

    assert.deepEqual(out.parameterized.parameterizedSql, { sql: "(( t like ? escape '!' ))", params: ['%50!%!_!!%'] });
    assert.deepEqual(out.jsonLogic, { and: [{ in: ['50%_!', { var: 't' }] }] });
    assert.deepEqual(out.native.rules, [{ field: 't', operator: 'contains', value: '50%_!' }]);
});

test('a pattern is bound in lower case in the SQL, its escape sequences aside, and left as typed in the trees', () => {
    const { out } = measured['regex, capitals and an escape sequence'];

    assert.deepEqual(out.parameterized.parameterizedSql, { sql: '(( lower(t) regexp ? ))', params: ['^\\D+abc$'] });
    assert.deepEqual(out.jsonLogic, { and: [{ regex: [{ var: 't' }, '/^\\D+ABC$/iu'] }] });
    assert.deepEqual(out.native.rules, [{ field: 't', operator: 'regex', value: '^\\D+ABC$' }]);
    assert.deepEqual(measured.notRegex.out.parameterized.parameterizedSql, { sql: '(( lower(t) not regexp ? ))', params: ['^x'] });
});

test('the four LIKE operators share one form', () => {
    const sqlOf = (name) => measured[name].out.parameterized.parameterizedSql;

    assert.deepEqual(sqlOf('contains'), { sql: "(( t like ? escape '!' ))", params: ['%x%'] });
    assert.deepEqual(sqlOf('doesNotContain'), { sql: "(( t not like ? escape '!' ))", params: ['%x%'] });
    assert.deepEqual(sqlOf('beginsWith'), { sql: "(( t like ? escape '!' ))", params: ['x%'] });
    assert.deepEqual(sqlOf('endsWith'), { sql: "(( t like ? escape '!' ))", params: ['%x'] });
});

test('numeric bounds typed the wrong way round are in ascending order everywhere', () => {
    const { out } = measured['between numbers, reversed'];

    assert.deepEqual(out.native.rules[0].value, ['1', '5']);
    assert.deepEqual(out.parameterized.parameterizedSql.params, ['1', '5']);
    assert.deepEqual(out.jsonLogic, measured['between numbers, array'].out.jsonLogic);
});

test('lists and bounds are arrays in the native tree', () => {
    assert.deepEqual(measured['in textarea, commas and blanks'].out.native.rules[0].value, ['x', 'y', 'z']);
    assert.deepEqual(measured['in multiselect'].out.native.rules[0].value, ['a', 'Dupont, Jean']);
    assert.deepEqual(measured['between numbers'].out.native.rules[0].value, ['1', '5']);
    assert.deepEqual(measured['native in string (multiselect)'].out.native.rules[0].value, ['a', 'b']);
});

test('"is not empty" stores no value, whatever the rule held before', () => {
    assert.deepEqual(measured['notNull text, leftover value'].out.native.rules, [{ field: 't', operator: 'notNull', value: null }]);
    assert.deepEqual(measured['notNull text, leftover value'].out, measured['notNull text'].out);
});

test('an incomplete rule next to a complete one leaves the complete one alone', () => {
    const expected = measured['text ='].out.native.rules.length;

    assert.equal(expected, 1);
    for (const name of ['a AND in []', 'a OR in []', 'a OR empty group', 'a OR doesNotContain empty', 'a AND notRegex empty']) {
        assert.deepEqual(measured[name].out.native, {
            combinator: name.includes(' OR ') ? 'or' : 'and',
            rules: [{ field: 'a', operator: '=', value: '1' }],
        }, name);
    }
});

test('a value stored before 2.0 that states no condition is gone once saved again', () => {
    for (const name of ['jsonLogic in []', 'jsonLogic == ~', 'jsonLogic startsWith empty', 'native = ~', 'parameterized in [] and (1 = 1)']) {
        assert.deepEqual(measured[name].out, { native: {}, jsonLogic: {}, parameterized: {} }, name);
    }
    // On a field without values, "~" is a text like any other.
    assert.equal(nativeRules(measured['native = ~ on a field without values'].out.native), 1);
});

test('the note is written in the language of the editor', async () => {
    const element = await mount({ conditions: incompleteStates['a AND in []'], lang: 'fr' });
    const notes = editorState(element).map((shown) => shown.incompleteNote);
    await unmount(element);

    assert.deepEqual(notes, [null, 'Cette règle est incomplète']);
});

test('nothing is reported on the console', () => {
    assert.deepEqual(consoleMessages, []);
});
