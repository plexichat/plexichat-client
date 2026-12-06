/**
 * Formula Parser
 * 
 * Parses tokens into an Abstract Syntax Tree (AST) for evaluation.
 * Handles operator precedence and function calls.
 */

import { tokenize, TokenType, OPERATOR_PRECEDENCE } from './tokenizer.js';

// AST Node types
export const NodeType = {
    NUMBER: 'number',
    STRING: 'string',
    BOOLEAN: 'boolean',
    BLANK: 'blank',
    CELL_REF: 'cell_ref',
    RANGE_REF: 'range_ref',
    BINARY_OP: 'binary_op',
    UNARY_OP: 'unary_op',
    FUNCTION_CALL: 'function_call',
    INVOKE: 'invoke',
    ARRAY: 'array'
};

// AST Node class
export class ASTNode {
    constructor(type, value = null, children = []) {
        this.type = type;
        this.value = value;
        this.children = children;
    }
}

// Parser class
class Parser {
    constructor(tokens) {
        this.tokens = tokens;
        this.pos = 0;
    }
    
    peek() {
        return this.tokens[this.pos];
    }
    
    advance() {
        const token = this.tokens[this.pos];
        if (token.type !== TokenType.EOF) {
            this.pos++;
        }
        return token;
    }
    
    expect(type) {
        const token = this.peek();
        if (token.type !== type) {
            throw new Error(`Expected ${type}, got ${token.type} at position ${token.position}`);
        }
        return this.advance();
    }
    
    parse() {
        const expr = this.parseExpression();
        if (this.peek().type !== TokenType.EOF) {
            throw new Error(`Unexpected token at position ${this.peek().position}`);
        }
        return expr;
    }
    
    parseExpression(minPrecedence = 0) {
        let left = this.parseUnary();
        
        while (true) {
            const token = this.peek();
            
            if (token.type === TokenType.OPERATOR) {
                const precedence = OPERATOR_PRECEDENCE[token.value] || 0;
                if (precedence <= minPrecedence) {
                    break;
                }
                this.advance();
                const right = this.parseExpression(precedence);
                left = new ASTNode(NodeType.BINARY_OP, token.value, [left, right]);
            } else if (token.type === TokenType.COLON) {
                // A colon that the tokenizer did not fold into a single range
                // token is not a range at all: the server engine has no colon
                // operator, so `1:1`, `A:A`, `A1 : B2`, `A1:INDEX(...)` and
                // `OFFSET(...):B2` are all parse errors there. Treating the
                // colon as an operator here turned a non-reference endpoint
                // (`1:1`) into a range defaulted to A1 and let a computed one
                // (`OFFSET(A1,0,0):B2`) collapse to A1:B2. Reject it instead.
                throw new Error('Unexpected range operator');
            } else {
                break;
            }
        }
        
        return left;
    }
    
    parseUnary() {
        const token = this.peek();
        
        // Unary operators. They nest, so ``--1`` is ``-(-1)`` and ``+-1`` is
        // ``+(-1)`` just as in Excel; recursing into parseUnary (rather than
        // parsePostfix) is what allows the repeated signs to chain instead of
        // leaving the second sign to be read as a binary operator with no left
        // operand, which surfaced as ``#VALUE!``.
        if (token.type === TokenType.OPERATOR && (token.value === '-' || token.value === '+')) {
            this.advance();
            const operand = this.parseUnary();
            // A unary plus is the identity, so it is dropped at parse time
            // rather than kept as a node -- the server engine reduces it the
            // same way (``return operand`` for ``+``). Keeping the node changed
            // how a shape-sensitive function read its reference argument:
            // SUMIF(+(A5), 1) saw a computed value and propagated the error
            // cell where the server reads the A5 reference (a non-matching
            // #DIV/0! cell is 0), and OFFSET(+(A1), 0, 0) was rejected as
            // not-a-reference instead of answering A1.
            return token.value === '-'
                ? new ASTNode(NodeType.UNARY_OP, token.value, [operand])
                : operand;
        }
        
        return this.parsePostfix();
    }
    
