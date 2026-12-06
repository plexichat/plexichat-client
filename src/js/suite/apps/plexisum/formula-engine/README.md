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
- **Operator Precedence**: Excel's order, low to high: comparison (`=`, `<>`, `<`, `>`, `<=`, `>=`), concatenation (`&`), addition/subtraction, multiplication/division, power (`^`), `%`
- **AST Node Types**: Literals, cell references, ranges, binary/unary expressions, function calls
- **Memoization**: Caches evaluated results for performance
- **Cycle Detection**: Prevents infinite recursion in circular references
- **Named Ranges**: Supports named range references
- **Error Handling**: Comprehensive error codes (REF!, VALUE!, NAME!, DIV/0!, etc.)
- **Column Optimization**: `buildRangeReader()` provides 40x faster bulk reads for column-major data

## Formula semantics

This engine and the PlexiSum server engine (`plexichat`, see its
`core/suite/sum/README.md`) implement the same formula language and are held to
the same answers. `tests/unit/data/formula-parity-cases.json` is the
machine-checked statement of that: every case is evaluated against both engines
from the identical file, so a semantic change in one engine and not the other
fails a test instead of drifting silently until someone notices a different
answer on screen. The server repository carries a byte-identical copy of the
same file — keep the two in step.

`tests/unit/formula-cross-engine.test.mjs` adds the live half: a seeded stream
of random formulas -- the operators and the text, math, date, engineering and
complex families over the ends of the double range -- is evaluated here and in
the server engine (under python, see `cross_engine_probe.py`), and a
disagreement fails the test. It skips unless python and the server checkout are
present.

Two rules explain most of the behaviour:

**An error operand propagates.** Pass an error into a function and it comes
back out, whether it was raised while evaluating the argument (`SUM(1, 1/0)`,
`ABS(1/0)`) or arrived as the value of a referenced cell (`ABS(A1)` when A1
holds `#DIV/0!`). The functions that classify an error instead, because they
answer a question *about* the value rather than computing with it, are
registered as lazy:

- `COUNT` counts numbers only, so an error is simply not counted;
- `COUNTA` counts anything non-empty, and an error is data;
- `COUNTBLANK` counts an error *cell* as non-blank, while an error written
  into the formula still propagates -- `COUNTBLANK(A5)` is 0 and
  `COUNTBLANK(1/0)` is `#DIV/0!`;
- the `IS*` family reports `FALSE`, `TYPE` reports `16` and `ERROR.TYPE` reports
the error's code.

`AND` and `OR` evaluate every argument — Excel does not short-circuit them —
so `AND(FALSE, 1/0)` is `#DIV/0!` rather than `FALSE`, and the first error in
argument order wins (`AND(NA(), 1/0)` is `#N/A`). Stopping at the deciding
argument used to answer `FALSE` here while the server engine propagated the
error.

**A text argument is coerced, a referenced value is not.** Excel translates a
text argument into a number (`SUM("2")` is 2) but never a value read from a
cell or range (`SUM(A1)` is 0 when A1 holds the text `"2"`), which is why a
text-formatted number column does not silently add up. `AVERAGE`, `MIN`, `MAX`,
`PRODUCT` and `COUNT` follow the same rule, and the whole argument has to read
as a number rather than a prefix of one (`SUM("2abc")` is 0). The range walkers
report the distinction to their callback as its second argument. The arithmetic
operators and the numeric functions apply the same whole-string rule, so
`"2abc"+1` is `#VALUE!` while `"2"+1` is 3, and a decimal that overflows a
double (`"1e999"+1`) is `#NUM!` rather than infinity.

**A scalar or a criteria argument is read through its reference.** The range
functions take their arguments apart — a rank, a quartile, a percent, a
criteria — and read each one as a single value, so a reference in one of those
slots is read out of the cell it names: `LARGE(A1:A3, A1)` is 3 and
`COUNTIF(A1:A3, A1)` is 1. The unevaluated argument node used to reach the
coercion helper, which answered `#VALUE!` for the first and matched nothing for
the second, and an error in the cell was not propagated. The rule above — a
referenced value is not coerced — is about the *range* slots; these are single
values and read like a literal argument.

**A fixed-arity call rejects a stray argument before it evaluates anything.**
The scalar functions read exactly their declared operands, so `ABS(1, 2)`,
`SIN(1, 2)` and `LEN("a", "b")` are `#VALUE!` rather than quietly reading the
first one; only `PI()` ignores its arguments on both engines. `NETWORKDAYS`,
`WORKDAY` and `COUNTIF` bound their optional slots the same way, so a fourth
argument (`NETWORKDAYS(1, 2, 3, 4)`) or a third to a two-argument form
(`COUNTIF(1, 1, 1)`) is `#VALUE!`, while `SUMIF`/`AVERAGEIF` still take their
optional sum range. `arity.js` holds every fixed-arity bounds and the check
runs *before* the arguments are evaluated, so a wrong count beats an error
operand: `NOT(1/0, 1/0)` is `#VALUE!`, not `#DIV/0!`, matching the server
engine's pre-check. An error operand otherwise propagates out of every value
function (`PMT(1/0, 1/0, 1/0)` and `GCD(1/0)` are `#DIV/0!`); `toNumber` reads
a scalar slot through the pooled `scalarize` rule, so an error is propagated
rather than coerced into `#VALUE!`.

