# Formula Engine

A client-side spreadsheet formula processor that parses and evaluates Excel-like formulas with support for 12 function categories, named ranges, and column-major optimization.

## Overview

The formula engine provides a complete pipeline for processing spreadsheet formulas: tokenization → parsing → evaluation. It supports standard spreadsheet operations including cell references, ranges, arithmetic, and 100+ built-in functions.

## Architecture

```
Formula Expression
     │
     ▼
Tokenizer (tokenize.js)
     │ Tokens
     ▼
Parser (parser.js)
     │ AST
     ▼
Evaluator (evaluator.js)
     │ Result
     ▼
Cell Value

Supporting:
- ColumnStore: Column-major cell storage with range optimization
- Functions: 12 category modules (logical, lookup, aggregate, text, date, math, trig, advanced, information, financial, statistical, engineering)
```

## Key Files

| File | Purpose | Key Exports |
|------|---------|-------------|
| `index.js` | Entry point, factory function | `createFormulaEngine()` |
| `tokenizer.js` | Lexical analysis, token generation | `tokenize()`, `TokenTypes`, `OPERATOR_PRECEDENCE` |
| `parser.js` | Recursive descent parser, AST generation | `parseFormula()`, `parseCellRef()`, `AstNodeTypes` |
| `evaluator.js` | AST evaluation with memoization | `FormulaEvaluator`, `ErrorCodes` |
| `column-store.js` | Column-major cell storage | `ColumnStore`, `buildRangeReader()` |

## Usage Examples

```javascript
import { createFormulaEngine } from './index.js';

// Create engine instance
const engine = createFormulaEngine();

// Register cell data
engine.setColumnData('A', [1, 2, 3, 4, 5]);
engine.setColumnData('B', [10, 20, 30, 40, 50]);

// Evaluate formulas
engine.evaluate('=SUM(A1:A5)');           // 15
engine.evaluate('=A1+B1*2');              // 21
engine.evaluate('=IF(A1>0, "positive", "non-positive")');

// Register function modules (auto-registered in createFormulaEngine)
engine.registerFunctionModule('logical', logicalModule);
```

## Features

- **Token Types**: Numbers, strings, cell references, ranges, operators, functions, parentheses
- **Operator Precedence**: Standard mathematical precedence (comparison < addition < multiplication < power)
- **AST Node Types**: Literals, cell references, ranges, binary/unary expressions, function calls
- **Memoization**: Caches evaluated results for performance
- **Cycle Detection**: Prevents infinite recursion in circular references
- **Named Ranges**: Supports named range references
- **Error Handling**: Comprehensive error codes (REF!, VALUE!, NAME!, DIV/0!, etc.)
- **Column Optimization**: `buildRangeReader()` provides 40x faster bulk reads for column-major data

## Related Code

- **Tokenizer**: `tokenizer.js:1-138` — Token types and precedence
- **Parser**: `parser.js:1-346` — AST node types and recursive descent
- **Evaluator**: `evaluator.js:1-892` — FormulaEvaluator class
- **Column Store**: `column-store.js:1-296` — Column-major optimization
- **Functions**: `functions/` — 12 category modules extending engine capabilities
- **Statistical Sub-module**: `functions/statistical/` — Descriptive, distributions, regression, combinatorics