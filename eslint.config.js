// ESLint flat config(WIKI-4 E) — 타입 검사는 tsc(`pnpm typecheck`)가 맡고, 여기서는 훅 규칙과
// typescript-eslint 권장 규칙(타입 정보 없이 도는 것)만 본다. 훅 규칙은 rules-of-hooks=error,
// exhaustive-deps=warn으로 시작한다 — react-hooks 7의 recommended는 React Compiler 규칙까지 켜므로 쓰지 않는다.
import js from "@eslint/js";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist", "dist-docs", "node_modules", "coverage"] },
  {
    files: ["**/*.{ts,tsx}"],
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "module",
      globals: { ...globals.browser, ...globals.node },
    },
    plugins: { "react-hooks": reactHooks },
    rules: {
      // 리포 관례: 시그니처를 맞추려 받지만 안 쓰는 인자·구조 분해 나머지는 `_` 접두사로 표시한다
      // (목업이 백엔드 어댑터와 같은 시그니처를 지키는 자리, react-markdown 컴포넌트의 node 등)
      "@typescript-eslint/no-unused-vars": [
        "error",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrorsIgnorePattern: "^_",
          destructuredArrayIgnorePattern: "^_",
          ignoreRestSiblings: true,
        },
      ],
      "react-hooks/rules-of-hooks": "error",
      // useLoad(load, deps)·usePagedList(fetchPage, deps)도 deps를 검사한다 — 호출부가 load의 입력을 빠뜨리면 늦은 응답이 남는다
      "react-hooks/exhaustive-deps": ["warn", { additionalHooks: "^(useLoad|usePagedList)$" }],
    },
  },
);
