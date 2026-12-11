# Hướng dẫn Đóng gói Mobile Native (Capacitor + Apple RoomPlan / ARCore)

Kubo Studio sử dụng **1 mã nguồn React + Three.js duy nhất** cho cả Web, iOS và Android nhờ **Capacitor**. Toàn bộ logic làm sạch hình học sau quét (`RoomScanNormalizer`) nằm trong [roomScanNormalizer.ts](file:///e:/Project/Kubo/src/core/scan/roomScanNormalizer.ts) và được gọi chung từ cả Web lẫn Native.

---

## 1. Kiến trúc Cầu nối Quét Camera 3D

```text
[iOS Pro: Apple RoomPlan Swift]  ──┐
[Android: Google ARCore Kotlin]  ──┼──► RawRoomScanPayload (JSON) ──► RoomScanNormalizer ──► Kubo 2D/3D + Live BOQ
[Web: Camera Overlay / JSON Test]──┘
```

- **Bridge TypeScript:** [kuboScannerPlugin.ts](file:///e:/Project/Kubo/src/native/kuboScannerPlugin.ts)
- **Plugin iOS (LiDAR RoomPlan):** [KuboScannerPlugin.swift](file:///e:/Project/Kubo/native/ios/KuboScannerPlugin.swift)
- **Plugin Android (ARCore Tap-to-Measure):** [KuboScannerPlugin.kt](file:///e:/Project/Kubo/native/android/KuboScannerPlugin.kt)

---

## 2. Build ứng dụng Android (Chạy trực tiếp trên Windows)

**Yêu cầu:** Android Studio + Android SDK 34+.

```powershell
# 1. Cài nền tảng Android và build web bundle
npm install @capacitor/android
npm run build
npx cap add android
npx cap sync android

# 2. Copy plugin Kotlin vào project Android
# -> android/app/src/main/java/app/kubo/studio/plugins/KuboScannerPlugin.kt
# Thêm `implementation("com.google.ar:core:1.45.0")` vào android/app/build.gradle
# Đăng ký plugin trong MainActivity.java/kt: registerPlugin(KuboScannerPlugin.class);

# 3. Mở Android Studio để chạy trên điện thoại thật
npx cap open android
```

---

## 3. Build ứng dụng iOS có LiDAR RoomPlan (Trên macOS hoặc Cloud CI)

**Yêu cầu:** macOS + Xcode 15+ + iPhone/iPad Pro (iOS 16+ có LiDAR).

```bash
# 1. Cài nền tảng iOS và đồng bộ
npm install @capacitor/ios
npm run build
npx cap add ios
npx cap sync ios

# 2. Copy file native/ios/KuboScannerPlugin.swift vào Xcode target App
# 3. Trong Info.plist, thêm quyền:
#    NSCameraUsageDescription = "Kubo cần dùng Camera & LiDAR để quét mặt bằng dựng mô hình 3D tại công trình."
# 4. Bật Apple RoomPlan framework trong Xcode -> Build & Run trên iPhone/iPad Pro
npx cap open ios
```
