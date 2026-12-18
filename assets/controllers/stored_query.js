import { listOperators, toValuesArray } from './list_values.js';

// The name react-querybuilder gives a field, an operator or a value not picked yet
// (defaultPlaceholderFieldName, defaultPlaceholderOperatorName, defaultPlaceholderValueName).
// Written out so the tests run this module without the library.
const placeholderName = '~';

const rangeOperators = ['between', 'notBetween'];
const daysOperators = ['<=ndays', '>=ndays'];
const valuelessOperators = ['null', 'notNull'];
// The operators whose value is a pattern, or a piece of one: a text looked for inside the field.
const patternOperators = ['contains', 'doesNotContain', 'beginsWith', 'endsWith', 'regex', 'notRegex'];

const isBlank = (value) => null === value || undefined === value || '' === String(value).trim();
// Nothing typed at all. Spaces are not nothing: "contains a space" is a condition.
const isEmpty = (value) => null === value || undefined === value || '' === value;
const isDate = (value) => 'string' === typeof value && /^\d{4}-\d{2}-\d{2}$/.test(value);
const isNumeric = (value) => !isBlank(value) && Number.isFinite(Number(value));
// A number as it is written in a list typed by hand: digits, a sign, a decimal point. Number()
// reads more than that ('0x10' is 16, '1e3' a thousand), which a column compared with the text
// would not.
const isDecimal = (value) => /^[+-]?(\d+(\.\d+)?|\.\d+)$/.test(String(value));

// The two bounds of a 'between' or 'notBetween' rule, whatever shape they came in: the array the
// editor holds, or the comma-separated pair stored before 2.0, where a comma inside a bound is
// escaped with a backslash.
export function toBounds(value) {
    if (Array.isArray(value)) {
        return value.map((bound) => ('string' === typeof bound ? bound.trim() : bound));
    }
    if (isBlank(value)) {
        return [];
    }
    return String(value).split(/(?<!\\),/).map((bound) => bound.replaceAll('\\,', ',').trim());
}

// Two numeric bounds typed the wrong way round are stored in ascending order. The library does
// so on its own for the JsonLogic tree and for nothing else, so "between 5 and 1" used to read
// 1 to 5 in the tree and match nothing in the SQL. Ordered here, they are the same everywhere;
// the processors are asked to keep the order they are given (preserveValueOrder).
const toStoredBounds = (value) => {
    const bounds = toBounds(value);
    const [first, second] = bounds;
    return 2 === bounds.length && isNumeric(first) && isNumeric(second) && Number(second) < Number(first)
        ? [second, first]
        : bounds;
};

// The list an 'in' or 'notIn' rule stores: an array, without the placeholder a rule switched from
// an unpicked 'List of values' select still holds.
const toStoredList = (value) => toValuesArray(value).filter((item) => item !== placeholderName);

// With one bound typed, the editor holds the placeholder in place of the other.
const isMissingBound = (bound) => isBlank(bound) || bound === placeholderName;

const isCompleteRange = (rule, isDateField) => {
    const bounds = toBounds(rule.value);
    if (2 !== bounds.length || bounds.some(isMissingBound)) {
        return false;
    }
    return !isDateField || bounds.every(isDate);
};

// A list has at least one value, and on a typed field every value is of that type: a line that
// is not a date among the dates of an 'in', or not a decimal number among its numbers, is a
// value the field can never hold.
const isCompleteList = (rule, { dateFields, numberFields }) => {
    const items = toStoredList(rule.value);
    if (!items.length) {
        return false;
    }
    if (dateFields.includes(rule.field)) {
        return items.every(isDate);
    }
    return !numberFields.includes(rule.field) || items.every(isDecimal);
};

