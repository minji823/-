import nextCoreWebVitals from 'eslint-config-next/core-web-vitals';
import nextTypescript from 'eslint-config-next/typescript';
import prettier from 'eslint-config-prettier';

// eslint-config-next 16 ships native flat configs (arrays), so we spread them
// directly — no @eslint/eslintrc FlatCompat shim (which broke on 16 with a
// circular-reference error).
const config = [
  {
    ignores: [
      '.next',
      'out',
      'dist',
      'build',
      'node_modules',
      'src/components/ui/**',
      'test-results',
      'playwright-report',
    ],
  },
  ...nextCoreWebVitals,
  ...nextTypescript,
  {
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'warn',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      // Next 16 bundles a stricter eslint-plugin-react-hooks that errors on
      // these by default. They flag legit-but-not-ideal patterns in existing
      // code (setState inside effects, ref access) — not bugs — so keep them
      // visible as warnings instead of blocking. Cleaning them up is separate
      // code-quality work (TODO), not part of the framework upgrade.
      'react-hooks/set-state-in-effect': 'warn',
      'react-hooks/refs': 'warn',
    },
  },
  prettier,
];

export default config;
