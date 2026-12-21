# HealthFile Android trial

The Android 8+ app uses a Trusted Web Activity for the HealthFile site. It requires a compatible browser and internet. The app has no separate record cache, embedded credentials or independent login. A browser may share its session with the app. Sign out on shared devices. Use fictional records only.

Run **Android trial** manually on GitHub Actions. The private artifact contains a non-debuggable test APK, its checksum and the public certificate digest. The signing key only lives on the temporary runner. Each rebuild changes the test signer. Update the site's assetlinks.json to the intended certificate before testing. Reinstall if the previous trial had a different signer. For store distribution, use a separate production package and a persistent managed signing key.

Build unsigned with JDK 17, Gradle 8.13, SDK 36 and build tools 35.0.0 using `gradle -p android assembleRelease`. Test Android launch and Back, email and Google login, profile changes, camera capture, file selection, AI review with the fictional sample, original documents and sign-out. Without site verification the browser can show its address bar. OAuth may open a browser with its own controls.
