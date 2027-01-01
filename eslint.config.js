import { defineConfig } from 'eslint/config';
import expo from 'eslint-config-expo/flat.js';

export default defineConfig([expo, { files: ['**/*.cjs'], languageOptions: { globals: { __dirname: 'readonly' } } }, { ignores: ['dist/*', '.expo/*', 'worker/.wrangler/*'] }]);
