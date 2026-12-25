#!/usr/bin/env bash
set -euo pipefail

if [[ $# != 2 ]]; then
  echo 'Usage: push-deploy-tags.sh <head-sha> <comma-list>' >&2
  exit 1
fi
if [[ "${GITHUB_EVENT_NAME:-}" != workflow_dispatch || "${GITHUB_REF:-}" != refs/heads/main ]]; then
  echo 'Deployment pushes are only allowed for manual releases on main' >&2
  exit 1
fi
head="$(git rev-parse --verify --end-of-options "$1^{commit}")"
if [[ "$(git rev-parse HEAD)" != "$head" ]]; then
  echo 'Release HEAD changed; refusing to push deployment tags' >&2
  exit 1
fi
[[ -n "$2" ]] || exit 0
git diff --cached --exit-code >/dev/null
if [[ "$2" == ,* || "$2" == *, || "$2" == *,,* ]]; then
  echo 'Invalid release project list' >&2
  exit 1
fi
IFS=, read -r -a projects <<<"$2"
: "${RELEASE_TAGS_FILE:?Set RELEASE_TAGS_FILE to the manifest from bump-deploy-tags.sh}"
mapfile -t tags <"$RELEASE_TAGS_FILE"
if [[ "${#tags[@]}" != "${#projects[@]}" ]]; then
  echo 'Release tag manifest does not match selected projects' >&2
  exit 1
fi
tag_refspecs=()
files=()
for i in "${!projects[@]}"; do
  project="${projects[$i]}"
  case "$project" in
  web | note | authorization | billing | document | search-worker | ai) ;;
  *)
    echo "Unknown release project: $project" >&2
    exit 1
    ;;
  esac
  tag="${tags[$i]}"
  git check-ref-format "refs/tags/$tag"
  if [[ "$tag" != "$project@"* || "$(git rev-parse --verify "refs/tags/$tag^{commit}")" != "$head" ]]; then
    echo "Invalid release tag manifest entry for $project: $tag" >&2
    exit 1
  fi
  tag_refspecs+=("refs/tags/$tag:refs/tags/$tag")
  file="deploy/k8s/clusters/homelab/apps/$project/values.yaml"
  [[ -f "$file" ]] || continue
  if ! git diff --quiet -- "$file"; then
    files+=("$file")
  fi
done
if [[ "${#files[@]}" == 0 ]]; then
  echo 'No deployment tag changes to commit'
else
  git add -- "${files[@]}"
  summary="$(
    IFS=,
    echo "${tags[*]}"
  )"
  git commit -m "chore(deploy): release $summary"
fi
sync_with_origin() {
  git fetch origin refs/heads/main
  local remote_head
  remote_head="$(git rev-parse FETCH_HEAD)"
  if [[ "$remote_head" == "$(git rev-parse HEAD)" ]]; then
    return
  fi
  if ((${#files[@]})) &&
    git diff --name-only "$head..$remote_head" -- "${files[@]}" | grep -q .; then
    echo 'origin/main touched the deployment values being released; rerun from latest main' >&2
    exit 1
  fi
  echo "origin/main advanced during release; rebasing deployment commit onto $remote_head"
  git rebase "$remote_head"
}

sync_with_origin
if ! git -c push.followTags=false push --atomic origin HEAD:refs/heads/main "${tag_refspecs[@]}"; then
  echo 'Push raced with a new main commit; re-syncing and retrying' >&2
  sync_with_origin
  git -c push.followTags=false push --atomic origin HEAD:refs/heads/main "${tag_refspecs[@]}"
fi
for tag in "${tags[@]}"; do
  gh release create "$tag" --verify-tag --title "$tag" --generate-notes
done
