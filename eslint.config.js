import { defineConfig } from 'eslint/config';
import expo from 'eslint-config-expo/flat.js';

// React Compiler writes Symbol.for() into every component: where the name means something else, the app closes at the first one.
const ownSymbol = { selector: 'ImportSpecifier[local.name="Symbol"], Program > :matches(VariableDeclaration, ExportNamedDeclaration) VariableDeclarator[id.name="Symbol"], FunctionDeclaration[id.name="Symbol"]', message: 'Call it something else: compiled components need the real Symbol.' };
export default defineConfig([expo, { rules: { 'no-restricted-syntax': ['error', ownSymbol] } }, { files: ['**/*.cjs'], languageOptions: { globals: { __dirname: 'readonly' } } }, { ignores: ['dist/*', '.expo/*', 'worker/.wrangler/*'] }]);
