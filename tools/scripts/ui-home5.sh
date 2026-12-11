#!/usr/bin/env bash
# 0.4.2 QA: launch splash, full-bleed home with tile rails and the new tab bar, the calendar
# opening (frames to catch a jump), and the wheel badge after a free spin.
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
for q in 1 2 3 4 5 6 7 8 9 10; do
  tap 800 1830; sleep 4
  tap 540 2160; sleep 4
done
sleep 4; shot 10_result
back; sleep 6; shot 20_home_tour
for i in 1 2 3 4 5 6; do tap 540 2200; sleep 3; done
sleep 3; shot 25_after_tour
sleep 3; shot 26_gender_prompt
back; sleep 1
for i in 1 2 3 4 5 6; do adb exec-out screencap -p > "shots/27_cal_$i.png"; sleep 0.15; done
sleep 2; shot 27_calendar_popup
back; sleep 2; shot 28_home
sleep 2; shot 29_home_anim
# wheel: spin for free, leave at once, the badge on home must be gone
go wheel; shot 60_wheel
tap 540 2150; sleep 1; shot 61_wheel_spinning
back; sleep 4; shot 62_home_after_wheel
# second game: rating prompt waits for the third
go "session?world=mix"; sleep 4
for q in 1 2 3 4 5 6 7 8 9 10; do tap 800 1830; sleep 4; tap 540 2160; sleep 4; done
sleep 4; shot 30_result2
back; sleep 4
go packs; shot 40_shop_tab
swipe 540 1800 540 900; sleep 2; shot 41_shop_tab_more
go shop; shot 42_shop_modal
back
go profile; shot 50_profile
go settings; shot 51_settings
back
go leaderboard; shot 52_leaderboard
go collection; shot 53_albums
# cold start: the animated splash
adb shell am force-stop "$PKG"; sleep 2
adb shell monkey -p "$PKG" -c android.intent.category.LAUNCHER 1 >/dev/null
for i in 1 2 3 4 5 6 7 8 9 10; do adb exec-out screencap -p > "shots/90_splash_$i.png"; sleep 0.25; done
sleep 6; shot 95_home_cold
true
