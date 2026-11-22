/** Pure signature-help and hover documentation for PlexiScript IntelliSense. */
const DOCS = {
    javascript: {
        console: { signature: 'console', doc: 'The global object providing access to the console.', example: 'console.log("hello")' },
        log: { signature: 'console.log(...data: any): void', doc: 'Prints a message to the console.', example: 'console.log("value:", x)' },
        error: { signature: 'console.error(...data: any): void', doc: 'Prints an error message to stderr.', example: 'console.error("failed")' },
        map: { signature: 'array.map(callback(value, index, array)): any[]', doc: 'Creates a new array with the results of calling a function on every element.', example: '[1,2,3].map(n => n * 2)' },
        filter: { signature: 'array.filter(predicate(value, index)): any[]', doc: 'Returns elements passing the predicate.', example: 'xs.filter(x => x > 0)' },
        forEach: { signature: 'array.forEach(callback(value, index)): void', doc: 'Runs a function once for each element.', example: 'xs.forEach(console.log)' },
        reduce: { signature: 'array.reduce(callback(acc, value), initial?): any', doc: 'Reduces an array to a single value.', example: 'xs.reduce((a, b) => a + b, 0)' },
        JSON: { signature: 'JSON', doc: 'Provides JSON.parse and JSON.stringify.', example: 'JSON.stringify(value)' },
        stringify: { signature: 'JSON.stringify(value, replacer?, space?): string', doc: 'Converts a value to a JSON string.', example: 'JSON.stringify({ ok: true })' },
        parse: { signature: 'JSON.parse(text, reviver?): any', doc: 'Parses a JSON string.', example: 'JSON.parse(text)' },
        Promise: { signature: 'new Promise(executor): Promise', doc: 'Represents an eventual completion of an async operation.', example: 'await Promise.resolve(1)' },
        async: { signature: 'async function', doc: 'Declares an asynchronous function returning a Promise.', example: 'async function load() {}' },
        await: { signature: 'await expression', doc: 'Pauses an async function until a Promise settles.', example: 'const r = await fetch(url)' },
    },
    typescript: {
        interface: { signature: 'interface Name { ... }', doc: 'Declares a named object type.', example: 'interface User { id: number }' },
        type: { signature: 'type Name = ...', doc: 'Declares a type alias.', example: 'type Id = string | number' },
        readonly: { signature: 'readonly property: T', doc: 'Marks a property immutable after construction.', example: 'readonly id: string' },
        keyof: { signature: 'keyof T', doc: 'Union of the keys of T.', example: 'type K = keyof User' },
    },
    python: {
        print: { signature: 'print(*objects, sep=" ", end="\\n"): None', doc: 'Prints objects to standard output.', example: 'print("hello", name)' },
        def: { signature: 'def name(params): ...', doc: 'Defines a function.', example: 'def add(a, b): return a + b' },
        len: { signature: 'len(obj): int', doc: 'Returns the number of items in a container.', example: 'len(items)' },
        range: { signature: 'range(start, stop?, step?): range', doc: 'Returns an immutable number sequence.', example: 'for i in range(10):' },
        append: { signature: 'list.append(item): None', doc: 'Adds an item to the end of a list.', example: 'items.append(x)' },
    },
    css: {
        display: { signature: 'display: flex | grid | block | none | ...', doc: 'Sets the inner display type.', example: 'display: flex;' },
        flex: { signature: 'flex: <grow> <shrink> <basis>', doc: 'Shorthand for flex properties.', example: 'flex: 1;' },
        color: { signature: 'color: <color>', doc: 'Sets the foreground color.', example: 'color: #fff;' },
    },
    json: {}, markdown: {}, plaintext: {},
};

export function wordAt(content, offset) {
    const text = String(content == null ? '' : content);
    if (!Number.isFinite(offset) || offset < 0 || offset > text.length) return null;
    const isWord = (ch) => /[A-Za-z0-9_$]/.test(ch);
    let start = offset;
    let end = offset;
    while (start > 0 && isWord(text[start - 1])) start -= 1;
    while (end < text.length && isWord(text[end])) end += 1;
    if (start === end) return null;
    return { word: text.slice(start, end), start, end };
}

export function hoverDocs(language, name) {
    const table = DOCS[language];
    if (!table || !name) return null;
    return table[String(name)] || null;
}

export function signatureHelp(language, name) {
    const doc = hoverDocs(language, name);
    if (!doc) return null;
    const params = [];
    const match = /\(([^)]*)\)/.exec(doc.signature || '');
    if (match && match[1].trim()) {
        match[1].split(',').forEach((part) => { const p = part.trim(); if (p) params.push(p); });
    }
    return { label: doc.signature, parameters: params, doc: doc.doc, example: doc.example || '' };
}

export default { wordAt, hoverDocs, signatureHelp };
