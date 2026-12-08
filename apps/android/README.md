# TRXVERIFIED Android Notification Receiver

## Architecture & Privacy Rules
- Uses Android `NotificationListenerService` (`BIND_NOTIFICATION_LISTENER_SERVICE`) exclusively — **no** Accessibility or SMS OTP permissions.
- Rejects OTP, PIN, password, and login alert notifications via `SensitiveMessageGuard`.
- Only processes notifications from explicitly enabled payment app packages.
- Stores device authorization credentials (`backendBaseUrl`, `deviceId`, `deviceToken`) in Android Keystore-backed `EncryptedSharedPreferences`.
- Persists incoming events locally in Room (`trxverified_receiver.db`) and syncs over HTTPS via WorkManager with exponential backoff (`usesCleartextTraffic="false"`).

## Build & Unit Tests
Set `ANDROID_HOME` (Android SDK 35) and `JAVA_HOME` (Android Studio JBR / JDK 17+) before running Gradle from `apps/android`:

```powershell
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
$env:JAVA_HOME = "C:\Program Files\Android\Android Studio\jbr"
$gradle = "$env:USERPROFILE\.gradle\wrapper\dists\gradle-9.7.1-bin\1w1c7tv4s851m17nbqdsro2tv\gradle-9.7.1\bin\gradle.bat"

& $gradle :app:testDebugUnitTest :app:assembleDebug :app:assembleRelease --console=plain
```

## Release Signing (Optional Keystore Configuration)
`:app:assembleRelease` runs R8 minification (`proguard-rules.pro`) and builds cleanly without a keystore for local/CI verification. To produce a signed release APK, provide **either** environment variables or an untracked `apps/android/keystore.properties` file:

### Option A: Environment Variables
```powershell
$env:TRXVERIFIED_KEYSTORE_PATH = "C:\secure\trxverified-release.jks"
$env:TRXVERIFIED_KEYSTORE_PASSWORD = "<store-password>"
$env:TRXVERIFIED_KEY_ALIAS = "trxverified"
$env:TRXVERIFIED_KEY_PASSWORD = "<key-password>"

& $gradle :app:assembleRelease --console=plain
```

### Option B: `apps/android/keystore.properties` (never commit this file)
```properties
storeFile=C:/secure/trxverified-release.jks
storePassword=<store-password>
keyAlias=trxverified
keyPassword=<key-password>
```

## Instrumentation Tests (Emulator / Device)
Instrumentation tests live under `apps/android/app/src/androidTest/java/com/trxverified/receiver/`:
- `DeviceConfigAndUiTest.kt` — `MainActivity` Espresso UI, `http://` rejection, Keystore `EncryptedSharedPreferences` persistence, provider toggles.
- `RoomQueueDaoTest.kt` — In-memory Room SQLite queue deduplication, ordering, and retry status updates.
- `RuntimeParserAndClientTest.kt` — Android runtime parser/guard/normalizer checks and HTTPS `MockWebServer` + `okhttp-tls` verification of `BackendApiClient`.

To run on a headless `Pixel_7` AVD:
```powershell
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
$env:JAVA_HOME = "C:\Program Files\Android\Android Studio\jbr"
$gradle = "$env:USERPROFILE\.gradle\wrapper\dists\gradle-9.7.1-bin\1w1c7tv4s851m17nbqdsro2tv\gradle-9.7.1\bin\gradle.bat"

Start-Process "$env:ANDROID_HOME\emulator\emulator.exe" -ArgumentList "-avd","Pixel_7","-no-window","-no-audio","-no-boot-anim"
& "$env:ANDROID_HOME\platform-tools\adb.exe" wait-for-device
while ((& "$env:ANDROID_HOME\platform-tools\adb.exe" shell getprop sys.boot_completed).Trim() -ne "1") { Start-Sleep -Seconds 2 }

# Wake screen, dismiss keyguard, and disable animations for reliable Espresso runs
& "$env:ANDROID_HOME\platform-tools\adb.exe" shell svc power stayon true
& "$env:ANDROID_HOME\platform-tools\adb.exe" shell input keyevent 224
& "$env:ANDROID_HOME\platform-tools\adb.exe" shell wm dismiss-keyguard
& "$env:ANDROID_HOME\platform-tools\adb.exe" shell settings put global window_animation_scale 0
& "$env:ANDROID_HOME\platform-tools\adb.exe" shell settings put global transition_animation_scale 0
& "$env:ANDROID_HOME\platform-tools\adb.exe" shell settings put global animator_duration_scale 0

& $gradle :app:connectedDebugAndroidTest --console=plain

& "$env:ANDROID_HOME\platform-tools\adb.exe" emu kill
```
