import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  // Permanent: phones treat another id as a different app. Forks need their own id (see README.md).
  appId: 'io.github.kazo58.ordi',
  appName: 'Ordi',
  webDir: 'dist',
  plugins: {
    LocalNotifications: {
      smallIcon: 'ic_stat_ordi',
    },
    SystemBars: {
      // The page uses viewport-fit=cover and pads itself with env(safe-area-inset-*).
      initialViewportFitValueHint: 'cover',
    },
  },
};

export default config;
