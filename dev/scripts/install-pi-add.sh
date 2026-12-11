#!/usr/bin/env bash
# install-pi-add.sh
#
# What this script does:
# - Discovers local Pi package.json files in this repository for extensions, skills, and packages
#   (pi-extension-*/, pi-skill-*/, pi-package-*/).
# - Lets you choose which packages to register/install/update (interactive by default), or processes all actionable packages with --non-interactive/--all.
# - Compares npm latest versions with Pi-installed versions and hides unchanged, registered ones unless --force is used.
# - Repairs packages that exist in node_modules but are not registered in Pi's user settings.
# - Registers/installs selected packages using Pi's package manager (batched when real Pi is active, with per-package `pi install` fallback on failure or custom wrappers; prints `pi install npm:<package>` commands with --dry-run).
#
# How to use:
# - Run `./dev/scripts/install-pi-add.sh` for interactive selection.
# - Run `./dev/scripts/install-pi-add.sh --non-interactive` for non-interactive install/update of actionable packages.
# - `--all` remains supported as a short alias for `--non-interactive`.
# - Add `--dry-run` to preview actions and `--force` to show/reinstall latest-version packages.
#
# Why this script exists:
# - It provides a repeatable, repo-local workflow to install/test this repo's Pi npm packages
#   without manually running install commands for each extension/skill/package.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="${PI_NPM_PACKAGES_ROOT:-$(cd "$SCRIPT_DIR/../.." && pwd -P)}"
HELPER_SCRIPT="$SCRIPT_DIR/install-pi-add-helper.mjs"
DRY_RUN=0
INSTALL_ALL=0
FORCE_INSTALL=0
if [[ -n "${PI_NPM_STATUS_CONCURRENCY:-}" ]]; then
  NPM_STATUS_CONCURRENCY="$PI_NPM_STATUS_CONCURRENCY"
  NPM_STATUS_CONCURRENCY_EXPLICIT=1
else
  NPM_STATUS_CONCURRENCY=24
  NPM_STATUS_CONCURRENCY_EXPLICIT=0
fi

usage() {
  cat <<'EOF'
Usage:
  install-pi-add.sh [options]

Discovers local Pi extension/skill/package npm packages and installs their npm-published versions as unpinned Pi package sources.

Options:
  --non-interactive  Register/install/update all actionable packages without prompting
  --all              Alias for --non-interactive
  --dry-run          Print install commands without running them
  --force            Show and allow reinstalling packages already at the latest npm version
  -h, --help         Show this help

Environment:
  PI_NPM_STATUS_CONCURRENCY  Concurrent npm status queries (default: 24)
  PI_INSTALL_SEQUENTIAL      Set to 1 to force sequential `pi install` calls instead of batched installs

Examples:
  ./dev/scripts/install-pi-add.sh
  ./dev/scripts/install-pi-add.sh --non-interactive
  ./dev/scripts/install-pi-add.sh --non-interactive --force
  ./dev/scripts/install-pi-add.sh --all --dry-run
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --all|--non-interactive)
      INSTALL_ALL=1
      shift
      ;;
    --dry-run)
      DRY_RUN=1
      shift
      ;;
    --force)
      FORCE_INSTALL=1
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "ERROR: unknown option '$1'" >&2
      usage
      exit 1
      ;;
  esac
done

if [[ ! "$NPM_STATUS_CONCURRENCY" =~ ^[1-9][0-9]*$ ]]; then
  echo "ERROR: PI_NPM_STATUS_CONCURRENCY must be a positive integer." >&2
  exit 1
fi

if ! command -v pi >/dev/null 2>&1; then
  echo "ERROR: pi is required but not found in PATH." >&2
  exit 1
fi

if ! command -v node >/dev/null 2>&1; then
  echo "ERROR: node is required but not found in PATH." >&2
  exit 1
fi

if ! command -v npm >/dev/null 2>&1; then
  echo "ERROR: npm is required but not found in PATH." >&2
  exit 1
