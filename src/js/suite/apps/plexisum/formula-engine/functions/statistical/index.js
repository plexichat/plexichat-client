/**
 * Statistical Functions - assembled from focused sub-modules.
 *
 * - descriptive.js:  location/spread/rank measures
 * - distributions.js: normal/binomial/poisson/exponential/weibull/gamma/beta
 * - regression.js:   correlation, slope, LINEST/LOGEST/TREND/GROWTH
 * - combinatorics.js: factorial and counting functions
 */

import { DescriptiveFunctions } from './descriptive.js';
import { DistributionFunctions } from './distributions.js';
import { RegressionFunctions } from './regression.js';
import { CombinatoricsFunctions } from './combinatorics.js';

export const StatisticalFunctions = {
    ...DescriptiveFunctions,
    ...DistributionFunctions,
    ...RegressionFunctions,
    ...CombinatoricsFunctions,
};
