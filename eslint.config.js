import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import globals from 'globals';

export default tseslint.config(
  { ignores: ['dist', 'dist-crazygames', 'node_modules', 'reference', 'tools', 'public', 'supabase/functions'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  { files: ['scripts/**/*.mjs', 'tests/**/*.mjs'], languageOptions: { globals: { ...globals.node, ...globals.browser } } },
  {
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    },
  },
  {
    // Steam-readiness (§12): no browser APIs inside sim/ or content/.
    files: ['src/sim/**/*.ts', 'src/content/**/*.ts'],
    rules: {
      'no-restricted-globals': ['error', 'window', 'document', 'localStorage', 'navigator', 'requestAnimationFrame', 'BroadcastChannel', 'performance'],
      'no-restricted-imports': ['error', { patterns: ['three', 'preact', '**/render/**', '**/ui/**', '**/platform/**', '**/net/**', '**/input/**', '**/audio/**'] }],
    },
  },
);
