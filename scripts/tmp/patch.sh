# TEMPORARY: lets the app talk to the invented server on the runner.
set -e
sed -i 's#if (/^https:#if (/^https?:#' src/api.ts
grep -q 'https?:' src/api.ts
