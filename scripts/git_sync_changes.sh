#!/usr/bin/env bash
set -euo pipefail

if [[ "${1:-}" == "-h" || "${1:-}" == "--help" ]]; then
  cat <<'EOF'
Usage:
  ./scripts/git_sync_changes.sh [branch] [commit_message] [base_branch] [remote_url]

Examples:
  # Push Phase 1 audit + campus photos + PDF upload changes to a new branch
  ./scripts/git_sync_changes.sh phase-1-audit-campus-media "feat: add 20 campus visuals, PDF notes upload, and Phase 1 audit"

  # Push directly after Phase 2 edits on its own branch
  ./scripts/git_sync_changes.sh phase-2-security "sec: enforce Firebase ID token verification and tenant-scoped RBAC"

Behavior:
  - Safely re-attaches remote Git history if .git was stripped during export (never overwrites workspace files).
  - Ignores .env*, node_modules, .playwright-cli, and .aistudio.
  - Scans staged diffs for accidental API keys or private keys before committing.
  - Commits only real file diffs and pushes to the requested GitHub branch.
EOF
  exit 0
fi

BRANCH="${1:-phase-1-audit-campus-media}"
COMMIT_MSG="${2:-feat(platform): add 20 university campus visuals, PDF upload, and Phase 1 audit}"
BASE_BRANCH="${3:-main}"
REMOTE_URL="${4:-https://github.com/solomontilahun411/edutech-ethiopia.git}"

TMP_GIT_DIR=""
cleanup() {
  if [[ -n "${TMP_GIT_DIR}" && -d "${TMP_GIT_DIR}" ]]; then
    rm -rf "${TMP_GIT_DIR}"
  fi
}
trap cleanup EXIT

echo "Syncing EduTech Ethiopia workspace changes -> ${REMOTE_URL} (branch: ${BRANCH})"

if [ ! -d ".git" ]; then
  echo "No local .git directory detected (expected after ZIP export). Re-attaching remote Git history safely..."
  TMP_GIT_DIR="$(mktemp -d)"
  git clone --bare --quiet "${REMOTE_URL}" "${TMP_GIT_DIR}/repo.git"
  mv "${TMP_GIT_DIR}/repo.git" ".git"
  git config --bool core.bare false
  git remote set-url origin "${REMOTE_URL}"

  if git show-ref --verify --quiet "refs/heads/${BASE_BRANCH}"; then
    git reset --mixed "refs/heads/${BASE_BRANCH}" >/dev/null
  elif git show-ref --verify --quiet "refs/remotes/origin/${BASE_BRANCH}"; then
    git reset --mixed "refs/remotes/origin/${BASE_BRANCH}" >/dev/null
  fi
else
  if git remote get-url origin >/dev/null 2>&1; then
    git remote set-url origin "${REMOTE_URL}"
  else
    git remote add origin "${REMOTE_URL}"
  fi
  git fetch origin --prune --quiet || true
fi

if git show-ref --verify --quiet "refs/heads/${BRANCH}"; then
  git checkout --quiet "${BRANCH}"
elif git show-ref --verify --quiet "refs/remotes/origin/${BRANCH}"; then
  git checkout --quiet -b "${BRANCH}" "origin/${BRANCH}"
  # Keep workspace files intact; reset index to branch head if needed
else
  if git show-ref --verify --quiet "refs/remotes/origin/${BASE_BRANCH}"; then
    git checkout --quiet -b "${BRANCH}" --no-track "origin/${BASE_BRANCH}" || git checkout --quiet -B "${BRANCH}"
    git reset --mixed "origin/${BASE_BRANCH}" >/dev/null
  else
    git checkout --quiet -b "${BRANCH}"
  fi
fi

# Never stage secrets or local harness artifacts
git add -A
git reset --quiet HEAD -- .env .env.local .env.production .env.development 2>/dev/null || true

if git diff --cached --quiet; then
  echo "No new file changes to commit on branch '${BRANCH}'."
  exit 0
fi

# Pre-commit secret check on staged diffs
if git diff --cached -U0 | grep -E '^\+.*(AIzaSy[0-9A-Za-z_-]{20,}|BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY|GEMINI_API_KEY=["'\'']?[A-Za-z0-9_-]{16,})' >/dev/null; then
  echo "ERROR: Potential secret or API key detected in staged diff. Unstaging and aborting push." >&2
  git reset --quiet HEAD
  exit 1
fi

echo "Files staged for commit:"
git status --short

git commit -m "${COMMIT_MSG}"

echo "Pushing branch '${BRANCH}' to origin..."
git push -u origin "${BRANCH}"

REPO_WEB_URL="${REMOTE_URL%.git}"
echo ""
echo "Done! Branch pushed cleanly:"
echo "  ${REPO_WEB_URL}/compare/${BASE_BRANCH}...${BRANCH}?expand=1"
