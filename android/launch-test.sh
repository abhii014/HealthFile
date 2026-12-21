#!/usr/bin/env bash
# Only used on a new, disposable GitHub Actions emulator without any signed-in account.
set -eu
test "$GITHUB_ACTIONS" = true
export ANDROID_SERIAL=emulator-5554
pkg=app.vercel.gethealthfile.trial
if ! timeout 160 adb wait-for-device || ! timeout 150 adb shell 'until [ "$(getprop sys.boot_completed)" = 1 ]; do sleep 2; done'; then
  tail -30 "$RUNNER_TEMP/emulator.log"
  exit 1
fi
adb shell input keyevent KEYCODE_WAKEUP
adb shell wm dismiss-keyguard
adb shell cmd package resolve-activity --brief -a android.intent.action.VIEW -d https://gethealthfile.vercel.app/
adb shell pm list packages | grep -Ei 'browser|chrome|webview' || true
adb install "$1"
adb logcat -c
for run in first second; do
  adb shell am start -W -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -f 0x10200000 -n "$pkg/.MainActivity"
  sleep 10
  state=$(adb shell dumpsys activity activities | grep -m 1 'mResumedActivity\|topResumedActivity' || true)
  echo "Resumed $run: $state"
  adb logcat -d -s AndroidRuntime:E TWALauncherActivity TwaLauncher TWAProviderPicker | tail -45
  adb logcat -d -s ActivityTaskManager:I | grep -E 'START u0|Force finishing' | tail -12 || true
  if [ -n "$state" ]; then
    if adb logcat -d -b crash | grep -q "$pkg"; then exit 1; fi
    echo "$state" | grep -Ei 'chrom(e|ium)|browser|firefox|CustomTab|WebappActivity'
    adb logcat -d -s ActivityTaskManager:I | grep -iE "START u0 .*com.android.chrome|START u0 .*CustomTab" | tail -3
  else
    exit 1
  fi
  adb shell input keyevent KEYCODE_HOME
  sleep 1
done
