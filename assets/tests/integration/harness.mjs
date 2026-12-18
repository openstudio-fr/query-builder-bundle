// Runs the real Stimulus controller under jsdom and reads what it writes to the hidden input.
// The libraries come from the node_modules of the repository root (npm ci), at the versions
// assets/package.json pins for the applications.
import { register } from 'node:module';
import { JSDOM } from 'jsdom';

register('./stylesheet_loader.mjs', import.meta.url);

const dom = new JSDOM('<!doctype html><html><body></body></html>', { pretendToBeVisual: true, url: 'http://localhost/' });
for (const key of [
    'window', 'document', 'MutationObserver', 'Element', 'HTMLElement', 'Node', 'Event', 'CustomEvent',
    'HTMLInputElement', 'HTMLSelectElement', 'HTMLTextAreaElement', 'HTMLOptionElement', 'DocumentFragment',
    'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame', 'MouseEvent', 'KeyboardEvent',
]) {
    globalThis[key] = dom.window[key];
}
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });

// Everything the libraries and the controller report while the scenarios run: a test asserts
// there is nothing.
export const consoleMessages = [];
for (const level of ['error', 'warn']) {
    console[level] = (...messageParts) => {
        consoleMessages.push({ level, text: messageParts.map(String).join(' ').slice(0, 300) });
    };
}
// Node says assets/package.json declares no module type each time it loads a controller file.
// That manifest is the one applications install: it is not ours to change for a test.
process.removeAllListeners('warning');
process.on('warning', (warning) => {
    if ('MODULE_TYPELESS_PACKAGE_JSON' !== warning.code) {
        consoleMessages.push({ level: 'warning', text: String(warning.message).slice(0, 300) });
    }
});

const { Application } = await import('@hotwired/stimulus');
const controllerModule = await import('../../controllers/query_builder_controller.js');
Application.start().register('query-builder', controllerModule.default);

const sleep = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

const field = (name, type, extra = {}) => ({ name, type, label: name, labelInformation: null, values: null, operators: null, ...extra });
const listValues = [
    { name: 'a', label: 'A', value: null },
    { name: 'b', label: 'B', value: null },
    { name: 'Dupont, Jean', label: 'Dupont, Jean', value: null },
];
const listOperators = ['=', 'in', 'notIn', 'between'];
export const fields = [
    field('t', 'text'),
    field('a', 'text'),
    field('s', 'text', { values: listValues }),
    field('n', 'number'),
    field('nl', 'number', { operators: listOperators }),
    field('d', 'date'),
    field('dl', 'date', { operators: listOperators }),
    field('b', 'boolean'),
];
const allOperators = ['=', '!=', '<', '>', '<=', '>=', 'between', 'notBetween', 'contains', 'doesNotContain', 'beginsWith',
    'endsWith', 'in', 'notIn', 'null', 'notNull', 'regex', 'notRegex', '<=ndays', '>=ndays', 'valuesList'];

export async function mount({ conditions, processor = 'jsonLogic', lang = 'en' }) {
    const element = document.createElement('div');
    element.setAttribute('data-controller', 'query-builder');
    element.setAttribute('data-query-builder-conditions-value', JSON.stringify(conditions ?? {}));
    element.setAttribute('data-query-builder-fields-value', JSON.stringify(fields));
    element.setAttribute('data-query-builder-operators-value', JSON.stringify(allOperators));
    element.setAttribute('data-query-builder-processor-value', processor);
    element.setAttribute('data-query-builder-lang-value', lang);
    element.innerHTML = '<div data-query-builder-target="queryBuilder"></div>'
        + '<input type="hidden" data-query-builder-target="input" value="__INIT__">';
    document.body.appendChild(element);
    await sleep(60);
    return element;
}

export async function unmount(element) {
    element.remove();
    await sleep(10);
}

// What the editor shows, rule by rule: the operator and the editor a stored value reopens
// under, and whether the rule carries the note of an incomplete one.
export function editorState(element) {
    return [...element.querySelectorAll('.rule')].map((ruleElement) => ({
        field: ruleElement.querySelector('.rule-fields')?.value ?? null,
        operator: ruleElement.querySelector('.rule-operators')?.value ?? null,
        incompleteNote: ruleElement.querySelector('.rule-incomplete')?.textContent ?? null,
    }));
}

// The three outputs of one editor state, obtained by changing the 'processor' value: the
// controller then rewrites the input in the new format without waiting for an edit.
export async function outputs(element) {
    const input = element.querySelector('input[data-query-builder-target="input"]');
    const current = element.getAttribute('data-query-builder-processor-value');
    const written = {};
    for (const processor of [...['native', 'parameterized', 'jsonLogic'].filter((name) => name !== current), current]) {
        element.setAttribute('data-query-builder-processor-value', processor);
        await sleep(20);
        written[processor] = JSON.parse(input.value);
    }
    return written;
}

// One scenario from end to end: the editor state it opens on, the three outputs, then each
// output reopened under its own processor and written again.
export async function measure({ conditions, processor }) {
    const element = await mount({ conditions, processor });
    const measured = { editor: editorState(element), out: await outputs(element), roundTrip: {} };
    await unmount(element);
    for (const stored of ['native', 'jsonLogic', 'parameterized']) {
        const reopened = await mount({ conditions: measured.out[stored], processor: stored });
        measured.roundTrip[stored] = await outputs(reopened);
        await unmount(reopened);
    }
    return measured;
}
