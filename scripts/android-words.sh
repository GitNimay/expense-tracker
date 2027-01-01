#!/usr/bin/env bash
# Runs the module's test on the emulator that is connected, fetches the words and compares them. See .github/workflows/android-pdf.yml
set -euo pipefail
id=expo.modules.pdftext.test
adb install -r -t "$(find modules/pdf-text/android/build/outputs/apk/androidTest -name '*.apk' | head -1)"
adb logcat -c
adb shell am instrument -w "$id/androidx.test.runner.AndroidJUnitRunner" | tee result.txt
grep -q '^OK (' result.txt
rm -rf words && mkdir words
adb exec-out run-as "$id" tar -c -C files/words . | tar -x -C words
adb logcat -d -s System.out | grep -F '.pdf: ' || true
# What is read must never end up in the phone's log.
if adb logcat -d | grep -iE 'swiggy|testwala|12,345\.67|TEST1234'; then echo 'The log quotes a statement'; exit 1; fi
node scripts/android-words.ts words