**The time of day truncates through whole milliseconds, after Excel's 15-digit
rounding.** Excel keeps only 15 significant decimal digits, so the serial is
rounded there before the time is read: a serial naming 41.8 seconds is the
41st second -- `SECOND(0.04701185841617224)` is 41, not the 42 a round to the
nearest second would give -- a value a hair below a boundary rounds *to* it
(`HOUR(0.9999999999999999)` is 0), and one carrying more than 15 digits rounds
at that digit (`MINUTE(28/3)` is 59, because `28/3` is stored as
`9.33333333333333`, i.e. 07:59:59). The time is then read from the whole
milliseconds the serial carries; building a `Date` on the Excel epoch instead
let its ~2e12 ms width round the leftover fraction up, so a serial a hair
below a second answered the next second. The readers also
name a time *on a date*, so a serial whose date part is outside the covered
span is `#NUM!` like every other date reader, rather than an Invalid `Date`
leaking a `NaN` into the cell. The range is checked on the serial's date part
(its integer part, truncated toward zero), so `2958465.5` -- which still names
9999-12-31 -- is valid.

**The same 15-digit rounding decides a date part.** Excel stores the serial
before any reader sees it, so the rule is not the time readers' alone: a serial
a hair below a day boundary is stored as the boundary, and `YEAR`, `MONTH`,
`DAY` and `WEEKDAY` answer the boundary's date. `YEAR(45291.99999999999)` is
2024 (the serial stores as 45292, i.e. 2024-01-01), and the rule is symmetric
about zero (`DAY(-0.9999999999999999)` is 29, because the serial stores as -1).
`DAYS`, `EDATE`, `EOMONTH`, `WORKDAY` and `NETWORKDAYS` read a serial the same
way, so each stays on the day the stored value names. The covered range is
checked on the rounded part, so a serial that rounds *into* the span is valid
even when its raw fraction lies just outside. A holiday names the day its
rounded serial's integer part (truncated toward zero, like the server's
`int()`), so `NETWORKDAYS(45292, 45292, 45291.99999999999)` counts the holiday
and answers 0, and `NETWORKDAYS(-2, -2, -2.5)` counts -2 rather than flooring
to -3. A reversed span counts negative, as Excel does: the same workdays are
counted forward, then negated, so `NETWORKDAYS(DATE(2024,1,10),DATE(2024,1,1))`
is -8 and a holiday counts either way.

**`GCD` and `LCM` read their arguments one at a time.** Each argument is
coerced and checked as it is reached, so an earlier argument's `#NUM!` is
answered before a later argument is even read: `GCD(-1, "x")` is `#NUM!`, not
the `#VALUE!` the text alone would earn. Coercing every argument up front (the
old `map`) let a later `#VALUE!` pre-empt the earlier `#NUM!`. An error cell
anywhere in the arguments still propagates first, as `GCD(A1:A5)` does.

**Places is coerced before a conversion's input is validated.** The base
conversions read their `places` argument first, so a bad number *and* bad
places report the places error: `BIN2OCT(18, "abc")` is `#VALUE!` (bad
places), not the `#NUM!` a bad input earns when places is valid.

**Criteria rank types.** `SUMIF`, `COUNTIF`, `AVERAGEIF` and their
multi-criteria forms compare each cell against the criteria through Excel's
sort order — number, then text, then `FALSE`, then `TRUE` — with text compared
case-insensitively, and the operators `<`, `<=`, `>`, `>=`, `<>` and `=` all
work on text as well as numbers. So `COUNTIF(range, "<>2")` counts the text
cells and `COUNTIF(range, ">2")` ignores them. A single cell is a 1×1 range to
these functions (`COUNTIF(A1, ">=1")`). A row that matches the criteria but
holds no number in the summed range contributes 0 to `SUMIF`/`SUMIFS`, while
`AVERAGEIF`/`AVERAGEIFS` skip it entirely — Excel ignores text and blanks in an
average range, so a match with no number at all is `#DIV/0!`.

**An error in a criteria range is not an error cell.** An error *written
into* the formula in a criteria or sum range propagates -- `COUNTIF(1/0, 1)`
and `SUMIF(1, 1, 1/0)` are `#DIV/0!` -- while an error held in a *cell* of the
range only fails to match, so `COUNTIF(A5, 1)` is 0 when A5 holds `1/0`. The
two arrive as the same string, so the unevaluated argument node tells them
apart: a plain reference holds cells, anything computed is a value.

