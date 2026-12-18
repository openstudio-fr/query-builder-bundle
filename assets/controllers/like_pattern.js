// The character that escapes a wildcard in the LIKE patterns of the 'parameterized' processor,
// named in the ESCAPE clause that comes with each of them. Not a backslash: MySQL and MariaDB
// read one inside a string literal as an escape of their own, so "escape '\\'" is a different
// statement from one server, or one SQL mode, to the next. An exclamation mark is itself everywhere.
export const likeEscapeCharacter = '!';

const likePatterns = {
    contains: (text) => `%${text}%`,
    doesNotContain: (text) => `%${text}%`,
    beginsWith: (text) => `${text}%`,
    endsWith: (text) => `%${text}`,
};

export const likeOperators = Object.keys(likePatterns);

// The parameter bound to the LIKE of a 'contains', 'doesNotContain', 'beginsWith' or 'endsWith'
// rule: the typed text, matched literally, between the wildcards of its operator. A '%' or a '_'
// the user typed is a character to find, not a wildcard, as it already is when the JsonLogic tree
// is evaluated. Null for any other operator.
export function toLikePattern(operator, value) {
    if (!Object.hasOwn(likePatterns, operator)) {
        return null;
    }
    const text = String(value ?? '').replace(/[!%_]/g, (character) => likeEscapeCharacter + character);

    return likePatterns[operator](text);
}
