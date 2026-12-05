// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['dist/*', 'src/generated/*'],
  },
  {
    // Known debt, recorded on 5 Dec 2026 when lint was introduced (mobile/docs/refactor-baseline.md).
    // These React rules flag existing code whose fix changes behaviour, so they are warnings
    // until each case is fixed. Set a rule back to 'error' once its count reaches zero.
    rules: {
      'react-hooks/refs': 'warn',
      'react-hooks/set-state-in-effect': 'warn',
      'react-hooks/immutability': 'warn',
      'react-hooks/purity': 'warn',
    },
  },
]);
