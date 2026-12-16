#!/usr/bin/env bash
set -euo pipefail
test "$GITHUB_REPOSITORY" = kev1n77/BitFun
test "$GITHUB_REPOSITORY_ID" = 1154081790
case "$VERSION" in
  2.0.0-beta.5) channel=channel-test-beta-bridge; previous='' ;;
  2.0.0-beta.6) channel=channel-test-beta-bridge; previous=2.0.0-beta.5 ;;
  1.0.13) channel=channel-test-v1; previous='' ;;
  2.0.0-preview) channel=channel-v2-preview; previous=2.0.0-beta.6 ;;
  *) exit 1 ;;
esac
base="https://github.com/$GITHUB_REPOSITORY/releases/download"
check() {
  for try in {1..25}; do
    if curl -fsSL --max-time 25 "$base/$1/latest-v1.json" -o readback.json &&
       cmp -s "$2" readback.json; then return 0; fi
    sleep 5
  done
  return 1
}
publish_channel() {
  local feed=$1 expected=$2
  if gh release view "$feed" --json isPrerelease,isDraft > channel.json; then
    jq -e '.isPrerelease and (.isDraft|not)' channel.json
    gh release download "$feed" -p latest-v1.json -O before.json --clobber
    if cmp -s rehearsal-files/latest-v1.json before.json; then check "$feed" rehearsal-files/latest-v1.json; return; fi
    jq -e --arg expected "$expected" '.version==$expected' before.json
    gh release upload "$feed" rehearsal-files/latest-v1.json --clobber
  else
    test -z "$expected"
    gh release create "$feed" --target "$SOURCE" --prerelease --latest=false \
      --title "Desktop upgrade test · $feed" --notes 'Fork-only test feed. Install the matching test packages.' rehearsal-files/latest-v1.json
  fi
  check "$feed" rehearsal-files/latest-v1.json
}
tag=v$VERSION
test "$(gh api "repos/$GITHUB_REPOSITORY/git/ref/tags/$tag" --jq .object.sha)" = "$SOURCE"
if gh release view "$tag" --json isDraft,isPrerelease > existing.json; then
  jq -e '.isDraft and .isPrerelease' existing.json
else
  gh release create "$tag" --verify-tag --target "$SOURCE" --draft --prerelease --latest=false \
    --title "OpenBitFun $VERSION · Desktop upgrade test" \
    --notes "Fork-only desktop migration test from $SOURCE. macOS Apple Silicon (ad hoc), Windows x64 (no Authenticode), Ubuntu 24.04 x64. Minisign signed using the fork test key. Use an isolated test profile. Start from 2.0.0-beta.5 or 1.0.13. The Windows from-v1 file is for the 1.x updater only."
fi
gh release upload "$tag" rehearsal-files/* --clobber
gh release view "$tag" --json assets > published.json
python3 - <<'PY'
import json,hashlib,pathlib
files={a['name']:a['digest'] for a in json.load(open('published.json'))['assets']}
assert set(files)=={p.name for p in pathlib.Path('rehearsal-files').iterdir()}
for name,digest in files.items():
 with open('rehearsal-files/'+name,'rb') as f: assert digest=='sha256:'+hashlib.file_digest(f,'sha256').hexdigest(),name
PY
gh release edit "$tag" --draft=false --prerelease --latest=false
test "$(gh api "repos/$GITHUB_REPOSITORY/git/ref/tags/$tag" --jq .object.sha)" = "$SOURCE"
check "$tag" rehearsal-files/latest-v1.json
for name in rehearsal-files/*; do
  curl --retry 5 --retry-all-errors --max-time 40 -fsSIL "$base/$tag/${name##*/}" >/dev/null
done
if [[ "$VERSION" == 2.0.0-beta.6 ]]; then publish_channel channel-v2-preview ''; fi
if [[ "$VERSION" == 2.0.0-preview ]]; then
  gh release download v2.0.0-beta.6 -p latest-v1.json -O bridge.json
  check channel-test-beta-bridge bridge.json
fi
publish_channel "$channel" "$previous"
if [[ "$VERSION" == 2.0.0-preview ]]; then
  publish_channel channel-test-v1 1.0.13
  check channel-test-beta-bridge bridge.json
fi