**Criteria support wildcards.** `SUMIF`, `COUNTIF`, `AVERAGEIF` and their
multi-criteria forms pattern-match text cells with Excel's wildcards — `*`
(any run), `?` (one character), `~` to escape either — case-insensitively, in
a bare pattern (`COUNTIF(range, "tw*")`) and in the `=`/`<>` forms. A tilde
that escapes a wildcard makes the text a pattern too, so `COUNTIF(range,
"tw~*")` counts the cells holding the literal text `tw*`. Only text cells can
match a pattern; the relational operators compare literally.

**A reference is exactly the tokenized form.** An absolute marker is accepted at
either end of a cell — `$A1`, `A$1`, `$A$1`, `$A$1:$B$2` — and `$` is ignored,
as Excel ignores it. The tokenizer used to reach for the reference pattern only
after an identifier matched, so a *leading* `$` fell through to "Unexpected
character": `$A1` and `$A$1` were `#VALUE!` while `A$1` worked.

A colon is part of a reference only when both endpoints are literal cells
(`A1:B2`), the same shape the server engine folds into one token. Any other
colon is not a range and answers `#VALUE!`: `1:1` (a whole-row reference),
`A:A`, `A1 : B2`, `(A1):(B2)`, `A1:INDEX(...)` and `OFFSET(A1,0,0):B2`. The
parser used to build a range from *any* colon and default a non-reference
endpoint to A1, so `1:1` read as A1:A1 and a computed endpoint silently
collapsed (`OFFSET(A1,0,0):B2` became A1:B2).

**A lookup key compares the way `=` does.** `VLOOKUP`, `HLOOKUP` and `MATCH`
match the text `"1"` against the number 1, as Excel's `=` does, and an
approximate match whose lookup value does not read as a number is a miss
(`#N/A`) rather than an error; a `row_index_num` past the bottom of the table
is `#REF!`. The lookup value is one slot, scalarized before the comparison, so
its error cell propagates (`MATCH(A1:A5, A1:A5, 0)` is `#DIV/0!`), a multi-cell
value is `#VALUE!` even against a boolean key (`MATCH(A1:A3, FALSE, 0)`), and
the value is read before the index is checked (`VLOOKUP(A1:A5, A1:A5, 2)`
propagates the key's `#DIV/0!` rather than the index's `#REF!`). The column/row
index and `MATCH`'s `match_type` truncate toward zero, as the server engine's
`int(...)` does, so `MATCH(1, 1, 0.5)` is the exact match 1, `VLOOKUP(1, A1:B2,
1.9)` reads column 1, and a `col_index_num` past the table's width is `#REF!`
checked *before* the search (`VLOOKUP(-1, 0.5, 2)` is `#REF!`, not `#N/A`).

**`OFFSET` truncates its offsets and keeps a reference.** The `rows` and `cols`
offsets truncate toward zero, as Excel (and the server engine) read them, so
`OFFSET(A2, 0.5, 0)` is A2 and `OFFSET(A2, 0.5, A1)` is B2; a raw fractional
offset used to index a coordinate no cell sat at and answered blank.

**A lookup reads its range cell by cell.** `INDEX`, `MATCH`, `OFFSET`,
`INDIRECT`, `LOOKUP` and `XLOOKUP` walk the cells they need rather than
expanding the whole range first, so an error cell the lookup never touches is
not its answer: `INDEX(A1:A5, 2)` is 2 even when A5 holds `1/0`. A computed
error still propagates -- `INDEX(A1:A3, 1/0)` and `MATCH(1/0, A1:A3, 0)` are
`#DIV/0!`.

**Text compares case-insensitively.** Excel's `=` ignores case — `"a" = "A"` is
`TRUE`, and `EXACT` is the case-sensitive test — so the `=`/`<>` operators, the
lookup keys (`MATCH("TWO", …)` finds the text `two`) and `SWITCH`'s cases all
match without regard to case. The criteria comparisons already did. The fold is
one character at a time, not full case folding, so `"straße" = "STRASSE"` is
`FALSE` — `ß` is one letter and `SS` is two — the way the server engine's
lower-casing reads it.

**An exact lookup takes wildcards.** An exact match — `MATCH`'s `match_type`
0, `VLOOKUP`/`HLOOKUP`'s `FALSE` and `XLOOKUP`'s `match_mode` 2 — reads a
*text* lookup value as an Excel pattern, so `*`, `?` and `~` mean what they
already mean to the criteria comparisons: `MATCH("ap*", D1:D3, 0)` is 1,
`VLOOKUP("T*", B1:C3, 2, FALSE)` is 20, and `MATCH("tw~*", L1, 0)` finds the
literal `tw*`. A pattern matches text cells only (`MATCH("*", A1:A3, 0)`
is `#N/A` over a column of numbers), and the approximate forms carry no
patterns at all, so `VLOOKUP("a*", D1:D3, 1, TRUE)` is `#N/A`.

