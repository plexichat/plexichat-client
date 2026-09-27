/**
 * Formula Tokenizer
 * 
 * Converts formula text into tokens for parsing.
 * Handles numbers, strings, cell references, operators, and functions.
 */

// Token types
export const TokenType = {
    NUMBER: 'number',
    STRING: 'string',
    BOOLEAN: 'boolean',
    CELL_REF: 'cell_ref',
    RANGE_REF: 'range_ref',
    FUNCTION: 'function',
    OPERATOR: 'operator',
    LPAREN: 'lparen',
    RPAREN: 'rparen',
    COMMA: 'comma',
    SEMICOLON: 'semicolon',
    COLON: 'colon',
    EOF: 'eof'
};

// Operator precedence. Higher binds tighter; this is Excel's order, so ``&``
// sits between arithmetic and the comparison operators: ``1&1+1`` is ``1&(1+1)``
// ("12") and ``1=1&1`` is ``1=(1&1)`` (FALSE). Putting ``&`` below comparison
// made ``1=1&1`` answer the text "TRUE1".
export const OPERATOR_PRECEDENCE = {
    ':': 1,
    ',': 2,
    '=': 3, '<>': 3, '<': 3, '>': 3, '<=': 3, '>=': 3,
    '&': 4,
    '+': 5, '-': 5,
    '*': 6, '/': 6,
    '^': 7,
    '%': 8,
    ' ': 9
};

// Token class
export class Token {
    constructor(type, value, position) {
        this.type = type;
        this.value = value;
        this.position = position;
    }
    
    toString() {
        return `Token(${this.type}, ${JSON.stringify(this.value)})`;
    }
}

// Regex patterns
const PATTERNS = {
    ws: /\s+/,
    number: /(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/,
    string: /"(?:[^"]|"")*"/,
    cellRef: /(?:'(?:[^']*)'|[A-Za-z_][A-Za-z0-9_]*)?!?\$?[A-Za-z]+\$?\d+(?::(?:(?:'[^']*'|[A-Za-z_][A-Za-z0-9_]*)!)?\$?[A-Za-z]+\$?\d+)?/,
    operator: /<>|>=|<=|[<>=+\-*/^%&]/,
    lparen: /\(/,
    rparen: /\)/,
    comma: /,/,
    semicolon: /;/,
    colon: /:/,
    // The '.' is allowed so a dotted function name reaches the registry:
    // ERROR.TYPE is registered, but the lexer used to stop at the dot and
    // throw "Unexpected character", so the function could never be called.
    // Numbers are matched first, so "1.5" is still a single NUMBER token.
    function: /[A-Za-z_][A-Za-z0-9_.]*/
};

// Boolean constants
const BOOLEAN_CONSTANTS = {
    'TRUE': true,
    'FALSE': false
};

/**
 * Tokenize a formula string
 * @param {string} text - The formula text
 * @returns {Token[]} Array of tokens
 */
