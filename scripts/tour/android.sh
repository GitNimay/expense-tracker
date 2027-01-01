#!/bin/bash
# Starts an emulator as large as the iPhone it is compared with and takes the tour with app.apk. Usage: android.sh light|dark
set -euo pipefail
mode=$1
tools=$ANDROID_HOME/build-tools/$(ls "$ANDROID_HOME/build-tools" | sort -V | tail -1)
id=$("$tools/aapt2" dump packagename app.apk)
export PATH="$ANDROID_HOME/emulator:$ANDROID_HOME/platform-tools:$ANDROID_HOME/cmdline-tools/latest/bin:$HOME/.maestro/bin:$PATH"
export ANDROID_AVD_HOME=$HOME/.android/avd # left alone, avdmanager and the emulator look in different places
mkdir -p out "$ANDROID_AVD_HOME"

sudo chmod 666 /dev/kvm
image='system-images;android-36;google_apis;x86_64'
(curl -fsSL https://get.maestro.mobile.dev | bash) > /dev/null 2>&1 &
yes | sdkmanager --install "$image" emulator platform-tools > /dev/null || true
echo no | avdmanager create avd -n tour -k "$image" -d pixel_8 > /dev/null
emulator -avd tour -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader_indirect -memory 4096 > out/emulator.log 2>&1 &
timeout 300 adb wait-for-device shell 'while [ -z "$(getprop sys.boot_completed)" ]; do sleep 1; done'
wait %1 || true

adb shell wm size 1080x2349; adb shell wm density 430 # 402 x 874 points
adb shell cmd overlay enable com.android.internal.systemui.navbar.gestural || true
adb shell cmd uimode night "$([ "$mode" = dark ] && echo yes || echo no)"
adb shell settings put secure show_ime_with_hard_keyboard 1
adb shell settings put system screen_off_timeout 1800000
adb shell settings put global sysui_demo_allowed 1
for extra in 'clock -e hhmm 0941' 'battery -e level 100 -e plugged false' 'network -e wifi show -e level 4 -e mobile hide' 'notifications -e visible false'; do adb shell am broadcast -a com.android.systemui.demo -e command $extra > /dev/null; done
adb push tests/fixtures/hdfc.pdf /sdcard/Download/hdfc.pdf > /dev/null
adb shell content call --uri content://media --method scan_volume --arg external_primary > /dev/null

adb install -r app.apk
adb shell locksettings set-pin 1234
adb logcat -G 16M; adb logcat -c
adb logcat > "$mode-all.log" & # from here on: Maestro empties the phone's own log, and with it why the app closed
adb shell am start -W -n "$id/.MainActivity"
# The system asks for the PIN in a window of its own. Typed any earlier it would go to whatever is in front.
front() { adb shell dumpsys window | grep -m1 mCurrentFocus || true; }
for _ in $(seq 60); do front | grep -qiE 'biometric|credential|confirmlock' && break; sleep 1; done
front; sleep 2
adb exec-out screencap -p > "out/$mode-00-a-lock.png"
# A slow emulator loses what is typed before its keyboard is up.
for _ in 1 2 3 4 5; do
  front | grep -qF "$id" && break
  adb shell input text 1234; adb shell input keyevent 66; sleep 8
done
front; adb exec-out screencap -p > "out/$mode-00-a2-unlocked.png"
cd out
../scripts/tour/walk.sh "$mode" "$id" || { failed=1; adb exec-out screencap -p > "$mode-fail.png"; }
grep -E "ReactNative|AndroidRuntime|FATAL| DEBUG |$id" "../$mode-all.log" | grep -v SoLoader | head -2000 > "$mode.log" || true
exit ${failed:-0}
