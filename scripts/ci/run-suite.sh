#!/usr/bin/env bash
# La suite de vérification du dépôt, en une commande. Seule définition de « la suite » : elle reprend les commandes
# de l'ancien workflow pr-validation.yml (GitHub Actions n'est plus utilisé, décision du 2026-11-23) et y ajoute les
# tests des scripts nommés `*.test.mjs` et `*.test.sh`, que rien ne lançait (les anciens `test-*.sh` des scripts n'en
# font pas partie : ils n'ont pas été essayés ici). Même commande sur le Mac et sur le serveur
# dédié. Le cache de turbo est désactivé (`--force`) : un succès rejoué du cache ne prouve rien sur ce commit.
#
# Usage : scripts/ci/run-suite.sh [--root <dossier>] [étape…]
#   sans argument : toutes les étapes, dans l'ordre ;
#   étapes : install prisma lint typecheck test coverage build bundle scripts ;
#   --root : racine du dépôt à vérifier (par défaut, celle qui contient ce script). Le vérificateur du serveur monte
#   le run-suite.sh de main hors de l'arbre testé et lui donne la racine ainsi.
# Charge : PRAXIA_TURBO_CONCURRENCY (entier ≥ 1, défaut 2) est le nombre de tâches que turbo lance en même temps
# dans les étapes lint, typecheck, test et build, et le --workspace-concurrency de pnpm à l'étape coverage. Sous
# charge, un parallélisme plus fort fait dépasser les délais des tests : on baisse la charge, on n'allonge jamais un
# délai (ni testTimeout, ni hookTimeout, ni plafond de vitest).
# Une étape en échec n'arrête pas les suivantes (tout est rapporté d'un coup), sauf `install` et `prisma`, dont le
# reste dépend. Code de sortie : 0 si tout passe, 1 si une étape échoue, 2 pour une étape inconnue.
# Aucun secret n'est lu ni requis.
set -uo pipefail

ALL_STEPS=(install prisma lint typecheck test coverage build bundle scripts)
TURBO_CONCURRENCY="${PRAXIA_TURBO_CONCURRENCY:-2}"
if [[ ! "$TURBO_CONCURRENCY" =~ ^[1-9][0-9]*$ ]]; then
  echo "run-suite: PRAXIA_TURBO_CONCURRENCY must be an integer >= 1 (got \"$TURBO_CONCURRENCY\")" >&2
  exit 2
fi
if [[ "${1:-}" == --root ]]; then
  [[ -n "${2:-}" && -d "$2" ]] || { echo "run-suite: --root needs an existing directory" >&2; exit 2; }
  root="$(cd "$2" && pwd)"
  shift 2
else
  root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
fi
cd "$root" || exit 2