**A logical is not its number.** Excel ranks types before comparing, so a
logical and a number are never equal (`TRUE = 1` is `FALSE`) and a lookup key
follows: `MATCH(1, {TRUE}, 0)` is `#N/A`.

**A switch propagates an error operand.** `SWITCH` evaluates only the cases it
reaches, and an error among them is the answer: `SWITCH("B", 1/0, 1, "b", 2,
3)` is `#DIV/0!` rather than 2, while `SWITCH("a", "a", 1, 1/0, 2)` is 1. The
expression is the same — an error there is reported rather than compared
unequal to every case, so `SWITCH(1/0, 1, "a", "other")` is `#DIV/0!` and not
`"other"` — and `CHOOSE` reports an error in its index the same way rather
than selecting nothing.

**An omitted argument is a blank.** An empty slot between commas — `SUM(1,)`,
`SUM(,1)` or `SUM(1,,2)` — is Excel's "missing" operand, and both engines read
it as a blank value: skipped by the aggregates, 0 as a number and `""` as text.
So `SUM(,)` is 0, `IF(FALSE,1,)` is blank and `LEFT("abc",)` takes 0 characters
rather than the parameter's default of 1. Only a trailing comma used to be
tolerated — and it was silently dropped — while a leading or middle empty slot
was a parse error, so the two engines disagreed about `SUM(1,)`.

**`^` groups to the left.** `2^3^2` is `(2^3)^2`, i.e. 64, matching Excel (and
the server engine, which used to be right-associative here).

**Unary signs nest, and only unary minus coerces.** Repeated signs are nested
unary operators, so `--1` is `-(-1)` and `+-1` is `-1`, making `=--1` the
number 1; they used to be read as a binary operator with no left operand and
answer `#VALUE!` here. Unary minus converts its operand to a number (`-"2"`
is -2, `-TRUE` is -1), while unary plus is the identity, as in Excel: `+"2"`
is the text `"2"` and `+TRUE` is `TRUE`. A coercion failure is an error
*value*: `-"abc"` is `#VALUE!`, and `IFERROR(-"abc", 9)` is 9 because the
failure is the value the operand produced, not an exception that unwinds past
the catcher. A unary plus is dropped at parse time — the server engine reduces
`+` to its operand — so a shape-sensitive function still reads the reference it
wraps: `SUMIF(+(A5), 1)` is 0 (the error cell simply does not match) and
`OFFSET(+(A1), 0, 0)` is A1, where a kept `+` node made both a computed value.

**`&` binds between arithmetic and comparison.** `1&1+1` is `1&(1+1)` (the
text "12") and `1=1&1` is `1=(1&1)` (FALSE). Concatenation used to sit below
the comparison operators, so `1=1&1` answered the text "TRUE1".

**A result off the real line is `#NUM!`.** The financial, distribution and
combinatorics functions report `#NUM!` where double precision overflows or
leaves the reals — a factorial past 170, a rate below -1 under a fractional
period, a binomial with more successes than trials, a distribution parameter
outside its domain — rather than leaking an `Infinity` or a `NaN` into the
cell. `BESSELJ`/`BESSELY` follow the same rule past the range their 40-term
series can hold; at a huge order with a small `x`, `BESSELJ` underflows to
`0` while the `BESSELY` recurrence leaves the doubles (`#NUM!`). `NPV` reads a range argument as the cash-flow series (its
numbers only, the way Excel ignores text and logicals inside a reference).

**A squared term is bounded by the doubles.** The spread and cross-product
aggregates -- `AVEDEV`, `DEVSQ`, `STDEV`, `STDEVP`, `VAR`, `VARP`, `SUMSQ`,
`SUMX2MY2`, `SUMX2PY2`, `SUMXY` -- sum terms that overflow long before their
inputs do: the square of `1e300` is not a double. Excel answers `#NUM!` there,
and so does this engine, rather than letting an `Infinity` or the `NaN` of an
`inf - inf` onto the sheet. The server engine's `** 2` used to raise an
`OverflowError` out of the evaluator where the multiplication here answered
`Infinity`, so `STDEV(1e300, -1)` crashed there and leaked a non-number here;
both now answer `#NUM!`. `AVEDEV` is included because its absolute deviations
can overflow the sum the same way. The sum itself is compensated, as the
server engine's Python `sum()` is: a plain left-to-right loop landed a unit in
the last place away, which only showed once the value was spelled as text --
`VAR(1e3, 12, 1, 2, 3) & ""` printed `198223.30000000002` here against
`198223.3` on the server.

