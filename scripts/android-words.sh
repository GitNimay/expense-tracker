#!/usr/bin/env bash
# Runs the tests of both modules on the emulator that is connected: PDFs are read and compared, and a password makes the key it should.
# See .github/workflows/android-pdf.yml
set -euo pipefail
run() { # module, package
  adb install -r -t "$(find "modules/$1/android/build/outputs/apk/androidTest" -name '*.apk' | head -1)"
  adb shell am instrument -w "$2/androidx.test.runner.AndroidJUnitRunner" | tee result.txt
  grep -q '^OK (' result.txt
}
id=expo.modules.pdftext.test
adb logcat -c
run stretch-key expo.modules.stretchkey.test
run pdf-text "$id"
rm -rf words && mkdir words
adb exec-out run-as "$id" tar -c -C files/words . | tar -x -C words
adb logcat -d -s System.out | grep -E '\.pdf: |rounds: ' || true
# What is read must never end up in the phone's log.
if adb logcat -d | grep -iE 'swiggy|testwala|12,345\.67|TEST1234|correct horse'; then echo 'The log quotes a statement'; exit 1; fi
node scripts/android-words.ts words
