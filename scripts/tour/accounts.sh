#!/bin/bash
# The throwaway accounts of one tour, on the development server. Usage: accounts.sh make|delete   (always delete: there is room for 50)
cd "$(dirname "$0")/../.."
if [ "$1" = make ]; then
  set -e
  mkdir -p accounts
  node scripts/demo.ts development --json > accounts/demo.json
  # These two are made in the app itself, with the same password.
  for mode in light dark; do jq -c --arg id "$(openssl rand -hex 6)" '.email = "demo-\($id)@example.com"' accounts/demo.json > accounts/new-$mode.json; done
else
  for account in accounts/*.json; do node scripts/demo.ts development --delete < "$account" || echo "$account: not there"; done
fi