steps=("$@")
if [[ ${#steps[@]} -eq 0 ]]; then steps=("${ALL_STEPS[@]}"); fi
for step in "${steps[@]}"; do
  known=0
  for candidate in "${ALL_STEPS[@]}"; do [[ "$step" == "$candidate" ]] && known=1; done
  if [[ "$known" -eq 0 ]]; then
    echo "run-suite: unknown step \"$step\" (steps: ${ALL_STEPS[*]})" >&2
    exit 2
  fi
done

run_step() {
  case "$1" in
    install) pnpm install --frozen-lockfile ;;
    prisma) pnpm --filter @praxia/server db:generate ;;
    # @praxia/shared (fork AnythingLLM) a son propre outillage : jamais dans la suite, comme dans pr-validation.yml.
    lint) pnpm turbo run lint --force "--filter=!@praxia/shared" "--concurrency=$TURBO_CONCURRENCY" ;;
    typecheck) pnpm turbo run typecheck --force "--filter=!@praxia/shared" "--concurrency=$TURBO_CONCURRENCY" ;;
    # Chaque paquet écrit un rapport JSON vitest (.vitest-report.json, à côté du rapport lisible) ; check-skips.mjs le
    # compare à scripts/ci/allowed-skips.json : un test ignoré non déclaré fait échouer l'étape (plus de faux vert).
    test)
      find packages -maxdepth 2 -name .vitest-report.json -delete
      pnpm turbo run test --force "--filter=!@praxia/shared" "--concurrency=$TURBO_CONCURRENCY" -- --reporter=default --reporter=json --outputFile.json=.vitest-report.json || return 1
      # Le garde-fou et sa liste de référence sont ceux qui sont À CÔTÉ de ce script : le vérificateur du serveur monte
      # celui de main (check-skips.mjs, allowed-skips.json) dans /ci, la branche testée ne peut donc pas les assouplir.
      # La liste de l'arbre testé, si elle diffère, est la liste appliquée, mais comparée à la référence (--base) : elle
      # peut rétrécir, jamais grandir. --exclude : les seuls paquets que cette suite écarte de turbo (cf. ci-dessus).
      local ci_dir tree_list skip_args
      ci_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
      tree_list="$root/scripts/ci/allowed-skips.json"
      skip_args=(--root "$root" --exclude @praxia/shared)
      if [[ "$tree_list" != "$ci_dir/allowed-skips.json" && -f "$tree_list" ]]; then
        skip_args+=(--allowed "$tree_list")
        [[ -f "$ci_dir/allowed-skips.json" ]] && skip_args+=(--base "$ci_dir/allowed-skips.json")
      fi
      # Mode strict (plafonds au plus juste, entrées sans ignoré refusées) : seulement quand le garde-fou est HORS de
      # l'arbre testé (/ci : le vérificateur l'a monté, la branche ne l'a pas écrit), ou quand le vérificateur le demande
      # par PRAXIA_CI_STRICT_SKIPS=1 (posée par son add_env, double ceinture). Jamais décidé par la branche. Sur un Mac,
      # où Electron ou GLiNER peuvent être présents, ces deux cas ne sont que des avertissements.
      if [[ "$(cd "$root/scripts/ci" 2>/dev/null && pwd -P)" != "$(cd "$ci_dir" && pwd -P)" || "${PRAXIA_CI_STRICT_SKIPS:-}" == 1 ]]; then
        skip_args+=(--strict)
      fi
      node "$ci_dir/check-skips.mjs" "${skip_args[@]}"
      ;;
    coverage) pnpm --filter './packages/praxia-*' "--workspace-concurrency=$TURBO_CONCURRENCY" test:coverage ;;
    build) pnpm turbo run build --force "--filter=!@praxia/shared" "--concurrency=$TURBO_CONCURRENCY" ;;
    # Bundle de production du renderer : construit à neuf, puis contrôlé (aucun raccourci de développement de l'accueil).
    # Le contrôle rend 0 (OK), 1 (fuite) ou 3 (SAUTÉ : aucun bundle à lire) : tout code non nul fait échouer l'étape,
    # un SAUTÉ n'est jamais un succès. Sans renderer construit, rien à contrôler : l'étape échoue avant.
    bundle)
      pnpm --filter @praxia/desktop build:renderer || return 1
      node packages/desktop/scripts/check-onboarding-prod-bundle.mjs packages/desktop/dist || return 1
      ;;
    scripts)
      local files=()
      while IFS= read -r file; do files+=("$file"); done < <(find scripts -path '*/tests/*.test.mjs' -type f | sort)
      if [[ ${#files[@]} -eq 0 ]]; then echo "run-suite: no script test found" >&2; return 1; fi
      local status=0
      node --test "${files[@]}" || status=1
      # Tests shell des scripts (`*.test.sh`), un par un : tous tournent même si l'un échoue.
      while IFS= read -r file; do
        echo "--> bash $file"
        # Entrée fermée : un test qui lirait l'entrée standard avalerait la liste des fichiers restants.
        bash "$file" < /dev/null || status=1
      done < <(find scripts -path '*/tests/*.test.sh' -type f | sort)
      return "$status"
      ;;
  esac
}

summary=()
failed=()
suite_start=$SECONDS
for step in "${steps[@]}"; do
  echo "==> $step"
  step_start=$SECONDS
  if run_step "$step"; then
    summary+=("ok    $step ($((SECONDS - step_start)) s)")
  else
    summary+=("FAIL  $step ($((SECONDS - step_start)) s)")
    failed+=("$step")
    if [[ "$step" == "install" || "$step" == "prisma" ]]; then break; fi
  fi
done

echo
# Le vérificateur donne le vrai commit (PRAXIA_CI_SHA) : l'arbre testé n'y a qu'un dépôt git synthétique.
if [[ "${PRAXIA_CI_SHA:-}" =~ ^[0-9a-f]{12,40}$ ]]; then shown="${PRAXIA_CI_SHA:0:12}"; else shown="$(git rev-parse --short=12 HEAD 2>/dev/null || echo unknown)"; fi
echo "run-suite: $shown, $((SECONDS - suite_start)) s"
echo "versions: node $(node --version 2>/dev/null || echo missing), pnpm $(pnpm --version 2>/dev/null || echo missing)"
printf '%s\n' "${summary[@]}"
if [[ ${#failed[@]} -gt 0 ]]; then
  echo "run-suite: FAILED (${failed[*]})"
  exit 1
fi
echo "run-suite: OK"
