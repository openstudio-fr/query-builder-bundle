export const listOperators = ['in', 'notIn'];

// The list of an 'in' or 'notIn' rule read as the array a multiselect holds, whatever shape it
// came in: an array is kept as is, the comma-separated string of a list saved before the
// multiselect is split, and so is the text a rule held under another operator.
export function toValuesArray(value) {
    if (Array.isArray(value)) {
        return value.map(String);
    }
    if (null === value || undefined === value) {
        return [];
    }
    return String(value).split(/[\n,]/).map((item) => item.trim()).filter((item) => '' !== item);
}

// A multiselect only keeps what its options hold: an 'in' or 'notIn' list holding a value its
// field no longer lists (a hidden row, a label missing in the admin's locale) would reopen
// without it, and the first change to the selection would save the list without it. Each such
// value of the field's rules is returned as an extra option, labelled with the raw value, so the
// rule reopens and saves as it was stored.
export function unlistedListValues(fieldName, listedValues, query) {
    const listed = new Set(listedValues.map(String));
    const unlisted = new Set();
    const collect = (group) => {
        for (const rule of group?.rules ?? []) {
            if (rule && Array.isArray(rule.rules)) {
                collect(rule);
                continue;
            }
            if (!rule || rule.field !== fieldName || !listOperators.includes(rule.operator)) {
                continue;
            }
            toValuesArray(rule.value)
                .filter((value) => !listed.has(value))
                .forEach((value) => unlisted.add(value));
        }
    };
    collect(query);

    return [...unlisted].map((value) => ({ name: value, label: value }));
}
