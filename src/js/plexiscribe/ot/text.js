// Text operations: retain/insert/delete component lists.
//
// Components: positive integer = retain N chars, string = insert, negative
// integer = delete -N chars. Mirrors ot.js's TextOperation representation.

export function isRetain(component) {
    return typeof component === "number" && component > 0;
}

export function isInsert(component) {
    return typeof component === "string";
}

export function isDelete(component) {
    return typeof component === "number" && component < 0;
}

export function textBaseLength(components) {
    let length = 0;
    (components || []).forEach(function (component) {
        if (isRetain(component)) length += component;
        else if (isDelete(component)) length += -component;
    });
    return length;
}

export function isNoopTextOp(components) {
    if (!components || components.length === 0) return true;
    return components.length === 1 && isRetain(components[0]);
}

/** Apply retain/insert/delete components to a string, returning the result. */
export function applyTextComponents(str, components) {
    const parts = [];
    let index = 0;
    (components || []).forEach(function (component) {
        if (isRetain(component)) {
            parts.push(str.slice(index, index + component));
            index += component;
        } else if (isInsert(component)) {
            parts.push(component);
        } else {
            index += -component;
        }
    });
    return parts.join("");
}

/**
 * Build a component list from a diff between two strings (the common
 * prefix/suffix are retained; the middle is deleted then inserted).
 */
export function diffTextComponents(oldText, newText) {
    const oldStr = oldText == null ? "" : String(oldText);
    const newStr = newText == null ? "" : String(newText);
    if (oldStr === newStr) return [];

    let start = 0;
    while (start < oldStr.length && start < newStr.length && oldStr[start] === newStr[start]) {
        start++;
    }
    let oldEnd = oldStr.length;
    let newEnd = newStr.length;
    while (oldEnd > start && newEnd > start && oldStr[oldEnd - 1] === newStr[newEnd - 1]) {
        oldEnd--;
        newEnd--;
    }

    const components = [];
    if (start > 0) components.push(start);
    if (oldEnd > start) components.push(-(oldEnd - start));
    if (newEnd > start) components.push(newStr.slice(start, newEnd));
    const suffix = oldStr.length - oldEnd;
    if (suffix > 0) components.push(suffix);
    return components;
}

/** Build a text op targeting one block from retain/insert/delete components. */
export function makeTextOp(blockId, components) {
    return { op_type: "text", block_id: blockId, ops: components || [] };
}

/**
 * Transform two concurrent text operations (port of ot.js's TextOperation
 * transform). Both must have the same base length. Returns [opsA', opsB'].
 */
export function transformTextOps(opsA, opsB) {
    if (textBaseLength(opsA) !== textBaseLength(opsB)) {
        throw new Error("Both operations have to have the same base length");
    }
    const primeA = [];
    const primeB = [];
    let i1 = 0;
    let i2 = 0;
    let op1 = opsA[i1++];
    let op2 = opsB[i2++];

    for (;;) {
        if (op1 === undefined && op2 === undefined) break;

        if (isInsert(op1)) {
            primeA.push(op1);
            primeB.push(op1.length); // retain over the insert
            op1 = opsA[i1++];
            continue;
        }
        if (isInsert(op2)) {
            primeA.push(op2.length);
            primeB.push(op2);
            op2 = opsB[i2++];
            continue;
        }
        if (op1 === undefined || op2 === undefined) {
            throw new Error("The two operations aren't compatible");
        }

        let minl;
        if (isRetain(op1) && isRetain(op2)) {
            if (op1 > op2) {
                minl = op2;
                op1 -= op2;
                op2 = opsB[i2++];
            } else if (op1 === op2) {
                minl = op2;
                op1 = opsA[i1++];
                op2 = opsB[i2++];
            } else {
                minl = op1;
                op2 -= op1;
                op1 = opsA[i1++];
            }
            primeA.push(minl);
            primeB.push(minl);
        } else if (isDelete(op1) && isDelete(op2)) {
            if (-op1 > -op2) {
                op1 -= op2;
                op2 = opsB[i2++];
            } else if (op1 === op2) {
                op1 = opsA[i1++];
                op2 = opsB[i2++];
            } else {
                op2 -= op1;
                op1 = opsA[i1++];
            }
        } else if (isDelete(op1) && isRetain(op2)) {
            if (-op1 > op2) {
                minl = op2;
                op1 += op2;
                op2 = opsB[i2++];
            } else if (-op1 === op2) {
                minl = op2;
                op1 = opsA[i1++];
                op2 = opsB[i2++];
            } else {
                minl = -op1;
                op2 += op1;
                op1 = opsA[i1++];
            }
            primeA.push(-minl);
        } else if (isRetain(op1) && isDelete(op2)) {
            if (op1 > -op2) {
                minl = -op2;
                op1 += op2;
                op2 = opsB[i2++];
            } else if (op1 === -op2) {
                minl = op1;
                op1 = opsA[i1++];
                op2 = opsB[i2++];
            } else {
                minl = op1;
                op2 += op1;
                op1 = opsA[i1++];
            }
            primeB.push(-minl);
        } else {
            throw new Error("The two operations aren't compatible");
        }
    }
    return [primeA, primeB];
}
