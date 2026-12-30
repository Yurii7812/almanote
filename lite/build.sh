#!/bin/sh
# 小さい版の APK。Gradle なし。結果は lite/out/almanote-lite.apk
set -eu
cd "$(dirname "$0")"
export JAVA_HOME="${JAVA_HOME:-$HOME/Android/jdk}"; export PATH="$JAVA_HOME/bin:$PATH"
BT="$HOME/Android/Sdk/build-tools/34.0.0"; AJ="$HOME/Android/Sdk/platforms/android-34/android.jar"
KEY="$HOME/almanote-key/lite.keystore"
rm -rf out; mkdir -p out/classes out/gen out/assets
node build.mjs
cp index.html out/assets/
"$BT/aapt2" compile --dir android/res -o out/res.zip
"$BT/aapt2" link -o out/base.apk -I "$AJ" --manifest android/AndroidManifest.xml -A out/assets --java out/gen out/res.zip
javac -encoding utf-8 --release 11 -d out/classes -cp "$AJ" android/src/net/yurii/almanotelite/*.java
"$BT/d8" --release --min-api 30 --lib "$AJ" --output out $(find out/classes -name '*.class')
(cd out && zip -q base.apk classes.dex)
"$BT/zipalign" -f -p 4 out/base.apk out/aligned.apk
[ -f "$KEY" ] || { mkdir -p "$(dirname "$KEY")"; keytool -genkeypair -keystore "$KEY" -storepass almanote-lite -keypass almanote-lite -alias k -keyalg RSA -validity 36500 -dname CN=almanote >/dev/null 2>&1; }
"$BT/apksigner" sign --ks "$KEY" --ks-pass pass:almanote-lite --out out/almanote-lite.apk out/aligned.apk
ls -lh out/almanote-lite.apk
