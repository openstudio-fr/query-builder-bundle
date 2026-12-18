// A Node module hook: the controller imports the stylesheet of the library, which a browser
// build handles and Node cannot load. Under the tests a stylesheet is an empty module.
export async function load(url, context, nextLoad) {
    if (url.endsWith('.css')) {
        return { format: 'module', source: '', shortCircuit: true };
    }
    return nextLoad(url, context);
}
