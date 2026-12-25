import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.nastecsol.nembus',
  appName: 'Nembus POS',
  webDir: '../frontend/dist/mobile',
  server: {
    androidScheme: 'http',
    iosScheme: 'capacitor',
    allowNavigation: ['127.0.0.1', 'nembus.nashrms.com'],
  },
  ios: {
    contentInset: 'always',
    allowsLinkPreview: false,
    // iOS uses our native AVFoundation NembusBarcodeScannerPlugin instead of
    // @capacitor-mlkit/barcode-scanning (Google MLKit lacks arm64-simulator slices).
    includePlugins: ['@capacitor/app', '@capacitor/network'],
  },
  android: {
    allowMixedContent: false,
  },
};

export default config;
