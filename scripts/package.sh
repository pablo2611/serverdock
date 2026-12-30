#!/usr/bin/env bash
# Builds the downloads for a release into release/: the last commit with the interface
# already built, and the demo. Usage: scripts/package.sh 0.9.0
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
version=${1:?usage: scripts/package.sh VERSION}
name=serverdock-$version
[[ -z $(git status --porcelain) ]] || { echo "Commit your changes first" >&2; exit 1; }

(cd frontend && npm ci --no-fund --no-audit && npm run build && npm run build:demo) >/dev/null
rm -rf release
mkdir release

# git archive writes no local user names and keeps file modes and line endings.
built=()
while IFS= read -r file; do
  built+=("--prefix=$name/$(dirname "$file")/" "--add-file=$file")
done < <(find frontend/dist -type f)
git -c core.autocrlf=false -c core.eol=lf archive --format=tar.gz -o "release/$name.tar.gz" "${built[@]}" "--prefix=$name/" HEAD

cp frontend/dist-demo/serverdock-demo.html release/
(cd release && sha256sum -- * > SHA256SUMS)
ls -l release
