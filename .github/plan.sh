# For ci.yml: prints which parts a change touches, and the environment, version and build number of the apps.
set -euo pipefail

# Everything since the last run that passed on this branch, and not only this push: a run may have failed or been replaced.
# Prints nothing and fails when that cannot be told; then all is built.
since() { # $1 commit or branch, $2 acceptable statuses
  gh api "repos/$GITHUB_REPOSITORY/compare/$1...$GITHUB_SHA" |
    jq -r --arg ok "$2" 'if (.status | IN($ok | splits(" "))) and (.files | length) < 300
      then .files[] | .filename, (.previous_filename // empty) else error("no usable comparison") end'
}
changes() {
  case $GITHUB_EVENT_NAME in
    pull_request) gh api --paginate "repos/$GITHUB_REPOSITORY/pulls/$PULL/files" --jq '.[] | .filename, (.previous_filename // empty)' ;;
    push)
      passed=$(gh api -X GET "repos/$GITHUB_REPOSITORY/actions/workflows/ci.yml/runs" -f branch="$GITHUB_REF_NAME" -f status=success -f per_page=1 \
        --jq '.workflow_runs[0].head_sha // empty') || return 1
      if [ -n "$passed" ]; then since "$passed" 'ahead identical'
      elif [ "$GITHUB_REF_NAME" != "$MAIN" ]; then since "$MAIN" 'ahead identical diverged behind'
      else return 1; fi ;;
    *) return 1 ;; # by hand and for a release: everything
  esac
}
files=$(changes) || files=everything

left() { grep -vE "$1" <<< "$files" || true; }
is() { [ -n "$2" ] && echo "$1=true" || echo "$1=false"; }
files=$(left '^$|\.md$|^(docs|\.claude)/|^LICENSE$|^\.git(ignore|attributes)$')
is checks "$files"
files=$(left '^(worker|tests|scripts)/')
is ios "$(left '^modules/[^/]+/android/')"
is android "$(left '^modules/[^/]+/ios/')"

[ "$GITHUB_REF" = "refs/heads/$MAIN" ] && usual=staging || usual=development
echo "environment=${ENVIRONMENT:-$usual}"
echo "version=${VERSION:-$(jq -r .expo.version app.json)}"
# Seconds since 2027: always higher than any build before it, whichever workflow or attempt made that. Android stops at
# 2 100 000 000, which is in 2093.
echo "build=$(($(date +%s) - 1798761600))"
