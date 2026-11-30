import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withUnlistedListValues } from '../controllers/unlisted_list_values.js';

const brandField = {
    name: 'product_brand_id',
    label: 'Brand',
    values: [{ name: '3', label: 'Visible brand' }],
};

test('a stored value the field does not list is offered as an extra option', () => {
    const query = {
        combinator: 'and',
        rules: [{ field: 'product_brand_id', operator: 'in', value: ['3', '7'] }],
    };

    const [field] = withUnlistedListValues([brandField], query);

    assert.deepEqual(field.values, [
        { name: '3', label: 'Visible brand' },
        { name: '7', label: '7' },
    ]);
});

test('values of nested groups and notIn rules are kept, numbers matched as strings', () => {
    const query = {
        combinator: 'and',
        rules: [{
            combinator: 'or',
            rules: [{ field: 'product_brand_id', operator: 'notIn', value: [3, 9] }],
        }],
    };

    const [field] = withUnlistedListValues([brandField], query);

    assert.deepEqual(field.values.map((value) => value.name), ['3', '9']);
});

test('fields are left untouched when every stored value is listed', () => {
    const textField = { name: 'ref', label: 'Ref' };
    const query = {
        combinator: 'and',
        rules: [
            { field: 'product_brand_id', operator: 'in', value: ['3'] },
            { field: 'ref', operator: 'in', value: 'A\nB' },
            { field: 'product_brand_id', operator: '=', value: '8' },
        ],
    };

    const fields = withUnlistedListValues([brandField, textField], query);

    assert.equal(fields[0], brandField);
    assert.equal(fields[1], textField);
});
