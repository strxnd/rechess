import js from '@eslint/js'
import ts from 'typescript-eslint'
import globals from 'globals'
import hooks from 'eslint-plugin-react-hooks'
export default [
  {ignores: ['src/data/**','dist/**','src-tauri/**','.local-dev/**','node_modules/**','release/**']},
  js.configs.recommended, ...ts.configs.recommended,
  {
    files:['**/*.{ts,tsx}'],
    plugins:{'react-hooks': hooks},
    languageOptions:{globals:{...globals.node,...globals.browser}},
    rules:{
      'react-hooks/rules-of-hooks':'error',
      'react-hooks/exhaustive-deps':'warn',
      '@typescript-eslint/no-explicit-any':'error',
    },
  },
]
