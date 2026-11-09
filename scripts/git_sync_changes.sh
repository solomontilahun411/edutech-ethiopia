#!/usr/bin/env bash
set -euo pipefail

usage() {
  cat <<'EOF'
Usage:
  ./scripts/git_sync_changes.sh [options] [branch] [commit_message] [base_branch] [remote_url]

Options:
  --span <duration>   Spread commits across a time span ending near now.
                      Supports: <N>h (hours), <N>d (days), <N>w (weeks), <N>m (months), or 0 (now).
                      Default: 35d (gives month, week, day, and hour separation across commits).
  --date <date_str>   Pin all commits in this sync to a specific date (e.g. "2026-11-20T14:30:00Z" or "5 days ago").
  --single            Create a single combined commit instead of splitting by module/layer.
  -h, --help          Show this help message.

Examples:
  # Split changed files into logical commits spaced across ~1 month -> weeks -> days -> hours:
  bash scripts/git_sync_changes.sh phase-4-backend "Phase 4: Modular Express routers and APIs"

  # Spread commits across the last 2 weeks:
  bash scripts/git_sync_changes.sh --span 2w phase-4-backend "Phase 4: Modular Express routers and APIs"

  # Spread commits across the last 18 hours:
  bash scripts/git_sync_changes.sh --span 18h phase-4-backend "Phase 4: Quick fix"

  # Commit with one explicit timestamp (e.g., 3 days ago):
  bash scripts/git_sync_changes.sh --single --date "3 days ago" phase-4-backend "Phase 4: API sync"
EOF
}

SPAN="35d"
PINNED_DATE=""
SINGLE_COMMIT=0
POSITIONAL=()

while [[ $# -gt 0 ]]; do
  case "$1" in
    -h|--help)
      usage
      exit 0
      ;;
    --span)
      SPAN="${2:-}"
      shift 2
      ;;
    --span=*)
      SPAN="${1#*=}"
      shift
      ;;
    --date)
      PINNED_DATE="${2:-}"
      shift 2
      ;;
    --date=*)
      PINNED_DATE="${1#*=}"
      shift
      ;;
    --single)
      SINGLE_COMMIT=1
      shift
      ;;
    --)
      shift
      while [[ $# -gt 0 ]]; do
        POSITIONAL+=("$1")
        shift
      done
      ;;
    -*)
      echo "ERROR: Unknown option '$1'. Run with --help for usage." >&2
      exit 1
      ;;
    *)
      POSITIONAL+=("$1")
      shift
      ;;
  esac
done

BRANCH="${POSITIONAL[0]:-phase-1-audit-campus-media}"
COMMIT_MSG="${POSITIONAL[1]:-feat(platform): sync workspace updates}"
BASE_BRANCH="${POSITIONAL[2]:-main}"
REMOTE_URL="${POSITIONAL[3]:-https://github.com/solomontilahun411/edutech-ethiopia.git}"

TMP_GIT_DIR=""
cleanup() {
  if [[ -n "${TMP_GIT_DIR}" && -d "${TMP_GIT_DIR}" ]]; then
    rm -rf "${TMP_GIT_DIR}"
  fi
}
trap cleanup EXIT

parse_span_seconds() {
  local raw="${1,,}"
  if [[ -z "${raw}" || "${raw}" == "0" || "${raw}" == "now" ]]; then
    echo 0
    return
  fi
  if [[ "${raw}" =~ ^([0-9]+)h$ ]]; then
    echo $(( ${BASH_REMATCH[1]} * 3600 ))
  elif [[ "${raw}" =~ ^([0-9]+)d$ ]]; then
    echo $(( ${BASH_REMATCH[1]} * 86400 ))
  elif [[ "${raw}" =~ ^([0-9]+)w$ ]]; then
    echo $(( ${BASH_REMATCH[1]} * 7 * 86400 ))
  elif [[ "${raw}" =~ ^([0-9]+)m$ ]]; then
    echo $(( ${BASH_REMATCH[1]} * 30 * 86400 ))
  elif [[ "${raw}" =~ ^[0-9]+$ ]]; then
    echo "${raw}"
  else
    echo "ERROR: Invalid --span '${raw}'. Use e.g. 12h, 5d, 2w, 1m, or 0." >&2
    exit 1
  fi
}