// A rule is complete when its operator can work with the value it holds. The operator is read
// first, the type of the field second: a list or a pair of bounds is judged as such on any
// field. Nothing is tested for truthiness: 0 and false are values, and so is the empty string of
// a text field, which 'is equal to' can legitimately be compared with. An empty pattern is not
// one: "contains nothing" or "begins with nothing" states no condition, and the processors do
// not even agree on what it would match.
function isCompleteRule(rule, { dateFields, numberFields }) {
    if (isBlank(rule.field) || rule.field === placeholderName
        || isBlank(rule.operator) || rule.operator === placeholderName) {
        return false;
    }
    if (valuelessOperators.includes(rule.operator)) {
        return true;
    }
    if ('valuesList' === rule.operator) {
        return !isBlank(rule.value) && rule.value !== placeholderName;
    }
    if (listOperators.includes(rule.operator)) {
        return isCompleteList(rule, { dateFields, numberFields });
    }
    if (rangeOperators.includes(rule.operator)) {
        return isCompleteRange(rule, dateFields.includes(rule.field));
    }
    if (daysOperators.includes(rule.operator)) {
        return !isBlank(rule.value) && !Number.isNaN(Number(rule.value));
    }
    if (patternOperators.includes(rule.operator) && isEmpty(rule.value)) {
        return false;
    }
    if (dateFields.includes(rule.field)) {
        return isDate(rule.value);
    }
    if (numberFields.includes(rule.field)) {
        return !isBlank(rule.value);
    }
    return true;
}

// The value a complete rule is stored with. Lists and bounds are arrays in every processor,
// numeric bounds in ascending order, and an operator that needs no value stores none: whatever
// the rule held before its operator became 'is empty' is not part of the condition. Every other
// value is stored as the editor holds it.
function toStoredRule(rule) {
    if (valuelessOperators.includes(rule.operator)) {
        return { ...rule, value: null };
    }
    if (listOperators.includes(rule.operator)) {
        return { ...rule, value: toStoredList(rule.value) };
    }
    if (rangeOperators.includes(rule.operator)) {
        return { ...rule, value: toStoredBounds(rule.value) };
    }
    return rule;
}

// The query as it is stored, whatever the processor: the one the editor holds, without the rules
// the user has not completed and without the groups left empty by them. The three processors
// format this result and nothing else, so the tree, the SQL and the native tree always carry
// the same rules. An incomplete rule left in one of them is a rule that means something else in
// each: an 'in' with no value matches nothing as JsonLogic and is dropped from the SQL, and an
// empty group is dropped from the tree and written "(1 = 1)" in the SQL.
//
// The root group is returned even with no rule left: the caller reads "no condition" from it.
export function toStoredQuery(group, { dateFields = [], numberFields = [] } = {}) {
    const rules = [];
    for (const rule of group?.rules ?? []) {
        // The string of an independent combinator, never emitted by this editor.
        if (!rule || 'object' !== typeof rule) {
            continue;
        }
        if (Array.isArray(rule.rules)) {
            const nestedGroup = toStoredQuery(rule, { dateFields, numberFields });
            if (nestedGroup.rules.length) {
                rules.push(nestedGroup);
            }
            continue;
        }
        if (isCompleteRule(rule, { dateFields, numberFields })) {
            rules.push(toStoredRule(rule));
        }
    }
    return { ...group, rules };
}

// The rules of a query toStoredQuery leaves out, by id, as the validation map the editor marks
// them from: the same test decides what is shown as incomplete and what is not stored. Groups
// are not listed, an empty one holds nothing to lose.
export function toValidationMap(group, { dateFields = [], numberFields = [] } = {}, validationMap = {}) {
    for (const rule of group?.rules ?? []) {
        if (!rule || 'object' !== typeof rule) {
            continue;
        }
        if (Array.isArray(rule.rules)) {
            toValidationMap(rule, { dateFields, numberFields }, validationMap);
            continue;
        }
        if (undefined !== rule.id && !isCompleteRule(rule, { dateFields, numberFields })) {
            validationMap[rule.id] = false;
        }
    }
    return validationMap;
}