**A per-unit loop is bounded.** `DB` walks one period at a time, and
`BINOMDIST`/`POISSON` sum one term per success or event. Those arguments are
unrestricted doubles, so without a bound a single formula could drive the loop
for hours; past `MAX_LOOP_ITERATIONS` steps the answer is `#NUM!` rather than a
hang, shared with the server engine. The depreciation loop also stops as soon
as its step underflows to zero past the asset's life, because the book can no
longer move and the remaining periods cannot change the answer. The cumulative
sums walk their own term product rather than rebuilding it, so each step is
O(1) and the bound is the iteration count alone. The same rule covers the
inverse distributions: `GAMMAINV`/`BETAINV` answer `#NUM!` where a factor
leaves the doubles mid-solve, the server engine answering the same #NUM!.

**A wrap count below one is `#NUM!`.** `WRAPROWS`/`WRAPCOLS` use their
`wrap_count` as the loop step, and the raw argument was that step: a count of
zero or a negative spun the step loop forever, so a single formula could hang
the engine. Excel rejects a count below 1 with `#NUM!` and truncates a
fractional count toward zero, so `WRAPROWS(A1:A4, 0)` and
`WRAPROWS(A1:A4, -1)` are now `#NUM!` rather than a hang, and
`WRAPROWS(A1:A4, 2.9)` wraps by 2 instead of leaving a two-and-a-bit-cell row.

**A zero discount factor is `#DIV/0!`.** `NPV` and `XNPV` divide by
`(1 + rate)` raised to the period, so a rate of -1 makes the denominator zero.
Excel treats that as the division by zero it is, so the answer is `#DIV/0!`
and not the `#NUM!` the result check above would give an `Infinity`; `MIRR`'s
discounting follows the same rule.

**`MIRR` needs a sign change.** Excel has no rate to solve for unless the cash
flows hold at least one negative value (something to discount back) and at
least one positive one (something to compound forward), so a series that is all
one sign — a single value included — is `#DIV/0!` rather than the -1 a bare
0/0 produces.

**`DATEVALUE` reads date text.** The argument goes through one shared list of
unambiguous shapes — ISO first, then the common US and day-month-name
spellings — the same list the server engine uses, and a value that names no
date is `#VALUE!`. A bare number is not date text: `DATEVALUE(1)` is `#VALUE!`
rather than the serial JS's own date parsing invents for the text `"1"`
(`new Date('2')` is February 2001), and a day the month does not have
(`DATEVALUE("2023-02-29")`) is rejected rather than rolled forward into March.
`XNPV` reads its dates through the same list.

**`PERCENTRANK`'s `significance`.** Excel rejects a significance below 1 with
`#NUM!`, and the rank is rounded to that many digits. A double carries about
15 significant digits, so a larger significance cannot round anything and the
value comes back unrounded — `PERCENTRANK(A1:A3, 1, 999)` is the same as with
308. The rounding factor used to overflow here, and dividing the infinity it
turned into by itself answered a blank.

**Text counts UTF-16 code units.** Strings here are UTF-16 by definition, which
is also how Excel measures text: an astral character (an emoji) is two units,
so `LEN("😀")` is 2, `FIND("😃", "😀😃😄")` is 3, and a position can land
inside a surrogate pair and keep the surviving half (`LEFT("😀😃😄", 1)` is the
lone high surrogate, `MID("😀😃😄", 2, 1)` the lone low one). `CODE` reports
the first unit, so `CODE("😀")` is 55357, and a `FIND`/`SEARCH` start past the
end of the text is `#VALUE!` even for an empty search string — `indexOf`
clamps an out-of-range start, which used to answer length + 1 here. The server
engine counts the same units through its UTF-16 helpers rather than slicing
code points directly, which used to answer 1 for `LEN("😀")`.

**A number renders the way JavaScript prints it.** Converting a number to text
-- the `&` operator, `TEXT`'s fallback, `VALUE`, a criteria comparison -- goes
through the ECMAScript `Number::toString` rule, i.e. `String(value)`: the
shortest round-tripping decimal, written plainly from `1e-6` up to (but not
including) `1e21` and in scientific notation otherwise, with no zero padding on
the exponent. So `1e-5` is `0.00001`, `1e-6` is `0.000001`, `1e-7` is `1e-7`,
`1e21` is `1e+21` and `1e300` is `1e+300`. The server engine renders numbers
through the same rule instead of Python's `str`, which disagreed at both ends
(`1e-05`, `1e-07`, and the full 22- and 301-digit expansions).

**`REPT` is bounded.** Both engines refuse to build past 32,767 UTF-16 code
units — the same units `LEN` counts — so `REPT("x", 32768)` and
`REPT("😀", 16384)` are `#VALUE!` on either side and a single formula cannot
materialise a multi-gigabyte string on a read path. The cap used to exist only
on the server, so a huge repeat answered `#VALUE!` there and a giant string
here.