fi

STATUS_CACHE_DIR="$(mktemp -d "${TMPDIR:-/tmp}/install-pi-add.XXXXXX")"
trap 'rm -rf "$STATUS_CACHE_DIR"' EXIT

SHOW_PROGRESS=0
if [[ -t 1 ]]; then
  SHOW_PROGRESS=1
fi

STATUS_RECORDS="$STATUS_CACHE_DIR/status.records"
node "$HELPER_SCRIPT" status \
  "$ROOT_DIR" \
  "$NPM_STATUS_CONCURRENCY" \
  "$NPM_STATUS_CONCURRENCY_EXPLICIT" \
  "$SHOW_PROGRESS" \
  "$STATUS_RECORDS"

if [[ ! -s "$STATUS_RECORDS" ]]; then
  echo "No local pi-extension/pi-skill/pi-package package.json files found under $ROOT_DIR"
  exit 0
fi

PACKAGE_NAMES=()
PACKAGE_REPO_VERSIONS=()
PACKAGE_NPM_LATEST_VERSIONS=()
PACKAGE_KINDS=()
PACKAGE_INSTALLED_VERSIONS=()
PACKAGE_CONFIGURED=()
PACKAGE_STATUS_LABELS=()
REGISTRATION_CANDIDATES=()
NEW_INSTALL_CANDIDATES=()
UPDATE_CANDIDATES=()
UP_TO_DATE_CANDIDATES=()
FORCE_REINSTALL_CANDIDATES=()
NPM_QUERY_FAILED_CANDIDATES=()
SELECTABLE_PACKAGE_INDEXES=()

# Unit Separator (0x1f) is non-whitespace, so Bash IFS never collapses adjacent empty fields.
FIELD_SEP=$'\x1f'
while IFS="$FIELD_SEP" read -r \
  package_json \
  package_kind \
  package_name \
  package_version \
  npm_latest_version \
  package_configured \
  installed_version \
  skip_reason \
  _sentinel
do
  if [[ "$skip_reason" == "missing_name" ]]; then
    echo "WARN: skipping '$package_json' because package name could not be read." >&2
    continue
  fi
  if [[ "$skip_reason" == "missing_version" ]]; then
    echo "WARN: skipping '$package_json' because package version could not be read." >&2
    continue
  fi
  if [[ -z "$npm_latest_version" ]]; then
    echo "WARN: skipping '$package_name' because npm latest version could not be resolved." >&2
    NPM_QUERY_FAILED_CANDIDATES+=("$package_name")
    continue
  fi

  package_index="${#PACKAGE_NAMES[@]}"
  PACKAGE_NAMES+=("$package_name")
  PACKAGE_REPO_VERSIONS+=("$package_version")
  PACKAGE_NPM_LATEST_VERSIONS+=("$npm_latest_version")
  PACKAGE_KINDS+=("$package_kind")
  PACKAGE_INSTALLED_VERSIONS+=("$installed_version")
  PACKAGE_CONFIGURED+=("${package_configured:-0}")

  target_version="$npm_latest_version"
  version_note=""
  if [[ "$package_version" != "$target_version" ]]; then
    version_note=" (repo package.json $package_version)"
  fi

  if [[ "$package_configured" != "1" ]]; then
    installed_note=""
    if [[ -n "$installed_version" ]]; then
      installed_note=" (files already present at $installed_version)"
    fi
    PACKAGE_STATUS_LABELS+=("register with Pi -> $target_version$installed_note$version_note")
    REGISTRATION_CANDIDATES+=("${package_name}@${target_version}")
    SELECTABLE_PACKAGE_INDEXES+=("$package_index")
  elif [[ -z "$installed_version" ]]; then
    PACKAGE_STATUS_LABELS+=("repair missing install -> $target_version$version_note")
    NEW_INSTALL_CANDIDATES+=("${package_name}@${target_version}")
    SELECTABLE_PACKAGE_INDEXES+=("$package_index")
  elif [[ "$installed_version" == "$target_version" ]]; then
    if [[ $FORCE_INSTALL -eq 1 ]]; then
      PACKAGE_STATUS_LABELS+=("force reinstall $target_version$version_note")
      FORCE_REINSTALL_CANDIDATES+=("${package_name}@${target_version}")
      SELECTABLE_PACKAGE_INDEXES+=("$package_index")
    else
      PACKAGE_STATUS_LABELS+=("up to date $target_version$version_note")
      UP_TO_DATE_CANDIDATES+=("${package_name}@${target_version}")
    fi
  else
    PACKAGE_STATUS_LABELS+=("update $installed_version -> $target_version$version_note")
    UPDATE_CANDIDATES+=("${package_name} (${installed_version} -> ${target_version})")
    SELECTABLE_PACKAGE_INDEXES+=("$package_index")
  fi