    parsePostfix() {
        let node = this.parsePrimary();
        
        // Handle percentage operator
        if (this.peek().type === TokenType.OPERATOR && this.peek().value === '%') {
            this.advance();
            node = new ASTNode(NodeType.UNARY_OP, '%', [node]);
        }
        
        // Invocation: LAMBDA(x, x*2)(5) applies the closure returned by the
        // inner call to the argument list. Only valid right after a primary
        // (typically a LAMBDA() call or a parenthesised expression).
        if (this.peek().type === TokenType.LPAREN) {
            this.advance();
            const args = [];
            if (this.peek().type !== TokenType.RPAREN) {
                args.push(this.parseOmittedArgument());
                while (this.peek().type === TokenType.COMMA || this.peek().type === TokenType.SEMICOLON) {
                    this.advance();
                    if (this.peek().type === TokenType.RPAREN) {
                        args.push(new ASTNode(NodeType.BLANK));
                        break;
                    }
                    args.push(this.parseOmittedArgument());
                }
            }
            this.expect(TokenType.RPAREN);
            node = new ASTNode(NodeType.INVOKE, null, [node, ...args]);
        }
        
        return node;
    }
    
    parsePrimary() {
        const token = this.peek();
        
        switch (token.type) {
            case TokenType.NUMBER:
                this.advance();
                return new ASTNode(NodeType.NUMBER, token.value);
                
            case TokenType.STRING:
                this.advance();
                return new ASTNode(NodeType.STRING, token.value);
                
            case TokenType.BOOLEAN:
                this.advance();
                return new ASTNode(NodeType.BOOLEAN, token.value);
                
            case TokenType.CELL_REF:
                this.advance();
                return new ASTNode(NodeType.CELL_REF, token.value);
                
            case TokenType.RANGE_REF:
                this.advance();
                // The tokenizer produces a single RANGE_REF token for "A1:B2";
                // carry the full range text in node.value (the evaluator
                // splits it). Also mirror the bounds as child cell-ref nodes so
                // evaluators that read node.children work identically.
                {
                    const [startText, endText] = String(token.value).split(':');
                    return new ASTNode(NodeType.RANGE_REF, token.value, [
                        new ASTNode(NodeType.CELL_REF, startText),
                        new ASTNode(NodeType.CELL_REF, endText),
                    ]);
                }
                
            case TokenType.LPAREN: {
                this.advance();
                const expr = this.parseExpression();
                this.expect(TokenType.RPAREN);
                return expr;
            }
                
            case TokenType.FUNCTION:
                return this.parseFunctionCall();
                
            default:
                throw new Error(`Unexpected token: ${token.type} at position ${token.position}`);
        }
    }
    
    parseFunctionCall() {
        const nameToken = this.expect(TokenType.FUNCTION);
        this.expect(TokenType.LPAREN);
        
        const args = [];
        
        if (this.peek().type !== TokenType.RPAREN) {
            args.push(this.parseOmittedArgument());
            
            while (this.peek().type === TokenType.COMMA || this.peek().type === TokenType.SEMICOLON) {
                this.advance();
                args.push(this.parseOmittedArgument());
            }
        }
        
        this.expect(TokenType.RPAREN);
        
        return new ASTNode(NodeType.FUNCTION_CALL, nameToken.value, args);
    }
    
    /**
     * Parse one argument, which may be omitted.
     *
     * An empty slot between commas -- ``SUM(1,)``, ``SUM(,1)`` or
     * ``SUM(1,,2)`` -- is Excel's "missing" operand, which behaves exactly like
     * a blank cell. It used to be dropped for a trailing comma and a parse
     * error anywhere else, so the two engines disagreed about ``SUM(1,)`` and
     * only the trailing form was accepted at all.
     */
    parseOmittedArgument() {
        if (this.peek().type === TokenType.COMMA || this.peek().type === TokenType.SEMICOLON ||
            this.peek().type === TokenType.RPAREN) {
            return new ASTNode(NodeType.BLANK);
        }
        return this.parseExpression();
    }
}

