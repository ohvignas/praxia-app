/**
 * Plugin ESLint local — « honnêteté runtime » de Praxia.
 *
 * Deux règles qui attrapent automatiquement les erreurs récurrentes des agents
 * IA sur ce repo (cf. docs/STATE.md, CLAUDE.md §6) :
 *   - praxia/no-empty-jsx-handler   : un handler JSX vide = bouton/élément mort.
 *   - praxia/no-runtime-fixture-import : une fixture/mock importée hors tests =
 *     fausse donnée servie en runtime.
 *
 * Conçues pour un faux-positif minimal : on ne flague que les cas certains.
 * Câblées en `warn` (jamais `error`) pour ne pas casser la CI — cf.
 * eslint.config.js, bloc renderer.
 *
 * CommonJS (`.cjs`) volontairement : la config racine est en ESM (`type: module`)
 * mais l'API plugin ESLint se charge sans heurt via `require()` dynamique côté
 * config, et `.cjs` reste lisible par les outils legacy.
 */

/**
 * Un nom de binding qui ressemble à une fixture/mock/sample/demo.
 * Token ANCRÉ (délimité par `_` ou un bord de chaîne) pour éviter un faux positif
 * sur une sous-chaîne fortuite : `RESPONSE_FIXTURED` / `settings_MOCKING` ne
 * matchent PAS ; `CASES_FIXTURE`, `DEMO_DATA`, `settings_MOCK`, `MOCK_DATA` matchent.
 */
const FIXTURE_NAME = /(^|_)(FIXTURES?|MOCKS?|SAMPLES?|DEMO)(_|$)/;

/**
 * Vrai si le nœud est une fonction au corps vide ou no-op :
 *   () => {}            (ArrowFunctionExpression, body = bloc vide)
 *   () => undefined     (ArrowFunctionExpression, body = identifiant `undefined`)
 *   function () {}      (FunctionExpression, body = bloc vide)
 * Une fonction avec la moindre instruction n'est PAS un no-op → non flaguée.
 */
function isNoopFunction(node) {
  if (!node) return false;
  const isArrow = node.type === "ArrowFunctionExpression";
  const isFnExpr = node.type === "FunctionExpression";
  if (!isArrow && !isFnExpr) return false;

  const body = node.body;
  // Corps en bloc : `{}` — vide = no-op.
  if (body && body.type === "BlockStatement") {
    return body.body.length === 0;
  }
  // Corps expression (arrow concise) : seul `undefined` compte comme no-op.
  // `() => null`, `() => 0`, `() => foo()` retournent une valeur / ont un effet.
  if (isArrow && body && body.type === "Identifier" && body.name === "undefined") {
    return true;
  }
  return false;
}

/** @type {import('eslint').Rule.RuleModule} */
const noEmptyJsxHandler = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Interdit les handlers d'évènement JSX vides (onClick={() => {}}) : un élément doit faire une vraie action ou ne pas exister.",
    },
    schema: [],
    messages: {
      emptyHandler:
        "Handler vide — câbler une vraie action ou retirer l'élément (honnêteté UI).",
    },
  },
  create(context) {
    return {
      JSXAttribute(node) {
        // Nom de la prop. On ne traite que les identifiants simples `onX`.
        const nameNode = node.name;
        if (!nameNode || nameNode.type !== "JSXIdentifier") return;
        const propName = nameNode.name;
        // `on` suivi d'une majuscule : onClick, onSubmit, onChange, onPress, …
        if (!/^on[A-Z]/.test(propName)) return;

        // La valeur doit être une expression `{ ... }`.
        const value = node.value;
        if (!value || value.type !== "JSXExpressionContainer") return;

        if (isNoopFunction(value.expression)) {
          context.report({ node: value, messageId: "emptyHandler" });
        }
      },
    };
  },
};

/** @type {import('eslint').Rule.RuleModule} */
const noRuntimeFixtureImport = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Interdit d'importer une fixture/mock dans du code runtime (hors tests et lib/fixtures) : les fausses données ne doivent jamais être servies à l'utilisateur.",
    },
    schema: [],
    messages: {
      runtimeFixture:
        "Import d'une fixture/mock dans du code runtime — sert de vraie donnée ? (interdit hors tests).",
    },
  },
  create(context) {
    // Chemin du fichier analysé. Si on est dans un test ou dans lib/fixtures,
    // la règle ne s'applique pas (ces fichiers ONT le droit de manier des fixtures).
    const filename = context.filename ?? context.getFilename();
    const normalized = filename.replace(/\\/g, "/");
    const isTestFile =
      /\/__tests__\//.test(normalized) || /\.test\.[cm]?[jt]sx?$/.test(normalized);
    const isFixturesFile = /\/lib\/fixtures\//.test(normalized);
    if (isTestFile || isFixturesFile) {
      return {};
    }

    return {
      ImportDeclaration(node) {
        // `import type { X } from ...` (toute la déclaration en type) : OK, ignoré.
        if (node.importKind === "type") return;

        for (const spec of node.specifiers) {
          // Seuls les bindings nommés ou par défaut portent un nom local pertinent.
          if (
            spec.type !== "ImportSpecifier" &&
            spec.type !== "ImportDefaultSpecifier"
          ) {
            continue;
          }
          // `import { type X }` (specifier marqué type) : OK, ignoré.
          if (spec.type === "ImportSpecifier" && spec.importKind === "type") {
            continue;
          }
          // Le nom qui compte = le nom importé (imported) si dispo, sinon le local.
          const importedName =
            spec.type === "ImportSpecifier" && spec.imported
              ? spec.imported.name ?? spec.local.name
              : spec.local.name;
          if (FIXTURE_NAME.test(importedName)) {
            context.report({ node: spec, messageId: "runtimeFixture" });
          }
        }
      },
    };
  },
};

module.exports = {
  rules: {
    "no-empty-jsx-handler": noEmptyJsxHandler,
    "no-runtime-fixture-import": noRuntimeFixtureImport,
  },
};