done < "$STATUS_RECORDS"

if [[ ${#PACKAGE_NAMES[@]} -eq 0 ]]; then
  echo "No packages with resolvable npm latest versions discovered."
  exit 1
fi

echo "Status before selection:"
echo "  Packages requiring Pi registration: ${#REGISTRATION_CANDIDATES[@]}"
echo "  Missing installs to repair: ${#NEW_INSTALL_CANDIDATES[@]}"
echo "  Updates available: ${#UPDATE_CANDIDATES[@]}"
if [[ $FORCE_INSTALL -eq 1 ]]; then
  echo "  Force reinstalls available: ${#FORCE_REINSTALL_CANDIDATES[@]}"
else
  echo "  Already up to date (hidden; use --force to show/reinstall): ${#UP_TO_DATE_CANDIDATES[@]}"
fi
echo "  Skipped (npm latest unavailable): ${#NPM_QUERY_FAILED_CANDIDATES[@]}"

if [[ ${#SELECTABLE_PACKAGE_INDEXES[@]} -eq 0 ]]; then
  if [[ $FORCE_INSTALL -eq 1 ]]; then
    echo "No packages available to register/install/update/reinstall. Exiting."
  else
    echo "No packages to register/install/update. Use --force to show/reinstall already up-to-date packages."
  fi
  exit 0
fi

SELECTED_PACKAGE_INDEXES=()
if [[ $INSTALL_ALL -eq 1 ]]; then
  SELECTED_PACKAGE_INDEXES=("${SELECTABLE_PACKAGE_INDEXES[@]}")
else
  if [[ ! -t 0 ]]; then
    echo "ERROR: interactive mode requires a TTY. Use --non-interactive or --all for non-interactive usage." >&2
    exit 1
  fi

  if [[ $FORCE_INSTALL -eq 1 ]]; then
    echo "Select package numbers to register/install/update/reinstall (space/comma separated), or type 'all':"
  else
    echo "Select package numbers to register/install/update (space/comma separated), or type 'all':"
  fi
  for display_idx in "${!SELECTABLE_PACKAGE_INDEXES[@]}"; do
    package_index="${SELECTABLE_PACKAGE_INDEXES[$display_idx]}"
    package_name="${PACKAGE_NAMES[$package_index]}"
    printf "  %2d) %-58s [%s] %s\n" "$((display_idx + 1))" "$package_name" "${PACKAGE_KINDS[$package_index]}" "${PACKAGE_STATUS_LABELS[$package_index]}"
  done
  # Readline handles cursor movement and deletion instead of storing escape sequences.
  read -e -r -p "> " selection

  trimmed_selection="${selection//[[:space:]]/}"
  if [[ -z "$trimmed_selection" ]]; then
    echo "No packages selected. Exiting."
    exit 0
  fi

  lower_trimmed_selection="$(printf '%s' "$trimmed_selection" | tr '[:upper:]' '[:lower:]')"
  if [[ "$lower_trimmed_selection" == "all" ]]; then
    SELECTED_PACKAGE_INDEXES=("${SELECTABLE_PACKAGE_INDEXES[@]}")
  else
    # A pasted selection can contain a carriage return on Windows. Remove it
    # before splitting, and avoid regex matching for this simple digit check.
    normalized_selection="${selection//$'\r'/}"
    normalized_selection="${normalized_selection//,/ }"
    for token in $normalized_selection; do
      case "$token" in
        ''|*[!0-9]*)
          printf "ERROR: invalid selection token %q.\n" "$token" >&2
          exit 1
          ;;
      esac
      if (( token < 1 || token > ${#SELECTABLE_PACKAGE_INDEXES[@]} )); then
        echo "ERROR: selection '$token' is out of range." >&2
        exit 1
      fi
      SELECTED_PACKAGE_INDEXES+=("${SELECTABLE_PACKAGE_INDEXES[$((token - 1))]}")
    done
  fi

  if [[ ${#SELECTED_PACKAGE_INDEXES[@]} -eq 0 ]]; then
    echo "No packages selected. Exiting."
    exit 0
  fi
fi

NEWLY_INSTALLED=()
UPDATED_PACKAGES=()
REINSTALLED_PACKAGES=()
REGISTERED_PACKAGES=()
SKIPPED_UP_TO_DATE=()
PREVIEWED_PACKAGES=()
FAILED_PACKAGES=()
FAILED_EXIT_CODES=()
FAILED_INSTALL_LOGS=()

INSTALL_PLAN_RECORDS="$STATUS_CACHE_DIR/install-plan.records"
: > "$INSTALL_PLAN_RECORDS"
INSTALL_PLAN_COUNT=0

for package_index in "${SELECTED_PACKAGE_INDEXES[@]}"; do
  package_name="${PACKAGE_NAMES[$package_index]}"
  repo_version="${PACKAGE_REPO_VERSIONS[$package_index]}"
  target_version="${PACKAGE_NPM_LATEST_VERSIONS[$package_index]}"
  installed_version="${PACKAGE_INSTALLED_VERSIONS[$package_index]}"
  package_configured="${PACKAGE_CONFIGURED[$package_index]}"
  package_kind="${PACKAGE_KINDS[$package_index]}"

  if [[ $FORCE_INSTALL -eq 0 && "$package_configured" == "1" && -n "$installed_version" && "$installed_version" == "$target_version" ]]; then
    echo "Skipping ${package_kind} npm:${package_name} (already installed at latest npm version $installed_version)"
    SKIPPED_UP_TO_DATE+=("${package_name}@${installed_version}")
    continue
  fi

  install_target="npm:${package_name}"
  repo_note=""
  if [[ "$repo_version" != "$target_version" ]]; then
    repo_note=" (repo package.json $repo_version)"
  fi

  result_category=""
  result_entry=""
  action_description=""
  if [[ "$package_configured" != "1" ]]; then
    installed_note=""
    if [[ -n "$installed_version" ]]; then
      installed_note="; files already present at $installed_version"
    fi
    result_category="registered"
    result_entry="${package_name}@${target_version}"
    action_description="registering with Pi at $target_version$installed_note$repo_note"
  elif [[ $FORCE_INSTALL -eq 1 && -n "$installed_version" && "$installed_version" == "$target_version" ]]; then
    result_category="reinstalled"
    result_entry="${package_name}@${target_version}"
    action_description="force reinstall version $target_version$repo_note"
  elif [[ -n "$installed_version" ]]; then
    result_category="updated"
    result_entry="${package_name} (${installed_version} -> ${target_version})"
    action_description="updating $installed_version -> $target_version$repo_note"
  else
    result_category="new"
    result_entry="${package_name}@${target_version}"
    action_description="target version $target_version$repo_note"
  fi

  if [[ $DRY_RUN -eq 1 ]]; then
    printf "[DRY RUN] %-58s pi install %s\n" "$package_name" "$install_target"
    PREVIEWED_PACKAGES+=("$result_entry")
    continue
  fi

  printf '%s\x1f%s\x1f%s\x1f%s\n' \
    "$package_name" \
    "$result_category" \
    "$result_entry" \
    "$action_description" >> "$INSTALL_PLAN_RECORDS"
  INSTALL_PLAN_COUNT=$((INSTALL_PLAN_COUNT + 1))
done

if [[ $DRY_RUN -eq 0 && $INSTALL_PLAN_COUNT -gt 0 ]]; then
  SUMMARY_RECORDS="$STATUS_CACHE_DIR/install-summary.records"
  node "$HELPER_SCRIPT" install \
    "$INSTALL_PLAN_RECORDS" \
    "$STATUS_CACHE_DIR" \
    "$SUMMARY_RECORDS"

  while IFS="$FIELD_SEP" read -r summary_kind summary_field1 summary_field2 summary_field3 _sentinel; do
    case "$summary_kind" in
      registered) REGISTERED_PACKAGES+=("$summary_field1") ;;
      new) NEWLY_INSTALLED+=("$summary_field1") ;;
      updated) UPDATED_PACKAGES+=("$summary_field1") ;;
      reinstalled) REINSTALLED_PACKAGES+=("$summary_field1") ;;
      failed)
        FAILED_PACKAGES+=("$summary_field1")
        FAILED_EXIT_CODES+=("$summary_field2")
        FAILED_INSTALL_LOGS+=("$summary_field3")
        ;;
    esac
  done < "$SUMMARY_RECORDS"
fi

echo
echo "Summary:"
echo "  Registered with Pi: ${#REGISTERED_PACKAGES[@]}"
for entry in ${REGISTERED_PACKAGES[@]+"${REGISTERED_PACKAGES[@]}"}; do
  echo "    - $entry"
done
echo "  Newly installed: ${#NEWLY_INSTALLED[@]}"
for entry in ${NEWLY_INSTALLED[@]+"${NEWLY_INSTALLED[@]}"}; do
  echo "    - $entry"
done
echo "  Updated packages: ${#UPDATED_PACKAGES[@]}"
for entry in ${UPDATED_PACKAGES[@]+"${UPDATED_PACKAGES[@]}"}; do
  echo "    - $entry"
done
echo "  Reinstalled packages: ${#REINSTALLED_PACKAGES[@]}"
for entry in ${REINSTALLED_PACKAGES[@]+"${REINSTALLED_PACKAGES[@]}"}; do
  echo "    - $entry"
done
echo "  Skipped (already up to date): ${#SKIPPED_UP_TO_DATE[@]}"
for entry in ${SKIPPED_UP_TO_DATE[@]+"${SKIPPED_UP_TO_DATE[@]}"}; do
  echo "    - $entry"
done
echo "  Dry-run previews: ${#PREVIEWED_PACKAGES[@]}"
for entry in ${PREVIEWED_PACKAGES[@]+"${PREVIEWED_PACKAGES[@]}"}; do
  echo "    - $entry"
done
echo "  Failed installs: ${#FAILED_PACKAGES[@]}"

if [[ ${#FAILED_PACKAGES[@]} -gt 0 ]]; then
  echo
  echo "Failed package details (last 20 output lines each):"
  for failed_index in "${!FAILED_PACKAGES[@]}"; do
    echo "  - ${FAILED_PACKAGES[$failed_index]} (exit code ${FAILED_EXIT_CODES[$failed_index]})"
    while IFS= read -r output_line; do
      printf "      %s\n" "$output_line"
    done < <(tail -n 20 "${FAILED_INSTALL_LOGS[$failed_index]}")
  done
  echo
  echo "Completed with ${#FAILED_PACKAGES[@]} failed package(s)." >&2
  exit 1
fi

echo "Done."