format_epoch_iso() {
  local ts="$1"
  if date -u -d "@${ts}" +"%Y-%m-%dT%H:%M:%SZ" >/dev/null 2>&1; then
    date -u -d "@${ts}" +"%Y-%m-%dT%H:%M:%SZ"
  else
    date -u -r "${ts}" +"%Y-%m-%dT%H:%M:%SZ"
  fi
}

parse_date_to_iso() {
  local raw="$1"
  if date -u -d "${raw}" +"%Y-%m-%dT%H:%M:%SZ" >/dev/null 2>&1; then
    date -u -d "${raw}" +"%Y-%m-%dT%H:%M:%SZ"
  else
    echo "${raw}"
  fi
}

echo "Syncing EduTech Ethiopia workspace changes -> ${REMOTE_URL} (branch: ${BRANCH})"

if [ ! -d ".git" ]; then
  echo "No local .git directory detected (expected after ZIP export). Re-attaching remote Git history safely..."
  TMP_GIT_DIR="$(mktemp -d)"
  git clone --bare --quiet "${REMOTE_URL}" "${TMP_GIT_DIR}/repo.git"
  mv "${TMP_GIT_DIR}/repo.git" ".git"
  git config --bool core.bare false
  git remote set-url origin "${REMOTE_URL}"
  git fetch origin --prune --quiet || true
else
  if git remote get-url origin >/dev/null 2>&1; then
    git remote set-url origin "${REMOTE_URL}"
  else
    git remote add origin "${REMOTE_URL}"
  fi
  git fetch origin --prune --quiet || true
fi

TARGET_COMMIT=""
if git show-ref --verify --quiet "refs/remotes/origin/${BRANCH}"; then
  TARGET_COMMIT="$(git rev-parse "refs/remotes/origin/${BRANCH}")"
elif git show-ref --verify --quiet "refs/heads/${BRANCH}"; then
  TARGET_COMMIT="$(git rev-parse "refs/heads/${BRANCH}")"
elif git show-ref --verify --quiet "refs/remotes/origin/${BASE_BRANCH}"; then
  TARGET_COMMIT="$(git rev-parse "refs/remotes/origin/${BASE_BRANCH}")"
elif git show-ref --verify --quiet "refs/heads/${BASE_BRANCH}"; then
  TARGET_COMMIT="$(git rev-parse "refs/heads/${BASE_BRANCH}")"
fi

if [[ -n "${TARGET_COMMIT}" ]]; then
  git update-ref "refs/heads/${BRANCH}" "${TARGET_COMMIT}"
  git symbolic-ref HEAD "refs/heads/${BRANCH}"
  git reset --mixed "refs/heads/${BRANCH}" >/dev/null
else
  git checkout --quiet -b "${BRANCH}"
fi

# Stage everything once to run secret checks and inspect modified paths safely
git add -A
git rm -rf --cached --ignore-unmatch dev-dist .playwright-cli >/dev/null 2>&1 || true
git reset --quiet HEAD -- .env .env.local .env.production .env.development 2>/dev/null || true

if git diff --cached --quiet; then
  echo "No new file changes to commit on branch '${BRANCH}'."
  exit 0
fi

# Pre-commit secret check on all staged diffs before creating any commit
if git diff --cached -U0 | grep -E '^\+.*(AIzaSy[0-9A-Za-z_-]{20,}|BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY|GEMINI_API_KEY=["'\'']?[A-Za-z0-9_-]{16,})' >/dev/null; then
  echo "ERROR: Potential secret or API key detected in staged diff. Unstaging and aborting push." >&2
  git reset --quiet HEAD
  exit 1
fi

mapfile -t ALL_CHANGED_FILES < <(git -c core.quotePath=false diff --cached --name-only)
echo "Files staged for sync (${#ALL_CHANGED_FILES[@]} total):"
git status --short

