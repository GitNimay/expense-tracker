# TEMPORARY: lets the app talk to the invented server on the runner.
set -e
sed -i 's#https://expense-tracker.nimesh[^"]*#http://localhost:8787#' environments.json
grep -q 'localhost:8787' environments.json