// Cell-reference matching sits on the hot evaluation path: parseCellRef() runs
// once per CELL_REF node, twice per range endpoint, and once per ref in the
// persistent-fingerprint walk. A regex literal compiles a fresh RegExp on
// every call, so the flag-less (stateless) pattern is built lazily once and
// shared. Pure constant, keyed on nothing -- no cell/user state is captured.
let _cellRefRegex = null;
export const cellRefRegexStats = { builds: 0 };

export function getCellRefRegex() {
    if (_cellRefRegex === null) {
        _cellRefRegex = /^(?:(?:'([^']*)'|([A-Za-z_][A-Za-z0-9_]*))!)?(\$?[A-Za-z]+)\$?(\d+)$/;
        cellRefRegexStats.builds += 1;
    }
    return _cellRefRegex;
}

/** Diagnostics/maintenance seam: drop the cached regex and reset its counter. */
export function clearCellRefRegex() {
    _cellRefRegex = null;
    cellRefRegexStats.builds = 0;
}

// Cell reference parser
export function parseCellRef(text, namedRanges = null, _seen = null) {
    // Try to parse as cell reference (e.g., A1, Sheet1!A1, 'Sheet 1'!A1).
    // The sheet prefix is optional but MUST be followed by '!'; without the
    // bang, all leading letters belong to the column (so A1 is a plain cell
    // and AA10 is column AA, never sheet A + column A10).
    const cellRefRegex = getCellRefRegex();
    const match = text.match(cellRefRegex);

    if (match) {
        const [, quotedSheet, unquotedSheet, colStr, rowStr] = match;
        const sheet = quotedSheet || unquotedSheet || null;
        const col = columnToIndex(colStr.replace(/\$/g, ''));
        const row = parseInt(rowStr) - 1;
        return { sheet, row, col };
    }

    // Try to parse as named range. Named ranges can alias other named ranges,
    // but a workbook loaded from a file is untrusted input and may contain a
    // cycle (A -> B -> A). Resolving that recursively without a visited set
    // overflows the stack and can take down the whole evaluation, so track the
    // names on the current resolution chain and reject a repeat as an invalid
    // reference. The own-property check also keeps prototype names
    // ("constructor", "__proto__", ...) from being treated as user ranges.
    if (namedRanges) {
        const upperName = String(text).toUpperCase();
        if (Object.prototype.hasOwnProperty.call(namedRanges, upperName)) {
            const rangeRef = namedRanges[upperName];
            if (typeof rangeRef === 'string') {
                const seen = _seen || new Set();
                if (seen.has(upperName)) {
                    throw new Error(`Circular named range reference: ${upperName}`);
                }
                seen.add(upperName);
                try {
                    return parseCellRef(rangeRef, namedRanges, seen);
                } finally {
                    seen.delete(upperName);
                }
            }
            return rangeRef;
        }
    }

    throw new Error(`Invalid cell reference: ${text}`);
}

// Parse a range reference (e.g., A1:B10)
export function parseRangeRef(text, namedRanges = null) {
    if (text.includes(':')) {
        const [start, end] = text.split(':');
        const startRef = parseCellRef(start, namedRanges);
        const endRef = parseCellRef(end, namedRanges);
        return {
            sheet: startRef.sheet || endRef.sheet,
            startRow: startRef.row,
            startCol: startRef.col,
            endRow: endRef.row,
            endCol: endRef.col
        };
    }
    return parseCellRef(text, namedRanges);
}

// Convert column letters to index (A=0, B=1, ..., Z=25, AA=26, etc.)
function columnToIndex(col) {
    let index = 0;
    for (const char of col.toUpperCase()) {
        index = index * 26 + (char.charCodeAt(0) - 64);
    }
    return index - 1;
}

// Convert index to column letters
export function indexToColumn(index) {
    let col = '';
    let n = index + 1;
    while (n > 0) {
        const remainder = (n - 1) % 26;
        col = String.fromCharCode(65 + remainder) + col;
        n = Math.floor((n - 1) / 26);
    }
    return col;
}

// Parse a formula string into AST
export function parseFormula(text, _namedRanges = null) {
    const tokens = tokenize(text);
    const parser = new Parser(tokens);
    return parser.parse();
}
