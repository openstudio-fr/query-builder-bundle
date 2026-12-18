import { before, test } from 'node:test';
import assert from 'node:assert/strict';
import { likeOperators, toLikePattern } from '../../controllers/like_pattern.js';
import { toLowerCasePattern } from '../../controllers/regex_pattern.js';
import { consoleMessages, editorState, fields, measure, mount, unmount } from './harness.mjs';
import { completeStates, incompleteStates, storedBefore2 } from './scenarios.mjs';

const processors = ['native', 'jsonLogic', 'parameterized'];
const measured = {};
// What each scenario opens on, in the format it is written in.
const seeded = {
    ...completeStates,
    ...incompleteStates,
    ...Object.fromEntries(Object.entries(storedBefore2).map(([name, scenario]) => [name, scenario.conditions])),
};

before(async () => {
    for (const [name, conditions] of Object.entries({ ...completeStates, ...incompleteStates })) {
        measured[name] = await measure({ conditions });
    }
    for (const [name, scenario] of Object.entries(storedBefore2)) {
        measured[name] = await measure(scenario);
    }
});

// The rules a native tree holds, in order, groups aside.
const nativeRuleList = (tree) => (tree.rules ?? [])
    .flatMap((item) => (Array.isArray(item.rules) ? nativeRuleList(item) : [item]));
const nativeRules = (tree) => nativeRuleList(tree).length;

// The rules a JsonLogic tree holds, in order: "and" and "or" are groups, "!" negates a group or
// a rule, anything else is the operation of one rule.
const jsonLogicRuleList = (node) => {
    const [operation] = Object.keys(node);
    if (undefined === operation) {
        return [];
    }
    if ('and' === operation || 'or' === operation) {
        return node[operation].flatMap(jsonLogicRuleList);
    }
    if ('!' === operation && ['and', 'or'].includes(Object.keys(node['!'])[0])) {
        return jsonLogicRuleList(node['!']);
    }
    return [node];
};
const jsonLogicRules = (node) => jsonLogicRuleList(node).length;

