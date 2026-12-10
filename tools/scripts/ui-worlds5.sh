#!/usr/bin/env bash
# 0.4.1: the five new worlds (covers and level maps), after onboarding.
set -u
mkdir -p shots
adb install -r apk/*.apk
PKG=$(adb shell pm list packages | tr -d '\r' | sed 's/package://' | grep -i haaluf | head -1)
SIZE=$(adb shell wm size | tr -d '\r' | awk '{print $NF}')
W=${SIZE%x*}; H=${SIZE#*x}
echo "package: $PKG size: ${W}x${H}"
tap() { adb shell input tap $(( $1 * W / 1080 )) $(( $2 * H / 2400 )); }
swipe() { adb shell input swipe $(( $1 * W / 1080 )) $(( $2 * H / 2400 )) $(( $3 * W / 1080 )) $(( $4 * H / 2400 )) 600; }
shot() { adb exec-out screencap -p > "shots/$1.png"; echo "shot $1"; }
go() { adb shell "am start -W -a android.intent.action.VIEW -d 'footballmillionaire://$1' $PKG" >/dev/null; sleep 8; }
back() { adb shell input keyevent KEYCODE_BACK; sleep 3; }
sleep 60
adb shell monkey -p "$PKG" -c android.intent.category.LAUNCHER 1 >/dev/null
sleep 50
adb shell am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS >/dev/null 2>&1
shot 00_age
swipe 540 1500 540 1180; sleep 3
tap 540 2200; sleep 4; shot 01_after_age
tap 540 2200; sleep 4; shot 02_nick
# the first suggested name (below the input), then "let's start"
tap 540 1550; sleep 2; shot 03_nick_picked
tap 540 2220; sleep 10; shot 04_first_game
for q in 1 2 3 4 5 6 7 8 9 10; do tap 800 1830; sleep 4; tap 540 2160; sleep 4; done; sleep 4
back; sleep 6
for i in 1 2 3 4 5 6; do tap 540 2200; sleep 3; done
back; sleep 2
for w in body hebrew inventions transport english; do
  go "world/$w"; sleep 3; shot "w_${w}_1"
  swipe 540 900 540 1900; sleep 2; shot "w_${w}_2"
  swipe 540 900 540 1900; sleep 2; shot "w_${w}_3"
done
go "(tabs)/play"; sleep 2; shot play_tab
true