**A materialised array is bounded.** A row/column count or a block span is an
unrestricted double, so the dynamic-array functions bound what they build at
`MAX_BLOCK_CELLS` cells and answer `#NUM!` past it, the same rule `REPT`
follows for a string. `SEQUENCE(1e9)`, `RANDARRAY(1e9)`,
`EXPAND(x, 1e9, 1e9)` and `OFFSET(A1, 0, 0, 1e9, 1e9)` used to allocate until
the process died; the 100k-cell benchmarks sit well under the cap, so a real
sheet is unaffected. `RANDARRAY` also requires its minimum to be strictly
below its maximum, as Excel does, where the generator used to invert the range
(min 5, max 1 returned values between 1 and 5).

**A negative `TAKE`/`DROP` count reads from the end.** Excel's negative
`rows`/`columns` take (or drop) from the end of the array, and a fractional
count truncates toward zero. The raw slice treated every count as a
from-the-start offset, so `TAKE(A1:A5, -2)` returned the first three rows
instead of the last two and `DROP(A1:A5, -2)` dropped the first two rows.

### Known divergences from Excel

Deliberate, and shared with the server engine unless noted:

| Case | Excel | Here |
|---|---|---|
| `"a" < "b"` | `TRUE` | `#VALUE!` — comparisons coerce to a number |
| `SUM(TRUE, 1)` | `2` | `1` — logical *arguments* are not coerced |
| `COUNTA("")` | `1` | `0` — an empty-text argument counts as empty |
| `IF("x", 1, 2)` | `#VALUE!` | `1` — non-boolean text is truthy |
| `"" + 1` | `1` | `#VALUE!` — empty text does not coerce to 0 |
| `DATE`/`YEAR`/`MONTH`/`DAY` before 1900-03-01 | Excel's serials | one day lower; modern serials match |
| `DATEVALUE` of a text date before 1900-01-01 | `#VALUE!` | read as a serial, so `DATEVALUE("0001-01-01")` is `-693593` |
| single-argument `ROUND`/`ROUNDUP`/`ROUNDDOWN` | a formula error | `#VALUE!` — `num_digits` is required |
| `SINH`/`COSH` of an argument past ~710, and any complex result whose coefficient a double cannot hold | `#NUM!` | `#NUM!` — an overflowing double is not a cell value |
| multi-cell `OFFSET`, and `INDEX`'s whole-column/whole-row forms | one reference | a row-major matrix (the server engine uses a flat list) |
| the dynamic-array family (`SORT`, `FILTER`, `HSTACK`, `TAKE`, `WRAPROWS`, …), the `LINEST`/`LOGEST`/`TREND`/`GROWTH` regression machinery, the volatile `RAND`/`RANDBETWEEN`/`RANDARRAY` trio, the introspective forms (`ISREF`, `ISFORMULA`, `SHEET`/`SHEETS`, `INFO`, `ISOMITTED`, `LAMBDA`/`LET`) and the array-plumbing wrappers (`ARRAYFORMULA`, `ANDARRAY`, `ORARRAY`) | implemented | `#NAME?` in the server engine, implemented here |

An explicitly empty argument is read as a blank value rather than as the
parameter's default — `LEFT("abc",)` is `""`, not `"a"`. Whether Excel applies
the default for an empty argument rather than coercing it is not pinned down
here, so both engines simply agree with each other.

### Engine-to-engine differences

**Per argument, none.** A range used where a single value is expected follows the
pooled-argument rule — a one-cell range is that cell, an error cell propagates
and more than one cell is `#VALUE!` — so `LEN(A1:A3)` is `#VALUE!` and
`LEN(A1:A5)` is `#DIV/0!` here and on the server, and the shared case table
holds both sides to it. Every scalar slot follows it — the value and text
families, the lookup and criteria slots, the `LARGE`/`RANK`/`PERCENTRANK`
parameter slots, the financial arguments, and the whole branching family
(`IF`, `IFERROR`, `IFNA`, `IFS`, `SWITCH`, `CHOOSE`: conditions, branch values,
search keys, results and the fallback). The IS*/TYPE inspectors are the one
refinement: they answer a question *about* a single value and treat an error as
input, so a one-cell range is inspected (`ISBLANK(A5)` is FALSE) while a
multi-cell range is `#VALUE!` rather than propagating the error cell.
`tests/unit/formula-sweep.test.mjs` is the exhaustive counterpart: it calls
every registered function at arities zero through four over numbers, text, an
error, a blank, a logical, a cell, a multi-cell range and the error cell,
compares each answer with the server engine live, and fails on any
disagreement — there is no open class left *in that per-arity shape*. It
repeats one operand at every slot, though, so it never compares two different
operands in one call. The arity-first rule and the
propagation of an error operand are pinned by the shared case table. (The
client-only functions — the introspective forms and the regression machinery —
are excluded: the server answers `#NAME?` for them, as the table above
records.)

Closing the last gaps needed both engines. The probes compared a **matrix
result** such as `FREQUENCY` by identity, so two matching matrices never read
as equal; they now compare a matrix element by element, which exposed — and
let the shared table pin — a real disagreement the permissive comparison had
hidden: the branching functions returned a raw matrix for a range in a value
slot where the server answers the pooled error (or propagates the error cell),
and `FREQUENCY` propagated a computed error operand the server had been
dropping. Both are fixed, and `FREQUENCY`'s matrix answer is now held to the
same standard as any other.

