#!/bin/bash
# Puts js/android into shell.apk, starts an emulator and takes the tour. Usage: android.sh light|dark
set -euo pipefail
mode=$1; root=$PWD; id=com.personal.expensetracker
tools=$ANDROID_HOME/build-tools/$(ls "$ANDROID_HOME/build-tools" | sort -V | tail -1)
export PATH="$ANDROID_HOME/emulator:$ANDROID_HOME/platform-tools:$ANDROID_HOME/cmdline-tools/latest/bin:$HOME/.maestro/bin:$PATH"
mkdir -p out swap/assets

cp js/android/main swap/assets/index.android.bundle
(cd swap && zip -q0 ../shell.apk assets/index.android.bundle)
"$tools/zipalign" -f -p 4 shell.apk app.apk
[ -f debug.keystore ] || keytool -genkeypair -keystore debug.keystore -storepass android -keypass android -alias debug -keyalg RSA -validity 1000 -dname CN=Debug 2> /dev/null
"$tools/apksigner" sign --ks debug.keystore --ks-pass pass:android app.apk

sudo chmod 666 /dev/kvm
image='system-images;android-36;google_apis;x86_64'
(curl -fsSL https://get.maestro.mobile.dev | bash) > /dev/null 2>&1 &
yes | sdkmanager --install "$image" emulator platform-tools > /dev/null || true
echo no | avdmanager create avd -n tour -k "$image" -d pixel_8 > /dev/null
emulator -avd tour -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader_indirect -memory 4096 > out/emulator.log 2>&1 &
timeout 300 adb wait-for-device shell 'while [ -z "$(getprop sys.boot_completed)" ]; do sleep 1; done'
wait %1 || true

# As wide and as tall, in points, as the iPhone it is compared with.
adb shell wm size 1080x2349; adb shell wm density 430
adb shell cmd overlay enable com.android.internal.systemui.navbar.gestural || true
adb shell cmd uimode night "$([ "$mode" = dark ] && echo yes || echo no)"
adb shell settings put secure show_ime_with_hard_keyboard 1
adb shell settings put global sysui_demo_allowed 1
for extra in 'clock -e hhmm 0941' 'battery -e level 100 -e plugged false' 'network -e wifi show -e level 4 -e mobile hide' 'notifications -e visible false'; do adb shell am broadcast -a com.android.systemui.demo -e command $extra > /dev/null; done

adb install -r app.apk
adb logcat -c
adb shell monkey -p $id -c android.intent.category.LAUNCHER 1 > /dev/null 2>&1
sleep 5; adb exec-out screencap -p > "out/$mode-00-lock.png"
cd out
maestro test -e MODE="$mode" ../scripts/tour/tour.yaml || { failed=1; adb exec-out screencap -p > "$mode-fail.png"; maestro hierarchy > tree.json || true; }
adb logcat -d | grep -E "ReactNative|AndroidRuntime|FATAL|$id" | tail -300 > "$mode.log" || true
find ~/.maestro/tests -name '*.png' -exec cp -n {} . \; 2> /dev/null || true
exit ${failed:-0}
