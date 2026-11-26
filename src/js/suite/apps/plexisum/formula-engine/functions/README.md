# Formula Functions

Twelve category modules extending the formula engine with 100+ built-in spreadsheet functions.

## Overview

Each module implements a specific category of spreadsheet functions and exposes a `register(registrar)` function to integrate with the formula engine. Modules follow a consistent pattern: receive arguments, validate inputs, compute results, return values or throw specific error codes.

## Architecture

```
Formula Engine
     │
     ▼
Function Registrar
     │
     ├── Logical (logical.js) — Boolean logic, IF/AND/OR/NOT
     ├── Lookup (lookup.js) — VLOOKUP, INDEX, MATCH, HLOOKUP
     ├── Aggregate (aggregate.js) — SUM, COUNT, AVERAGE, MIN, MAX
     ├── Text (text.js) — CONCAT, LEFT, RIGHT, LEN, TRIM, FIND
     ├── Date (date.js) — DATE, NOW, TODAY, YEAR, MONTH, DAY
     ├── Math (math.js) — ABS, ROUND, MOD, POWER, SQRT, LOG
     ├── Trigonometric (trig.js) — SIN, COS, TAN, ATAN, PI, RADIANS
     ├── Advanced (advanced.js) — IFERROR, SWITCH, IFS, LET, LAMBDA
     ├── Information (information.js) — ISNUMBER, ISTEXT, ISBLANK, TYPE
     ├── Financial (financial.js) — NPV, IRR, PMT, PV, FV, RATE
     ├── Statistical (statistical/) — Descriptive, distributions, regression
     └── Engineering (engineering.js) — CONVERT, BIN2DEC, COMPLEX
```

## Key Files

| File | Purpose | Key Functions |
|------|---------|---------------|
| `logical.js` | Boolean logic and conditionals | `IF`, `AND`, `OR`, `NOT`, `IFERROR`, `IFNA`, `XOR`, `SWITCH`, `IFS` |
| `lookup.js` | Reference and lookup functions | `VLOOKUP`, `HLOOKUP`, `INDEX`, `MATCH`, `CHOOSE`, `INDIRECT` |
| `aggregate.js` | Aggregate and summary functions | `SUM`, `COUNT`, `COUNTA`, `AVERAGE`, `MIN`, `MAX`, `PRODUCT`, `SUMPRODUCT` |
| `text.js` | String manipulation | `CONCAT`, `LEFT`, `RIGHT`, `LEN`, `TRIM`, `FIND`, `SUBSTITUTE`, `TEXT` |
| `date.js` | Date and time functions | `DATE`, `NOW`, `TODAY`, `YEAR`, `MONTH`, `DAY`, `DATEDIF`, `EDATE` |
| `math.js` | Mathematical operations | `ABS`, `ROUND`, `ROUNDUP`, `ROUNDDOWN`, `MOD`, `POWER`, `SQRT`, `LN`, `LOG` |
| `trig.js` | Trigonometric functions | `SIN`, `COS`, `TAN`, `ASIN`, `ACOS`, `ATAN`, `PI`, `RADIANS`, `DEGREES` |
| `advanced.js` | Advanced logic and functions | `IFERROR`, `SWITCH`, `IFS`, `LET`, `LAMBDA`, `MAKEARRAY`, `REDUCE` |
| `information.js` | Type checking functions | `ISNUMBER`, `ISTEXT`, `ISBLANK`, `ISERROR`, `TYPE`, `N`, `NA` |
| `financial.js` | Financial calculations | `NPV`, `IRR`, `PMT`, `PV`, `FV`, `RATE`, `NPER`, `CUMIPMT` |
| `engineering.js` | Engineering conversions | `CONVERT`, `BIN2DEC`, `DEC2BIN`, `HEX2DEC`, `COMPLEX`, `IMABS` |
| `statistical/` | Statistical analysis (sub-directory) | Descriptive, distributions, regression, combinatorics |

## Usage Examples

```javascript
// Register all function modules with the engine
import { logicalModule } from './logical.js';
import { aggregateModule } from './aggregate.js';
import { textModule } from './text.js';

engine.registerFunctionModule('logical', logicalModule);
engine.registerFunctionModule('aggregate', aggregateModule);
engine.registerFunctionModule('text', textModule);

// Use formulas that leverage registered functions
engine.evaluate('=IF(A1>10, "High", "Low")');
engine.evaluate('=SUM(B1:B100)');
engine.evaluate('=CONCATENATE(C1, " ", D1)');
```

## Module Interface

Each module exports a `register` function that receives a function registrar:

```javascript
// Example from logical.js
export function register(registrar) {
  registrar('IF', evaluateIf);
  registrar('AND', evaluateAnd);
  registrar('OR', evaluateOr);
  // ...
}
```

## Related Code

- **Logical**: `logical.js:1-186` — Boolean logic, IF/AND/OR/NOT, SWITCH/IFS
- **Lookup**: `lookup.js:1-312` — VLOOKUP, INDEX, MATCH, CHOOSE
- **Aggregate**: `aggregate.js:1-224` — SUM, COUNT, AVERAGE, MIN, MAX
- **Text**: `text.js:1-298` — String manipulation functions
- **Date**: `date.js:1-267` — Date/time calculations
- **Math**: `math.js:1-198` — Mathematical operations
- **Trigonometric**: `trig.js:1-176` — Trigonometric functions
- **Advanced**: `advanced.js:1-287` — IFERROR, SWITCH, IFS, LET, LAMBDA
- **Information**: `information.js:1-156` — Type checking functions
- **Financial**: `financial.js:1-312` — Financial calculations (NPV, IRR, PMT)
- **Engineering**: `engineering.js:1-234` — Engineering conversions
- **Statistical**: `statistical/` — Descriptive, distributions, regression, combinatorics
- **Formula Engine**: `../index.js` — Engine entry point that registers all modules