**Mixed operands, no open class.** A second, mixed-operand sweep now calls
each covered function with two different operands (and a rotating triple),
which the per-arity sweep never does. Every covered function agrees, so the
allowance is gone: `OPEN_MIXED` is empty and a divergence in any covered
function fails the run.

It closed once this engine's argument model was matched on the server: each
argument is read as a *slot* (`scalarize`/`toNumber`) -- a one-cell block is
that value, an error in a slot propagates when the body reads it, and a
multi-cell range where one value belongs is `#VALUE!` -- so an earlier slot's
coercion (an index, a match type, a leading number) beats an error cell in a
later range, while a flat reader such as `RANK` still evaluates its scalar
arguments eagerly. A lookup value that is a multi-cell range stays a matrix
that compares equal to nothing, and `SUMPRODUCT` reports a shape mismatch
before an error cell. The shared case table pins each corner.

**Nested calls and three operands.** Two shapes the sweeps above never build
were added: every covered function called with *three* distinct operands (all
7^3 orderings, not the rotating triple) and with a nested call in a slot
(`COUNT(ABS("x"))`). The nested shape found a real defect in this engine's
lifetime state:

- **the dependency budget is now per formula.** `used` -- the counter the
  runaway-cycle guard compares with `maxDependencies` -- was never reset
  between top-level evaluations, so one engine (a workbook is served by one)
  accumulated it across every formula it ever evaluated and, once the cap was
  reached, answered `#NUM!` for *everything*, `SUM(1)` included. It resets on a
  fresh top-level call, and `INDIRECT`/`OFFSET` nested reads now share the
  caller's `seen`/`depth` so a self-referential one is caught by the cycle
  guard instead of overflowing the stack.

The server-side counterpart -- a nested call that fails now yields its error
*value* rather than raising past the enclosing function -- is recorded in the
server README. Its classified answers (`COUNT`, the `IS*` family, `TYPE`,
`PI`, `IFERROR`) are pinned by the shared table.

The **three-operand shape** is now closed as well: the mixed-operand sweep's
rotating triple never compares three *different* operands, and calling every
function with all 7^3 orderings found 89 disagreements -- all of them on the
server, in a per-family slot-coercion order its pooled reader got wrong. The
server now reads those slots the way this engine does, and the shared table
pins a representative case from every family (`MID`/`DATE`/`TIME`, `OFFSET`,
`VLOOKUP`/`HLOOKUP`, `XLOOKUP` and the criteria pair). No divergence remains.

Closing the last two cases needed a change here: `COUNTBLANK` counted an error
a nested call *returned* (`COUNTBLANK(SUM(A5))` was 0) but propagated one its
own evaluator raised (`COUNTBLANK(1/0)` was `#DIV/0!`). It now propagates
either -- `COUNTBLANK(SUM(A5))` is `#DIV/0!`, matching the server -- while a
referenced error cell still reads as a value (`COUNTBLANK(A5)` is 0) because
`COUNTBLANK` defers references.

**Deeper shapes.** Four more shapes the sweeps above never build were checked
against the server and agree: a function called with *four* distinct operands
(and all four the same), a call nested *two* deep, a *reference-producing*
nested call (`OFFSET`/`INDEX`/`INDIRECT`) in a slot, and the empty-argument
forms (`LEFT("abc",)`, `SUM(1,)`). They exposed one last defect here: `XLOOKUP`
did not propagate a *computed* scalar error in its lookup or return array --
`XLOOKUP(1, SUM(A1:A5), 1)` answered `#N/A` where every other lookup
(`VLOOKUP`, `HLOOKUP`, `MATCH`, `LOOKUP`, `INDEX`) and the server answer
`#DIV/0!`. It now propagates one eagerly, while a plain reference -- and a
unary-plus identity over one, `+A5` -- keeps its error as a *cell* that simply
fails to match. The shared table pins both directions. A later argument that
*raises* no longer pre-empts the lookup array's error either: the handler now
reads the lookup array, and answers its error, before it evaluates the return
array, so `XLOOKUP(0, 1/0, LCM(-1, 1))` is the lookup array's `#DIV/0!` rather
than `LCM`'s `#NUM!`.

**Array-valued arguments.** Calling each function with an array-valued
argument -- ``FREQUENCY``'s matrix and the ranges ``OFFSET``/``INDEX``/
``INDIRECT`` produce -- in *every* slot, not only the first, left the server
the odd one out again: it had this engine's ``scalarize`` rule but did not
apply it to the branching slots, the criteria operands or ``NUMBERVALUE``, and
read a plain multi-cell range's first element where this engine answers the
pooled error. The server now matches, the last shape bugs (``XLOOKUP``'s plain
multi-cell lookup value, ``PERCENTRANK``'s half-away-from-zero rounding,
``INDEX``/``MATCH``/``LOOKUP`` vector shape) are fixed, and the differential
reads 0 divergences across 15,118 array-argument forms.

