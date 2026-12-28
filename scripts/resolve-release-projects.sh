#!/usr/bin/env bash
set -euo pipefail

projects=(web note authorization billing document search-worker ai)
inputs=(INPUT_RELEASE_WEB INPUT_RELEASE_NOTE INPUT_RELEASE_AUTHORIZATION INPUT_RELEASE_BILLING INPUT_RELEASE_DOC INPUT_RELEASE_SW INPUT_RELEASE_AI)
selected=()

case "${EVENT_NAME:-workflow_dispatch}" in
workflow_dispatch)
  for input in INPUT_RELEASE_ALL "${inputs[@]}"; do
    case "${!input:-false}" in
    true | false | '') ;;
    *)
      echo "Invalid boolean for $input: ${!input}" >&2
      exit 1
      ;;
    esac
  done

  case "${RELEASE_CONTAINER_TYPE:-development}" in
  development) version_prefix=dev- ;;
  production) version_prefix= ;;
  *)
    echo "Unsupported container release type: $RELEASE_CONTAINER_TYPE" >&2
    exit 1
    ;;
  esac

  for i in "${!projects[@]}"; do
    input="${inputs[$i]}"
    if [[ "${INPUT_RELEASE_ALL:-false}" != true && "${!input:-false}" != true ]]; then
      continue
    fi

    project="${projects[$i]}"
    tags="$(git tag --merged HEAD --sort=-version:refname --list "$project@${version_prefix}[0-9]*")"
    last_tag="${tags%%$'\n'*}"
    if [[ -n "$last_tag" ]]; then
      affected="$(pnpm exec nx show projects --affected --with-target docker:build --base="refs/tags/$last_tag" --head=HEAD --json)"
      is_affected="$(jq --arg project "$project" 'index($project) != null' <<<"$affected")"
      if [[ "$is_affected" == false ]]; then
        echo "Skipping $project: not affected since $last_tag" >&2
        continue
      fi
    fi
    selected+=("$project")
  done
  ;;
push)
  # Dormant until SHOULD_RELEASE explicitly enables pushes to main.
  affected="$(pnpm exec nx show projects --affected --with-target docker:build --json)"
  for project in "${projects[@]}"; do
    if jq -e --arg project "$project" 'index($project) != null' <<<"$affected" >/dev/null; then
      selected+=("$project")
    fi
  done
  ;;
*)
  echo "Unsupported release event: $EVENT_NAME" >&2
  exit 1
  ;;
esac

IFS=,
echo "${selected[*]}"
