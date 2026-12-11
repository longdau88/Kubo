import { Capacitor, registerPlugin } from '@capacitor/core';
import type { RawRoomScanPayload } from '../core/scan/roomScanNormalizer';

export type ScannerCapability = 'ios_roomplan' | 'android_arcore' | 'web_fallback';

export interface KuboScannerCapabilities {
  capability: ScannerCapability;
  hasLidar: boolean;
  hasArSupport: boolean;
  platform: string;
}

export interface StartScanOptions {
  /** Default ceiling height fallback (meters) if AR session only captures floor corners */
  defaultCeilingHeight?: number;
  /** Prefer LiDAR RoomPlan on iOS Pro devices */
  preferLidar?: boolean;
}

export interface KuboScannerPlugin {
  getCapabilities(): Promise<KuboScannerCapabilities>;
  startRoomScan(options?: StartScanOptions): Promise<RawRoomScanPayload>;
}

/**
 * Native Capacitor Plugin Bridge.
 * Automatically resolves to:
 *  - native/ios/KuboScannerPlugin.swift (Apple RoomPlan LiDAR) on iOS
 *  - native/android/KuboScannerPlugin.kt (Google ARCore Tap-to-Measure) on Android
 *  - graceful Web fallback in browsers
 */
const NativeKuboScanner = registerPlugin<KuboScannerPlugin>('KuboScanner', {
  web: async () => ({
    async getCapabilities(): Promise<KuboScannerCapabilities> {
      const hasCamera =
        typeof navigator !== 'undefined' &&
        Boolean(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
      return {
        capability: 'web_fallback',
        hasLidar: false,
        hasArSupport: hasCamera,
        platform: Capacitor.getPlatform(),
      };
    },
    async startRoomScan(): Promise<RawRoomScanPayload> {
      throw new Error(
        'Native LiDAR/ARCore chỉ chạy khi đóng gói app iOS/Android bằng Capacitor. Đang dùng chế độ Web Camera & Mô phỏng.'
      );
    },
  }),
});

export async function detectScannerCapabilities(): Promise<KuboScannerCapabilities> {
  if (!Capacitor.isNativePlatform()) {
    const hasCamera =
      typeof navigator !== 'undefined' &&
      Boolean(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
    return {
      capability: 'web_fallback',
      hasLidar: false,
      hasArSupport: hasCamera,
      platform: 'web',
    };
  }
  try {
    return await NativeKuboScanner.getCapabilities();
  } catch {
    return {
      capability: Capacitor.getPlatform() === 'ios' ? 'ios_roomplan' : 'android_arcore',
      hasLidar: Capacitor.getPlatform() === 'ios',
      hasArSupport: true,
      platform: Capacitor.getPlatform(),
    };
  }
}

export async function launchNativeRoomScan(
  options?: StartScanOptions
): Promise<RawRoomScanPayload> {
  return NativeKuboScanner.startRoomScan(options);
}
