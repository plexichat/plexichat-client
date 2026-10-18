# Statistical Functions

Sub-modules implementing statistical analysis functions for the formula engine, including descriptive statistics, probability distributions, regression analysis, and combinatorics.

## Overview

The statistical module provides comprehensive statistical analysis capabilities organized into four specialized sub-modules. Each sub-module handles a specific domain of statistical computation and is aggregated through the barrel `index.js` file.

## Architecture

```
Statistical Module
     │
     ├── index.js — Barrel exports, aggregates all sub-modules
     ├── descriptive.js — Central tendency, dispersion, position measures
     ├── distributions.js — Probability distribution functions (PDF/CDF/inverse)
     ├── regression.js — Linear and polynomial regression analysis
     ├── combinatorics.js — Permutations, combinations, factorials
     └── helpers.js — Shared utility functions for statistical computations
```

## Key Files

| File | Purpose | Key Functions |
|------|---------|---------------|
| `index.js` | Barrel exports | Aggregates all statistical functions |
| `descriptive.js` | Descriptive statistics | `AVERAGE`, `MEDIAN`, `MODE`, `STDEV`, `VAR`, `PERCENTILE`, `QUARTILE`, `RANK` |
| `distributions.js` | Probability distributions | `NORMDIST`, `NORMINV`, `NORMSDIST`, `BINOMDIST`, `POISSON`, `TDIST`, `CHIDIST`, `FDIST` |
| `regression.js` | Regression analysis | `LINEST`, `TREND`, `FORECAST`, `RSQ`, `SLOPE`, `INTERCEPT`, `STEYX` |
| `combinatorics.js` | Combinatorial functions | `COMBIN`, `PERMUT`, `FACT`, `FACTDOUBLE`, `MULTINOMIAL` |
| `helpers.js` | Shared utilities | Statistical helper functions, validation, array processing |

## Usage Examples

```javascript
// Register statistical functions with the engine
import statisticalModule from './index.js';

engine.registerFunctionModule('statistical', statisticalModule);

// Use statistical formulas
engine.evaluate('=AVERAGE(A1:A100)');           // Mean
engine.evaluate('=MEDIAN(B1:B50)');             // Median
engine.evaluate('=STDEV(C1:C20)');              // Standard deviation
engine.evaluate('=NORMDIST(5, 0, 1, TRUE)');   // Normal distribution CDF
engine.evaluate('=FORECAST(11, A1:A10, B1:B10)'); // Linear forecast
engine.evaluate('=COMBIN(10, 3)');              // 10 choose 3
```

## Statistical Categories

### Descriptive Statistics
Measures of central tendency (mean, median, mode), dispersion (standard deviation, variance, range), and position (percentiles, quartiles, ranks).

### Probability Distributions
Normal, binomial, Poisson, t-distribution, chi-squared, and F-distribution functions for probability calculations and hypothesis testing.

### Regression Analysis
Linear regression tools including slope, intercept, R-squared, standard error, and trend forecasting.

### Combinatorics
Permutations, combinations, factorials, and multinomial coefficients for counting and arrangement problems.

## Related Code

- **Index**: `index.js:1-89` — Barrel exports for all statistical functions
- **Descriptive**: `descriptive.js:1-312` — AVERAGE, MEDIAN, MODE, STDEV, VAR, PERCENTILE
- **Distributions**: `distributions.js:1-456` — NORMDIST, BINOMDIST, POISSON, TDIST, CHIDIST
- **Regression**: `regression.js:1-287` — LINEST, TREND, FORECAST, RSQ, SLOPE
- **Combinatorics**: `combinatorics.js:1-178` — COMBIN, PERMUT, FACT, FACTDOUBLE
- **Helpers**: `helpers.js:1-134` — Shared statistical utility functions
- **Parent Functions**: `../` — All 12 function categories for the formula engine