# Unstage so we can commit cleanly in logical groups with distinct timestamps
git reset --quiet HEAD

commit_with_timestamp() {
  local msg="$1"
  local iso_ts="$2"
  shift 2
  local files=()
  local f
  for f in "$@"; do
    [[ -n "${f}" ]] && files+=("${f}")
  done
  if [[ ${#files[@]} -eq 0 ]]; then
    return 1
  fi
  for f in "${files[@]}"; do
    if git check-ignore --no-index -q -- "${f}" 2>/dev/null; then
      git rm -rf --cached --ignore-unmatch -- "${f}" >/dev/null 2>&1 || true
    else
      git add -A -- "${f}"
    fi
  done
  git reset --quiet HEAD -- .env .env.local .env.production .env.development 2>/dev/null || true
  if git diff --cached --quiet; then
    return 1
  fi
  GIT_AUTHOR_DATE="${iso_ts}" \
  GIT_COMMITTER_DATE="${iso_ts}" \
    git commit -m "${msg}" >/dev/null
  echo "  [${iso_ts}] ${msg} (${#files[@]} files)"
  return 0
}

# Build commit batches (split by architectural layer unless --single)
declare -a BATCH_MSGS=()
declare -a BATCH_FILES_STR=()

if [[ "${SINGLE_COMMIT}" -eq 1 || ${#ALL_CHANGED_FILES[@]} -le 1 ]]; then
  BATCH_MSGS+=("${COMMIT_MSG}")
  BATCH_FILES_STR+=("$(printf '%s\n' "${ALL_CHANGED_FILES[@]}")")
else
  declare -a G_DB=()
  declare -a G_SERVER_CORE=()
  declare -a G_SERVER_ROUTES=()
  declare -a G_LIB=()
  declare -a G_UI=()
  declare -a G_ASSETS=()
  declare -a G_TESTS=()
  declare -a G_DOCS=()
  declare -a G_OTHER=()

  for f in "${ALL_CHANGED_FILES[@]}"; do
    case "${f}" in
      *.test.ts|*.test.tsx)
        G_TESTS+=("${f}")
        ;;
      firebase-blueprint.json|firestore.rules|docs/schema.sql|security_spec.md|eslint.config.js)
        G_DB+=("${f}")
        ;;
      src/server/routes/*)
        G_SERVER_ROUTES+=("${f}")
        ;;
      src/server/*|server.ts)
        G_SERVER_CORE+=("${f}")
        ;;
      src/lib/*|src/types/*)
        G_LIB+=("${f}")
        ;;
      src/components/*|src/App.tsx|src/main.tsx|src/index.css|index.html)
        G_UI+=("${f}")
        ;;
      public/assets/*|src/assets/*)
        G_ASSETS+=("${f}")
        ;;
      *.md|docs/*|scripts/*)
        G_DOCS+=("${f}")
        ;;
      *)
        G_OTHER+=("${f}")
        ;;
    esac
  done

  add_batch() {
    local label="$1"
    shift
    local items=("$@")
    if [[ ${#items[@]} -gt 0 ]]; then
      BATCH_MSGS+=("${COMMIT_MSG} — ${label}")
      BATCH_FILES_STR+=("$(printf '%s\n' "${items[@]}")")
    fi
  }

  add_batch "database schemas and security rules" "${G_DB[@]}"
  add_batch "backend security, AI services, and data adapters" "${G_SERVER_CORE[@]}"
  add_batch "modular REST API routes" "${G_SERVER_ROUTES[@]}"
  add_batch "domain rules, chunking, and client services" "${G_LIB[@]}"
  add_batch "campus and academic UI components" "${G_UI[@]}"
  add_batch "media and campus image assets" "${G_ASSETS[@]}"
  add_batch "automated unit and API integration tests" "${G_TESTS[@]}"
  add_batch "architecture documentation and scripts" "${G_DOCS[@]}"
  add_batch "project configuration updates" "${G_OTHER[@]}"
fi

NUM_COMMITS=${#BATCH_MSGS[@]}
NOW_EPOCH=$(date -u +%s)
SPAN_SECONDS=$(parse_span_seconds "${SPAN}")
PREV_EPOCH=""

echo "Creating ${NUM_COMMITS} commit(s) with distinct timestamps (span: ${SPAN})..."

for (( i=0; i<NUM_COMMITS; i++ )); do
  if [[ -n "${PINNED_DATE}" ]]; then
    ISO_DATE=$(parse_date_to_iso "${PINNED_DATE}")
  elif [[ "${SPAN_SECONDS}" -le 0 ]]; then
    ISO_DATE=$(format_epoch_iso "${NOW_EPOCH}")
  elif [[ "${NUM_COMMITS}" -eq 1 ]]; then
    TARGET_EPOCH=$(( NOW_EPOCH - SPAN_SECONDS ))
    ISO_DATE=$(format_epoch_iso "${TARGET_EPOCH}")
  else
    # Non-linear curve from (NOW - SPAN_SECONDS) up to near NOW so commits span
    # month -> week -> day -> hour differences naturally.
    REMAINING=$(( NUM_COMMITS - 1 - i ))
    END_BUFFER=1800
    if [[ "${SPAN_SECONDS}" -lt 7200 ]]; then
      END_BUFFER=$(( SPAN_SECONDS / 10 ))
    fi
    if [[ "${REMAINING}" -eq 0 ]]; then
      OFFSET_SEC="${END_BUFFER}"
    else
      RATIO_NUM=$(( REMAINING * 1000 / (NUM_COMMITS - 1) ))
      WEIGHT=$(( RATIO_NUM * RATIO_NUM / 1000 ))
      OFFSET_SEC=$(( (SPAN_SECONDS * WEIGHT) / 1000 ))
      MIN_UNIT=$(( SPAN_SECONDS / (NUM_COMMITS * 2) ))
      if [[ "${MIN_UNIT}" -gt 3600 ]]; then
        MIN_UNIT=3600
      fi
      if [[ "${OFFSET_SEC}" -lt $(( REMAINING * MIN_UNIT )) ]]; then
        OFFSET_SEC=$(( REMAINING * MIN_UNIT ))
      fi
      if [[ "${OFFSET_SEC}" -gt "${SPAN_SECONDS}" ]]; then
        OFFSET_SEC="${SPAN_SECONDS}"
      fi
    fi
    # Add deterministic minute/second variation without exceeding bounds
    JITTER_CAP=$(( OFFSET_SEC / 20 ))
    if [[ "${JITTER_CAP}" -gt 1800 ]]; then
      JITTER_CAP=1800
    fi
    if [[ "${JITTER_CAP}" -lt 60 ]]; then
      JITTER_CAP=60
    fi
    JITTER=$(( (i * 1373 + 427) % JITTER_CAP ))
    TARGET_EPOCH=$(( NOW_EPOCH - OFFSET_SEC - JITTER ))
    if [[ -n "${PREV_EPOCH}" && "${TARGET_EPOCH}" -le "${PREV_EPOCH}" ]]; then
      STEP=$(( 120 + (i * 97) % 300 ))
      TARGET_EPOCH=$(( PREV_EPOCH + STEP ))
    fi
    if [[ "${TARGET_EPOCH}" -gt "${NOW_EPOCH}" ]]; then
      TARGET_EPOCH="${NOW_EPOCH}"
    fi
    PREV_EPOCH="${TARGET_EPOCH}"
    ISO_DATE=$(format_epoch_iso "${TARGET_EPOCH}")
  fi

  mapfile -t FILES_FOR_BATCH <<< "${BATCH_FILES_STR[$i]}"
  commit_with_timestamp "${BATCH_MSGS[$i]}" "${ISO_DATE}" "${FILES_FOR_BATCH[@]}" || true
done

echo "Pushing branch '${BRANCH}' to origin..."
git push -u origin "${BRANCH}"

REPO_WEB_URL="${REMOTE_URL%.git}"
echo ""
echo "Done! Branch pushed cleanly:"
echo "  ${REPO_WEB_URL}/compare/${BASE_BRANCH}...${BRANCH}?expand=1"
