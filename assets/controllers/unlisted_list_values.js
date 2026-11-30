const listOperators = ['in', 'notIn'];

// A multiselect only keeps what its options hold: an 'in' or 'notIn' list holding a value its
// field no longer lists (a hidden row, a label missing in the admin's locale) would reopen
// without it, and the first change to the selection would save the list without it. Each such
// value is offered as an extra option on its field, labelled with the raw value, so the rule
// reopens and saves as it was stored.
export function withUnlistedListValues(fields, query) {
    const unlisted = new Map();
    const collect = (group) => {
        for (const rule of group?.rules ?? []) {
            if (rule && Array.isArray(rule.rules)) {
                collect(rule);
                continue;
            }
            if (!rule || !listOperators.includes(rule.operator) || !Array.isArray(rule.value)) {
                continue;
            }
            const values = unlisted.get(rule.field) ?? new Set();
            rule.value.forEach((value) => values.add(String(value)));
            unlisted.set(rule.field, values);
        }
    };
    collect(query);

    return fields.map((field) => {
        if (!field.values?.length || !unlisted.has(field.name)) {
            return field;
        }
        const listed = new Set(field.values.map((value) => String(value.name)));
        const extra = [...unlisted.get(field.name)]
            .filter((value) => !listed.has(value))
            .map((value) => ({ name: value, label: value }));

        return extra.length ? { ...field, values: [...field.values, ...extra] } : field;
    });
}
