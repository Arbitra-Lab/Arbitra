const baseConfig = require('./package.json').jest;

// Mutation testing runs the whole suite on every mutant. Specs that are
// already red (or flaky under load) on main would abort every Stryker run,
// so they're excluded here rather than in the main jest config. Drop an
// entry once the underlying suite is fixed — see docs/MUTATION_TESTING.md.
module.exports = {
  ...baseConfig,
  testPathIgnorePatterns: [
    '/node_modules/',
    '<rootDir>/modules/kyc/',
    '<rootDir>/modules/reviews/',
    '<rootDir>/common/__tests__/api-timeout.integration.spec.ts',
  ],
};
