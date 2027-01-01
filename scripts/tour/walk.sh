#!/bin/bash
# Runs the flow. Usage: walk.sh light|dark <app id> [options of maestro]   from the folder that gets the pictures
mode=$1; app=$2; shift 2
maestro "$@" test -e MODE="$mode" -e APP="$app" -e EMAIL="$(jq -r .email ../accounts/demo.json)" -e PASSWORD="$(jq -r .password ../accounts/demo.json)" \
  -e NEW_EMAIL="$(jq -r .email "../accounts/new-$mode.json")" ../scripts/tour/tour.yaml || { failed=1; maestro "$@" hierarchy > "$mode-tree.json" || true; }
find ~/.maestro/tests -name '*.png' -exec cp -n {} . \; 2> /dev/null
exit ${failed:-0}
