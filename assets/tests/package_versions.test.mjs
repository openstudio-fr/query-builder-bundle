import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));

// The integration tests run the controller against the libraries of the root package.json.
// They prove something about what applications get only while those are the versions
// assets/package.json pins for them.
test('the integration tests run the versions the importmap pins', () => {
    const tested = read('../../package.json').devDependencies;
    const pinned = read('../package.json').symfony.importmap;

    for (const [name, version] of Object.entries(tested)) {
        if ('jsdom' === name) {
            continue;
        }
        assert.equal(version, pinned[name], name);
    }
    assert.ok(Object.keys(tested).length > 1);
});
