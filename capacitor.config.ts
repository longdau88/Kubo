import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'app.kubo.studio',
  appName: 'Kubo Studio',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
  ios: {
    contentInset: 'automatic',
  },
  plugins: {
    KuboScanner: {
      defaultCeilingHeight: 2.8,
      enableLidarMeshOverlay: true,
    },
  },
};

export default config;
