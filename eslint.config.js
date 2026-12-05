import js from '@eslint/js';
import security from 'eslint-plugin-security';
import sonarjs from 'eslint-plugin-sonarjs';
import unicorn from 'eslint-plugin-unicorn';
import { defineConfig } from 'eslint/config';
import tseslint from 'typescript-eslint';

export default defineConfig(
  { ignores: ['dist/**', 'docs/**', '.semgrep/**', '.scratch/**', '.remember/**', 'node_modules/**'] },
  js.configs.recommended,
  tseslint.configs.strictTypeChecked,
  sonarjs.configs.recommended,
  unicorn.configs.recommended,
  security.configs.recommended,
  {
    languageOptions: { parserOptions: { projectService: { allowDefaultProject: ['eslint.config.js'] }, tsconfigRootDir: import.meta.dirname } },
    rules: {
      // Short conventional names (i, doc, env) read better than the expansions here.
      'unicorn/prevent-abbreviations': 'off',
      'unicorn/name-replacements': 'off',
      // TSDoc convention: `/** one line */` and `*`-prefixed multi-line blocks.
      'unicorn/single-line-block-comment-style': 'off',
      'unicorn/no-asterisk-prefix-in-documentation-comments': 'off',
      // Flags predicates and boolean parameters named for what they mean (`evaluate`, `hidden`).
      'unicorn/consistent-boolean-name': 'off',
      // Braces in every one-line `case` of the AST dispatch add noise and nothing else.
      'unicorn/switch-case-braces': 'off',
      // Members are ordered by what they do, not by visibility.
      'unicorn/consistent-class-member-order': 'off',
      // Fires on any `!Number.isFinite(x)` guard, which checks a value, not a type.
      'unicorn/prefer-type-error': 'off',
      // Contradicts unicorn/prefer-switch on three-way token dispatch; prefer-switch stays.
      'unicorn/prefer-else-if': 'off',
      // Grammar element names come from Langium's AST; switch over `$type` is the idiom.
      'unicorn/no-array-reduce': 'off',
      // Every index this flags is a bounded array index or a Map key, not user-controlled input.
      'security/detect-object-injection': 'off',
      // Terminal regexes come from the grammar under test; building RegExps from them is the job.
      'security/detect-non-literal-regexp': 'off',
    },
  },
);
