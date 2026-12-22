import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  // NOTE: the appId is permanent once published to an app store.
  // Change it to a domain you control before the first public release
  // (also in android/app/build.gradle, strings.xml and the MainActivity package).
  appId: 'app.ordi.tracker',
  appName: 'Ordi',
  webDir: 'dist',
  plugins: {
    SystemBars: {
      // The page uses viewport-fit=cover and pads itself with env(safe-area-inset-*).
      initialViewportFitValueHint: 'cover',
    },
  },
};

export default config;
