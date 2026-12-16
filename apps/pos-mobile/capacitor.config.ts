import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.nastecsol.nembus',
  appName: 'Nembus POS',
  webDir: '../frontend/dist/mobile',
  server: {
    androidScheme: 'http',
    iosScheme: 'capacitor',
    allowNavigation: ['127.0.0.1'],
  },
  ios: {
    contentInset: 'always',
    allowsLinkPreview: false,
  },
  android: {
    allowMixedContent: false,
  },
};

export default config;
