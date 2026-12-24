#!/bin/sh
# 画面を組み立てて APK を作る。sh tools/apk.sh [assembleDebug|assembleRelease]
set -e
cd "$(dirname "$0")/.."
export JAVA_HOME="${JAVA_HOME:-$HOME/Android/jdk}" ANDROID_HOME="${ANDROID_HOME:-$HOME/Android/Sdk}"
node build.mjs
cd android && nice ./gradlew --no-daemon --max-workers=4 -q "${1:-assembleDebug}"
