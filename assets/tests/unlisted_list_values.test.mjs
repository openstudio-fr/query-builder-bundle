import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toValuesArray, unlistedListValues } from '../controllers/unlisted_list_values.js';

test('a stored value the field does not list is returned as an extra option', () => {
    const query = {
        combinator: 'and',
        rules: [{ field: 'product_brand_id', operator: 'in', value: ['3', '7'] }],
    };

    assert.deepEqual(unlistedListValues('product_brand_id', ['3'], query), [{ name: '7', label: '7' }]);
});

test('values of nested groups and notIn rules are kept, numbers matched as strings', () => {
    const query = {
        combinator: 'and',
        rules: [{
            combinator: 'or',
            rules: [{ field: 'product_brand_id', operator: 'notIn', value: [3, 9] }],
        }],
    };

    assert.deepEqual(unlistedListValues('product_brand_id', [3], query), [{ name: '9', label: '9' }]);
});

test('nothing is added when every stored value is listed, or held by another field or operator', () => {
    const query = {
        combinator: 'and',
        rules: [
            { field: 'product_brand_id', operator: 'in', value: ['3'] },
            { field: 'ref', operator: 'in', value: ['A', 'B'] },
            { field: 'product_brand_id', operator: '=', value: '8' },
        ],
    };

    assert.deepEqual(unlistedListValues('product_brand_id', ['3'], query), []);
});

test('a value met in several rules is returned once', () => {
    const query = {
        combinator: 'and',
        rules: [
            { field: 'product_brand_id', operator: 'in', value: ['3', '7'] },
            { field: 'product_brand_id', operator: 'notIn', value: ['7'] },
        ],
    };

    assert.deepEqual(unlistedListValues('product_brand_id', ['3'], query), [{ name: '7', label: '7' }]);
});

test('the text a rule held before its operator became a list is read as its values', () => {
    const query = {
        combinator: 'and',
        rules: [{ field: 'product_brand_id', operator: 'in', value: '3, 7' }],
    };

    assert.deepEqual(unlistedListValues('product_brand_id', ['3'], query), [{ name: '7', label: '7' }]);
});

test('an array is kept, its items read as strings', () => {
    assert.deepEqual(toValuesArray(['Dupont, Jean', 7]), ['Dupont, Jean', '7']);
});

test('a string is split on commas and newlines, blanks left out', () => {
    assert.deepEqual(toValuesArray('3, 7\n9,,\n'), ['3', '7', '9']);
});

test('no value is an empty list', () => {
    assert.deepEqual(toValuesArray(null), []);
    assert.deepEqual(toValuesArray(undefined), []);
    assert.deepEqual(toValuesArray(''), []);
});