// The rules a SQL holds, in order, each with the parameters it binds: the controller writes a
// rule as "( ... )" and a group as "(...)".
const sqlRuleList = ({ parameterizedSql }) => {
    if (!parameterizedSql) {
        return [];
    }
    const params = [...parameterizedSql.params];
    return parameterizedSql.sql.split(/(?<!\w)\( /).slice(1).map((fragment) => ({
        fragment,
        params: params.splice(0, fragment.split('?').length - 1),
    }));
};
const sqlRules = (parameterized) => sqlRuleList(parameterized).length;

// The field a rule reads and the values it compares it with, as texts, in each output. A value
// is compared as the user typed it, so what an output adds to it is taken off or added here: the
// delimiters of a pattern in the tree, the wildcards of a LIKE and the lower case of a pattern
// in the SQL, both from the modules the controller builds them with.
const valuelessOperators = ['null', 'notNull'];
const regexOperators = ['regex', 'notRegex'];
const asTexts = (values) => values.map(String);
const leavesOf = (value) => {
    if (Array.isArray(value)) {
        return value.flatMap(leavesOf);
    }
    return value && 'object' === typeof value && !('var' in value) ? Object.values(value).flatMap(leavesOf) : [value];
};
const isField = (leaf) => null !== leaf && 'object' === typeof leaf && !Array.isArray(leaf);
const fieldNames = fields.map((field) => field.name);
const numberFieldNames = fields.filter((field) => 'number' === field.type).map((field) => field.name);

// The pattern the tree holds for a 'regex' rule, without the delimiters and the flags the
// controller adds. Anything else than one well-formed '/…/iu' is a pattern preg_match cannot
// compile: a bare pattern, or one ending at a slash of its own.
const undelimited = (pattern) => {
    assert.match(pattern, /^\/(?:\\.|[^\\/])*\/iu$/s);
    return pattern.slice(1, -3).replaceAll('\\/', '/');
};

const readNativeRule = (rule) => ({ field: rule.field, values: asTexts([rule.value].flat()) });
const readJsonLogicRule = (node, operator) => {
    const leaves = leavesOf(node);
    const values = asTexts(leaves.filter((leaf) => !isField(leaf)));
    return {
        field: leaves.find(isField)?.var,
        values: regexOperators.includes(operator) ? values.map(undelimited) : values,
    };
};
const readSqlRule = ({ fragment, params }) => ({
    field: fragment.match(/\w+/g).find((word) => fieldNames.includes(word)),
    values: asTexts(params),
});
// The operator each output states, in the names of the native tree. The tree is read the way
// the README describes it: a negation wraps 'in', 'contains' and 'between', 'contains' puts the
// field second, 'between' is a '<=' on three operands, 'is empty' an equality with null and, on
// a number field, the field among null and 0.
const negations = { in: 'notIn', contains: 'doesNotContain', between: 'notBetween' };
const isNullAndZero = (list) => Array.isArray(list) && 2 === list.length && list.includes(null) && list.includes(0);
const operatorInTree = (node) => {
    const [operation] = Object.keys(node);
    const operands = node[operation];
    if ('!' === operation) {
        return negations[operatorInTree(operands)];
    }
    if ('in' === operation) {
        if (!isField(operands[0])) {
            return 'contains';
        }
        return isNullAndZero(operands[1]) ? 'null' : 'in';
    }
    if ('<=' === operation && 3 === operands.length) {
        return 'between';
    }
    if (['==', '!='].includes(operation) && null === operands[1]) {
        return '==' === operation ? 'null' : 'notNull';
    }
    return { '==': '=', startsWith: 'beginsWith' }[operation] ?? operation;
};

// What the SQL writes between the field and its first parameter, or the end of the rule.
const sqlOperators = {
    '=': '=', '!=': '!=', '<': '<', '>': '>', '<=': '<=', '>=': '>=',
    contains: 'like', beginsWith: 'like', endsWith: 'like', doesNotContain: 'not like',
    in: 'in', notIn: 'not in', between: 'between', notBetween: 'not between',
    regex: 'regexp', notRegex: 'not regexp', '<=ndays': '<=', '>=ndays': '>=',
    null: 'is null', notNull: 'is not null',
};
const operatorInSql = ({ fragment }, field) => {
    const rule = fragment.replace(`lower(${field})`, field).replace(`datediff( curdate(), ${field} )`, field);
    return new RegExp(`^${field} (.*?)(?: \\(?\\?| ?\\))`).exec(rule)?.[1];
};
const writtenOperatorInSql = (rule) => {
    // 'is empty' also covers 0 on a number field, 'is not empty' is its complement.
    if (valuelessOperators.includes(rule.operator) && numberFieldNames.includes(rule.field)) {
        return 'null' === rule.operator ? `is null or ${rule.field} =` : `is not null and ${rule.field} <>`;
    }
    return sqlOperators[rule.operator];
};

// The groups of each output without their rules: the combinator, the negation, and what the
// group holds in order, 'rule' or another group.
const nativeGroups = (group) => ({
    combinator: group.combinator,
    not: true === group.not,
    holds: group.rules.map((item) => (Array.isArray(item.rules) ? nativeGroups(item) : 'rule')),
});
const isGroupNode = (node) => ['and', 'or'].includes(Object.keys(node)[0]);
const jsonLogicGroups = (node, not = false) => {
    const [operation] = Object.keys(node);
    if ('!' === operation) {
        return jsonLogicGroups(node['!'], true);
    }
    return {
        combinator: operation,
        not,
        holds: node[operation].map((item) => (isGroupNode(item) || ('!' in item && isGroupNode(item['!'])) ? jsonLogicGroups(item) : 'rule')),
    };
};
// A rule is "( ... )", a group "(...)" or "NOT (...)", joined by " and " or " or ". A group
// holding one rule shows no combinator in the SQL.
const sqlGroups = (sql) => {
    let position = 0;
    const readGroup = (not) => {
        const holds = [];
        let combinator = null;
        position += 1;
        while (')' !== sql[position]) {
            assert.ok(position < sql.length, `the SQL does not close its groups: ${sql}`);
            if (sql.startsWith('NOT ', position)) {
                position += 4;
                holds.push(readGroup(true));
            } else if (sql.startsWith('( ', position)) {
                let depth = 0;
                do {
                    depth += { '(': 1, ')': -1 }[sql[position]] ?? 0;
                    position += 1;
                } while (depth > 0);
                holds.push('rule');
            } else {
                holds.push(readGroup(false));
            }
            const joiner = /^ (and|or) /.exec(sql.slice(position));
            if (joiner) {
                [, combinator] = joiner;
                position += joiner[0].length;
            }
        }
        position += 1;
        return { combinator, not, holds };
    };
    return readGroup(false);
};
const withoutLoneCombinators = (group) => ({
    ...group,
    combinator: group.holds.length > 1 ? group.combinator : null,
    holds: group.holds.map((item) => ('rule' === item ? item : withoutLoneCombinators(item))),
});

const writtenInSql = (rule) => {
    if (likeOperators.includes(rule.operator)) {
        return [toLikePattern(rule.operator, rule.value)];
    }
    return regexOperators.includes(rule.operator) ? [toLowerCasePattern(rule.value)] : readNativeRule(rule).values;
};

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
        const stored = nativeRuleList(out.native);
        const inTree = jsonLogicRuleList(out.jsonLogic);
        const inSql = sqlRuleList(out.parameterized);

        assert.equal(inTree.length, stored.length, `${name}: JsonLogic`);
        assert.equal(inSql.length, stored.length, `${name}: SQL`);
        assert.deepEqual(out.parameterized.conditionTree ?? {}, out.jsonLogic, `${name}: wrapped tree`);

        if (!stored.length) {
            continue;
        }

        // The same groups, in the same order, under the same combinators.
        assert.deepEqual(jsonLogicGroups(out.jsonLogic), nativeGroups(out.native), `${name}: groups of the tree`);
        assert.deepEqual(
            sqlGroups(out.parameterized.parameterizedSql.sql),
            withoutLoneCombinators(nativeGroups(out.native)),
            `${name}: groups of the SQL`,
        );

        // As many rules is not the same rules: each one is read field by field, operator by
        // operator, value by value.
        stored.forEach((rule, index) => {
            const tree = readJsonLogicRule(inTree[index], rule.operator);
            const sql = readSqlRule(inSql[index]);

            assert.equal(tree.field, rule.field, `${name}, rule ${index}: field in the tree`);
            assert.equal(sql.field, rule.field, `${name}, rule ${index}: field in the SQL`);
            assert.equal(operatorInTree(inTree[index]), rule.operator, `${name}, rule ${index}: operator in the tree`);
            assert.equal(operatorInSql(inSql[index], rule.field), writtenOperatorInSql(rule), `${name}, rule ${index}: operator in the SQL`);
            // "is empty" compares the field with nothing the user typed.
            if (valuelessOperators.includes(rule.operator)) {
                return;
            }
            assert.deepEqual(tree.values, readNativeRule(rule).values, `${name}, rule ${index}: values in the tree`);
            assert.deepEqual(sql.values, writtenInSql(rule), `${name}, rule ${index}: values in the SQL`);
        });
    }
});

// The rules a scenario is seeded with, a native tree, a JsonLogic one or the wrapper of one.
const seededRules = (conditions) => (Array.isArray(conditions.rules)
    ? nativeRules(conditions)
    : jsonLogicRules(conditions.conditionTree ?? conditions));

test('the editor opens on every rule of the state it is given', () => {
    for (const [name, { editor }] of Object.entries(measured)) {
        assert.equal(editor.length, seededRules(seeded[name]), name);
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

        // Counted from the scenario: an editor that opened on nothing stores nothing, and
        // "as many stored as shown" would hold with none of either.
        assert.ok(nativeRules(completeStates[name]) > 0, name);
        assert.equal(nativeRules(out.native), nativeRules(completeStates[name]), name);
        assert.equal(editor.length, nativeRules(completeStates[name]), name);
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
    // A slash of the pattern is escaped inside the delimiters the tree adds.
    assert.deepEqual(measured.regex.out.jsonLogic, { and: [{ regex: [{ var: 't' }, '/a\\/b/iu'] }] });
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
