#!/bin/bash
# Takes the tour in a simulator, light and dark, with the .ipa for it that ios.yml makes. Usage: ios.sh
set -euo pipefail
export DEVELOPER_DIR=$(ls -d /Applications/Xcode_26*.app | sort -V | tail -1)/Contents/Developer
export PATH="$PATH:$HOME/.maestro/bin" JAVA_HOME="${JAVA_HOME_21_arm64:-${JAVA_HOME_17_arm64:-}}"
mkdir -p out
unzip -q ./*.ipa
app=$(ls -d Payload/*.app)
id=$(plutil -extract CFBundleIdentifier raw "$app/Info.plist")
codesign -f -s - --preserve-metadata=entitlements "$app"
(curl -fsSL https://get.maestro.mobile.dev | bash) > /dev/null 2>&1 &
sim=$(xcrun simctl list devices available -j | jq -r '[.devices | to_entries[] | select(.key | contains("iOS-26")) | .value[] | select(.name | startswith("iPhone"))][0].udid')
xcrun simctl bootstatus "$sim" -b > /dev/null
wait || true
xcrun simctl status_bar "$sim" override --time 9:41 --batteryState charged --batteryLevel 100 --wifiBars 3
files=$(xcrun simctl get_app_container "$sim" com.apple.DocumentsApp groups | awk -F'\t' '/FileProvider.LocalStorage/ { print $2 }')
[ -z "$files" ] || { mkdir -p "$files/File Provider Storage"; cp tests/fixtures/hdfc.pdf "$files/File Provider Storage/"; }
xcrun simctl spawn "$sim" notifyutil -s com.apple.BiometricKit.enrollmentChanged 1
xcrun simctl spawn "$sim" notifyutil -p com.apple.BiometricKit.enrollmentChanged
cd out
for mode in light dark; do
  xcrun simctl ui "$sim" appearance $mode
  xcrun simctl uninstall "$sim" "$id"; xcrun simctl keychain "$sim" reset
  xcrun simctl install "$sim" "../$app"
  xcrun simctl launch "$sim" "$id" > /dev/null
  sleep 6; xcrun simctl io "$sim" screenshot $mode-00-a-lock.png 2> /dev/null
  # The right face, whenever it is asked for.
  while sleep 3; do xcrun simctl spawn "$sim" notifyutil -p com.apple.BiometricKit_Sim.pearl.match; done & face=$!
  ../scripts/tour/walk.sh $mode "$id" --device "$sim" || { failed=1; xcrun simctl io "$sim" screenshot $mode-fail.png; }
  kill $face
done
exit ${failed:-0}
