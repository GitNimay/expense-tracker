#!/bin/bash
# Puts js/ios into a stored simulator shell and takes the tour, light and dark. Usage: ios.sh <release that holds iphonesimulator.zip>
set -euo pipefail
id=com.personal.expensetracker
export DEVELOPER_DIR=$(ls -d /Applications/Xcode_26*.app | sort -V | tail -1)/Contents/Developer
export PATH="$PATH:$HOME/.maestro/bin" JAVA_HOME="${JAVA_HOME_21_arm64:-${JAVA_HOME_17_arm64:-}}"
mkdir -p out
gh release download "$1" -p iphonesimulator.zip
unzip -q iphonesimulator.zip
app=$(ls -d Payload/*.app)
cp -R js/ios/. "$app/"; mv "$app/main" "$app/main.jsbundle"
codesign -f -s - --preserve-metadata=entitlements,identifier "$app"
(curl -fsSL https://get.maestro.mobile.dev | bash) > /dev/null 2>&1 &
sim=$(xcrun simctl list devices available -j | jq -r '[.devices | to_entries[] | select(.key | contains("iOS-26")) | .value[] | select(.name | startswith("iPhone"))][0].udid')
xcrun simctl bootstatus "$sim" -b > /dev/null
wait || true
xcrun simctl status_bar "$sim" override --time 9:41 --batteryState charged --batteryLevel 100 --wifiBars 3
xcrun simctl install "$sim" "$app"
cd out
for mode in light dark; do
  xcrun simctl ui "$sim" appearance $mode
  xcrun simctl terminate "$sim" $id 2> /dev/null || true
  xcrun simctl launch "$sim" $id > /dev/null
  sleep 4; xcrun simctl io "$sim" screenshot $mode-00-lock.png 2> /dev/null
  maestro --device "$sim" test -e MODE=$mode ../scripts/tour/tour.yaml || { failed=1; xcrun simctl io "$sim" screenshot $mode-fail.png; maestro --device "$sim" hierarchy > $mode-tree.json || true; }
done
find ~/.maestro/tests -name '*.png' -exec cp -n {} . \; 2> /dev/null || true
exit ${failed:-0}