export function tokenize(text) {
    const tokens = [];
    let pos = 0;
    const len = text.length;
    
    while (pos < len) {
        // Skip whitespace
        const wsMatch = PATTERNS.ws.exec(text.slice(pos));
        if (wsMatch && wsMatch.index === 0) {
            pos += wsMatch[0].length;
            continue;
        }
        
        // Number
        const numMatch = PATTERNS.number.exec(text.slice(pos));
        if (numMatch && numMatch.index === 0) {
            tokens.push(new Token(TokenType.NUMBER, parseFloat(numMatch[0]), pos));
            pos += numMatch[0].length;
            continue;
        }
        
        // String
        const strMatch = PATTERNS.string.exec(text.slice(pos));
        if (strMatch && strMatch.index === 0) {
            const str = strMatch[0].slice(1, -1).replace(/""/g, '"');
            tokens.push(new Token(TokenType.STRING, str, pos));
            pos += strMatch[0].length;
            continue;
        }
        
        // Quoted sheet-qualified references (e.g. 'Sheet 1'!A1) start with a
        // single quote, and an absolute reference (e.g. $A$1, $A1:$B$2) starts
        // with a dollar sign. Neither character begins an identifier, so the
        // identifier branch below never reaches for the cellRef pattern on
        // them; try it here so the whole reference stays one token instead of
        // failing on the leading character.
        if (text[pos] === "'" || text[pos] === '$') {
            const rawRef = PATTERNS.cellRef.exec(text.slice(pos));
            if (rawRef && rawRef.index === 0) {
                const ref = rawRef[0];
                tokens.push(new Token(ref.includes(':') ? TokenType.RANGE_REF : TokenType.CELL_REF, ref, pos));
                pos += ref.length;
                continue;
            }
        }

        // Identifier: function name, cell/range reference, boolean constant,
        // or named range. Checked before the raw cellRef pattern so that
        // function names containing digits (BIN2DEC, HEX2BIN, SUMX2MY2) are
        // tokenized as a single function token instead of being split into
        // a cell ref + identifier.
        const funcMatch = PATTERNS.function.exec(text.slice(pos));
        if (funcMatch && funcMatch.index === 0) {
            const name = funcMatch[0].toUpperCase();
            const nextPos = pos + name.length;
            const nextChar = text[nextPos];

            // Boolean constants
            if (name in BOOLEAN_CONSTANTS && nextChar !== '(') {
                tokens.push(new Token(TokenType.BOOLEAN, BOOLEAN_CONSTANTS[name], pos));
                pos += name.length;
                continue;
            }

            // A function call: identifier immediately followed by '('.
            if (nextChar === '(') {
                tokens.push(new Token(TokenType.FUNCTION, name, pos));
                pos += name.length;
                continue;
            }

            // Not a function call: it may still be a cell/range reference
            // (e.g. A1, Sheet1!A1, A1:B10). Try the full cell-ref pattern at
            // this position first so ranges and sheet-qualified refs are kept
            // as single tokens.
            const refMatch = PATTERNS.cellRef.exec(text.slice(pos));
            if (refMatch && refMatch.index === 0) {
                const ref = refMatch[0];
                if (ref.includes(':')) {
                    tokens.push(new Token(TokenType.RANGE_REF, ref, pos));
                } else {
                    tokens.push(new Token(TokenType.CELL_REF, ref, pos));
                }
                pos += ref.length;
                continue;
            }

            // Bare identifier: named range or error name
            tokens.push(new Token(TokenType.CELL_REF, name, pos));
            pos += name.length;
            continue;
        }
        
        // Operator
        const opMatch = PATTERNS.operator.exec(text.slice(pos));
        if (opMatch && opMatch.index === 0) {
            tokens.push(new Token(TokenType.OPERATOR, opMatch[0], pos));
            pos += opMatch[0].length;
            continue;
        }
        
        // Parentheses
        if (text[pos] === '(') {
            tokens.push(new Token(TokenType.LPAREN, '(', pos));
            pos++;
            continue;
        }
        if (text[pos] === ')') {
            tokens.push(new Token(TokenType.RPAREN, ')', pos));
            pos++;
            continue;
        }
        
        // Comma
        if (text[pos] === ',') {
            tokens.push(new Token(TokenType.COMMA, ',', pos));
            pos++;
            continue;
        }
        
        // Semicolon
        if (text[pos] === ';') {
            tokens.push(new Token(TokenType.SEMICOLON, ';', pos));
            pos++;
            continue;
        }
        
        // Colon (for ranges)
        if (text[pos] === ':') {
            tokens.push(new Token(TokenType.COLON, ':', pos));
            pos++;
            continue;
        }
        
        throw new Error(`Unexpected character at position ${pos}: '${text[pos]}'`);
    }
    
    tokens.push(new Token(TokenType.EOF, null, pos));
    return tokens;
}
