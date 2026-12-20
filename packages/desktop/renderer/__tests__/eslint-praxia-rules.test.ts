/**
 * Tests des règles ESLint locales « honnêteté runtime » (eslint-rules/praxia.cjs).
 *
 * On branche le `RuleTester` d'ESLint sur les hooks de Vitest (`it`/`describe`)
 * pour que ces cas comptent dans la suite desktop (`vitest run`). Les assertions
 * réelles sont faites par RuleTester ; ce fichier déclare les cas valides/invalides.
 *
 * Couvre les deux règles + leurs faux-positifs probables (handler avec corps,
 * import de type, fixture sous lib/fixtures, etc.).
 */
import { createRequire } from "node:module";
import { describe, it } from "vitest";
import { RuleTester, type Rule } from "eslint";
import tsParser from "@typescript-eslint/parser";

// Le plugin est en CommonJS à la racine du repo ; on le charge via createRequire.
// On type les deux règles comme requises (pas `Record`, qui rendrait l'accès
// optionnel sous noUncheckedIndexedAccess et casserait le typecheck).
const require = createRequire(import.meta.url);
const plugin = require("../../../../eslint-rules/praxia.cjs") as {
  rules: {
    "no-empty-jsx-handler": Rule.RuleModule;
    "no-runtime-fixture-import": Rule.RuleModule;
  };
};

// RuleTester d'ESLint s'attend à un framework de test global ; on lui passe Vitest.
RuleTester.describe = describe;
RuleTester.it = it;

// Handler JSX : le parser par défaut (espree) suffit, JSX activé.
const ruleTester = new RuleTester({
  languageOptions: {
    ecmaVersion: 2022,
    sourceType: "module",
    parserOptions: { ecmaFeatures: { jsx: true } },
  },
});

// Import de fixtures : on teste de la syntaxe TS (`import type`, specifier `type`),
// donc il FAUT le parser TypeScript (espree ne connaît pas `import type`).
const tsRuleTester = new RuleTester({
  languageOptions: {
    parser: tsParser,
    ecmaVersion: 2022,
    sourceType: "module",
    parserOptions: { ecmaFeatures: { jsx: true } },
  },
});

ruleTester.run("no-empty-jsx-handler", plugin.rules["no-empty-jsx-handler"], {
  valid: [
    // Handler référencé par identifiant (vraie fonction ailleurs).
    { code: "const x = <button onClick={handleClick} />;" },
    // Arrow avec corps non vide.
    { code: "const x = <button onClick={() => doThing()} />;" },
    { code: "const x = <button onClick={() => setOpen(true)} />;" },
    // Bloc avec instruction.
    { code: "const x = <button onClick={() => { doThing(); }} />;" },
    // Méthode d'objet.
    { code: "const x = <button onClick={alia.close} />;" },
    // Arrow concise qui retourne une valeur réelle (pas undefined).
    { code: "const x = <input onChange={(e) => setValue(e.target.value)} />;" },
    { code: "const x = <button onClick={() => null} />;" },
    // Prop qui n'est pas un handler (ne commence pas par on+Majuscule).
    { code: "const x = <div online={() => {}} />;" },
    { code: "const x = <div once={() => {}} />;" },
    // Valeur non-fonction.
    { code: "const x = <button onClick={ref} />;" },
    { code: 'const x = <button onClick="noop" />;' },
  ],
  invalid: [
    {
      code: "const x = <button onClick={() => {}} />;",
      errors: [{ messageId: "emptyHandler" }],
    },
    {
      code: "const x = <form onSubmit={() => {}} />;",
      errors: [{ messageId: "emptyHandler" }],
    },
    {
      code: "const x = <input onChange={() => undefined} />;",
      errors: [{ messageId: "emptyHandler" }],
    },
    {
      code: "const x = <button onClick={function () {}} />;",
      errors: [{ messageId: "emptyHandler" }],
    },
    {
      code: "const x = <Pressable onPress={() => {}} />;",
      errors: [{ messageId: "emptyHandler" }],
    },
  ],
});

tsRuleTester.run(
  "no-runtime-fixture-import",
  plugin.rules["no-runtime-fixture-import"],
  {
    valid: [
      // Import de type : autorisé (les types ne fuient pas en runtime).
      {
        code: 'import type { LIBRARY_FIXTURE } from "./fixtures/library";',
        filename: "renderer/routes/library/LibraryRoute.tsx",
      },
      // Specifier marqué `type` au sein d'un import mixte.
      {
        code: 'import { type AGENTS_FIXTURE, foo } from "./fixtures/team";',
        filename: "renderer/routes/team/TeamRoute.tsx",
      },
      // Import normal mais nom sans pattern fixture/mock.
      {
        code: 'import { listCases } from "./lib/cases";',
        filename: "renderer/routes/cases/CasesRoute.tsx",
      },
      // Sous-chaîne fortuite (token NON délimité) → PAS flaguée (regex ancrée).
      {
        code: 'import { settings_MOCKING } from "./util";',
        filename: "renderer/routes/settings/SettingsRoute.tsx",
      },
      {
        code: 'import { RESPONSE_FIXTURED } from "./util";',
        filename: "renderer/routes/home/HomeRoute.tsx",
      },
      // Le fichier EST une fixture → a le droit d'en manier.
      {
        code: 'import { CASES_FIXTURE } from "./cases";',
        filename: "renderer/lib/fixtures/index.ts",
      },
      // Fichier de test → a le droit d'importer des fixtures.
      {
        code: 'import { AGENTS_FIXTURE } from "../lib/fixtures/team";',
        filename: "renderer/components/__tests__/Team.test.tsx",
      },
      {
        code: 'import { LIBRARY_FIXTURE } from "../fixtures/library";',
        filename: "renderer/lib/library.test.ts",
      },
    ],
    invalid: [
      {
        code: 'import { LIBRARY_FIXTURE } from "./fixtures/library";',
        filename: "renderer/routes/library/LibraryRoute.tsx",
        errors: [{ messageId: "runtimeFixture" }],
      },
      {
        code: 'import { AGENTS_FIXTURE } from "../lib/fixtures/team";',
        filename: "renderer/routes/team/TeamRoute.tsx",
        errors: [{ messageId: "runtimeFixture" }],
      },
      // default import nommé comme une fixture.
      {
        code: 'import DEMO_DATA from "./demo";',
        filename: "renderer/routes/home/HomeRoute.tsx",
        errors: [{ messageId: "runtimeFixture" }],
      },
      // _MOCK suffixe.
      {
        code: 'import { settings_MOCK } from "./mock";',
        filename: "renderer/routes/settings/SettingsRoute.tsx",
        errors: [{ messageId: "runtimeFixture" }],
      },
    ],
  },
);
