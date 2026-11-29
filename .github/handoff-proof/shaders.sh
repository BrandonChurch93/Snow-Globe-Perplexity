# Lists what the shader compiler of this machine writes about every program of the film, on one head of the repo:
# the head named in other-head.txt beside this file, or this push's own head when that file names none.
# The head is cloned and built in a folder of this machine. Nothing is changed in it and nothing is pushed.
HELP="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
. "$HELP/proof.sh"
ROOT="${PROOF_ROOT:-$RUNNER_TEMP_HERE/render proof}"
mkdir -p "$ROOT"
cd "$ROOT" || exit 0
OTHER="$(grep -v '^#' "$HELP/other-head.txt" 2> /dev/null | tr -d '\r' | grep '[^[:space:]]' | head -1)"
BRANCH="$(echo "$OTHER" | awk '{print $1}')"
SHA="$(echo "$OTHER" | awk '{print $2}')"
if [ -z "$BRANCH" ] || [ -z "$SHA" ]; then
  BRANCH="$PROOF_BRANCH"
  SHA="$GITHUB_SHA"
  note "other-head.txt names no head: the shaders of this push are listed"
fi
# The branch and the commit go into lines that proof.sh runs through eval. So a branch is taken only as a plain branch
# name (the same check as guide-lines.mjs makes of the proof's branch) and a commit only as 40 hex characters.
# Anything else is refused here in words, before a line is run, and both are quoted in the lines all the same.
# Git takes a commit in capital letters as the same commit, so one written that way is taken, in small letters:
# what is refused below as "not 40 hex characters" is then never a commit that Git would have found.
SHA="$(printf '%s' "$SHA" | tr 'ABCDEF' 'abcdef')"
PLAIN_BRANCH='^[A-Za-z0-9_][A-Za-z0-9_./-]*$'
FULL_SHA='^[0-9a-f]{40}$'
if ! [[ "$BRANCH" =~ $PLAIN_BRANCH ]]; then
  note "PROBLEM: the branch whose shaders were to be listed is not a plain branch name (letters, digits, and _ . / - after the first character). Nothing was cloned and no line was run."
  exit 0
fi
if ! [[ "$SHA" =~ $FULL_SHA ]]; then
  note "PROBLEM: the commit whose shaders were to be listed is not 40 hex characters. Nothing was cloned and no line was run."
  exit 0
fi
note "the head whose shaders are listed: branch $BRANCH, commit $SHA"
line clone 0 "git clone --filter=blob:none --single-branch --branch '$BRANCH' https://github.com/BrandonChurch93/Snow-Globe-Perplexity.git shaders"
line cd 0 'cd shaders'
pwd > "$PROOF_OUT/clone-path-shaders.txt"
line checkout 0 "git checkout --quiet --detach '$SHA'"
note "clone head: $(git rev-parse HEAD)"
note "engine hash of this head: $(node "$HELP/engine-hash.mjs" .)"
line install 0 'npm ci --no-audit --no-fund'
line build 0 'npm run build'
export SHADERS_BRANCH="$BRANCH"
[ -n "${PROOF_LOCAL_ARGS:-}" ] && export SHOWCASE_LOCAL_ARGS="$PROOF_LOCAL_ARGS"
# The folders are named by their variables, inside double quotes: the line that proof.sh runs through eval holds the
# names, and the shell puts each folder in as one word. So no sign in a folder's own name (a dollar, a quote, a
# space) is ever read as a part of the line.
line shader-list 0 'node "$HELP/shader-warnings.mjs" . "$PROOF_OUT/shader-list" "$HELP/../../tools/lib"' 'programs linked by the page'
note "git status of that clone after the list: $(git status --short | tr '\n' '|')"
note "the flow ran to its end"
exit 0