**A bare range expression.** A top-level formula that is just a range
(``A1:A5``) returns the matrix here; the server was reading it with the
scalar-slot rule and answering its error cell. It now returns the matrix too,
so ``A1:A5``, ``+A1:A5`` and ``(A1:A5)`` spill alike on both engines.

**A range operand in a binary operator is scalarized.** A range reference
evaluates to an array here; the operator applies it only when it runs, so the
other operand's error is not masked (``A1:A3 + A5`` is A5's #DIV/0!) and the
operator then scalarizes the array (``A1:A3 = A1:A3`` and ``A1:A3 & 1`` are the
matrix's #VALUE!). The ``=``/``<>`` cases used to compare two arrays by
reference and answer a bare FALSE/TRUE, which no other context produced; they
now scalarize first, matching ``toNumber``/``toText`` and the server engine.

**A binary operator is left-first, and short-circuits.** An error *cell* on
the left (``A5``) beats a *thrown* failure on the right (``NA()``,
``ABS("x")``), so ``A5 + NA()`` is #DIV/0!. This engine evaluates the right
operand only once the left has not failed; evaluating it eagerly let a throw
unwind before the left-first error check -- the last open operand-ordering
class -- and answered #N/A where the server answers #DIV/0!.

**MATCH reads its exact-match key as one scalar slot.** A multi-cell key is
scalarized by ``lookupEquals`` (its ``toNumber``/``toText``), so
``MATCH(A1:A5, A1:A5, 0)`` propagates the key's #DIV/0! and ``MATCH(A1:A2,
A1:A5, 0)`` is #VALUE!. The approximate branches rank the key instead, so
``MATCH(A1:A5, "x")`` is #N/A. LOOKUP and XLOOKUP keep their own key rule,
which the server shares.

**Every producer in every slot, swept exhaustively.** The reference fuzz in
`tests/unit/formula-grammar-fuzz.test.mjs` draws a reference-producing call
(`OFFSET`/`INDEX`/`INDIRECT`) into a slot only when its generator happens to put
one there, so a shape that exists at a single position of a single function can
be absent from a whole stream. That file therefore also walks the cross product:
every slot function it draws from (the aggregates, the lookups, `CHOOSE`, `IF`,
`AND`/`OR`, `N`, and the date pair `WORKDAY`/`NETWORKDAYS`), at every arity the
streams draw (one to three), with every producer in every slot on its own, then
filling all of them at once, and then a *pair* of distinct producers in two
slots -- 13,950 cases, each one named for the shape it exercises (`MATCH slot 2
of 3 reads INDEX(A1:C3,0,2)`), so a disagreement says which argument was read
wrongly rather than leaving a formula to take apart. The two-producer shapes are
the ones the seeded streams almost never build, and they are where a function
that reads its slots in a fixed order parts company with one that reads them in
argument order. The sweep found the three `VLOOKUP` divergences below and now
reads 0 divergences.

**A function-returned row is one row of columns.** `INDEX(A1:C3,2,0)` and
`OFFSET(A1,1,0,1,3)` are single rows of a range, and the engine hands a single
row on as a flat array (a matrix *is* an array of rows here), while a single
column arrives nested. `VLOOKUP` wrapped each element of a flat table into its
own row, so a 1x3 row became three one-column rows: the lookup then scanned the
whole row as keys and measured its width as one, answering `two` where the
lookup should have found nothing -- `VLOOKUP("two", INDEX(A1:C3,2,0), 1)` --
and reporting the misleading #REF! for
`VLOOKUP(2, INDEX(A1:C3,2,0), 2)` -- both where the identical range (`A2:C2`)
and the server engine answer #N/A and `two`. A flat table is now read as a
single row, the rule `HLOOKUP` in the same file already used, so a vertical
lookup keys on the row's first cell and the index is measured against its real
width. The shared table pins each of those answers, plus the `OFFSET` form of the
same row and the #REF! past the row's real width, and the pair sweep above keeps
the shape covered.

The fixed-arity text functions and the criteria/sum ranges are the server-side
counterparts: those bodies read their slots in their own order and align
criteria and sum ranges by flat index, and the shared table pins each corner.

## Related Code

- **Tokenizer**: `tokenizer.js:1-138` — Token types and precedence
- **Parser**: `parser.js:1-346` — AST node types and recursive descent
- **Evaluator**: `evaluator.js:1-892` — FormulaEvaluator class
- **Column Store**: `column-store.js:1-296` — Column-major optimization
- **Functions**: `functions/` — 12 category modules extending engine capabilities
- **Statistical Sub-module**: `functions/statistical/` — Descriptive, distributions, regression, combinatorics