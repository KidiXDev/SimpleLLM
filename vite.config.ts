import { fileURLToPath, URL } from 'node:url'

import tailwindcss from '@tailwindcss/vite'
import vue from '@vitejs/plugin-vue'
import { defineConfig, lazyPlugins } from 'vite-plus'

export default defineConfig({
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    watch: { ignored: ['**/src-tauri/**'] },
  },
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  staged: {
    '*': 'vp check --fix',
  },
  fmt: {
    ignorePatterns: ['dist/**', 'src-tauri/target/**', 'src-tauri/gen/**', 'bun.lock'],
    singleQuote: true,
    semi: false,
    sortPackageJson: true,
    sortImports: {},
    sortTailwindcss: {
      stylesheet: './src/style.css',
      functions: ['cn', 'cva'],
    },
  },
  lint: {
    ignorePatterns: ['dist/**', 'src-tauri/**', 'examples/**', 'scripts/**'],
    plugins: ['typescript', 'vue', 'import', 'unicorn', 'oxc'],
    categories: {
      correctness: 'error',
      suspicious: 'error',
      perf: 'warn',
    },
    jsPlugins: [{ name: 'vite-plus', specifier: 'vite-plus/oxlint-plugin' }],
    rules: {
      'vite-plus/prefer-vite-plus-imports': 'error',
      'typescript/no-explicit-any': 'error',
      'typescript/no-unsafe-assignment': 'error',
      'typescript/no-unsafe-call': 'error',
      'typescript/no-unsafe-member-access': 'error',
      'typescript/no-unsafe-return': 'error',
      'typescript/no-unsafe-argument': 'error',
      'typescript/no-floating-promises': 'error',
      'typescript/no-misused-promises': 'error',
      'typescript/await-thenable': 'error',
      'typescript/consistent-type-imports': 'error',
      'typescript/no-non-null-assertion': 'error',
      'typescript/switch-exhaustiveness-check': 'error',
      eqeqeq: 'error',
      'no-console': ['error', { allow: ['warn', 'error'] }],
      'no-var': 'error',
      'prefer-const': 'error',
      'no-underscore-dangle': ['error', { allow: ['__node'] }],
      // Sequential awaits are deliberate: ordered DB writes and streamed tool rounds.
      'no-await-in-loop': 'off',
      // JSON from our own DB and typed API shapes is asserted, not validated.
      'typescript/no-unsafe-type-assertion': 'off',
      'oxc/no-map-spread': 'off',
      'import/no-unassigned-import': ['error', { allow: ['**/*.css'] }],
    },
    overrides: [
      {
        files: ['src/components/ui/**'],
        rules: { 'no-shadow': 'off' },
      },
    ],
    options: { typeAware: true, typeCheck: true },
  },
  test: {
    include: ['{src,plugins}/**/*.test.ts'],
  },
  plugins: lazyPlugins(() => [vue(), tailwindcss()]),
})
