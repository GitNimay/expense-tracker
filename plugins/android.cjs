// What app.json cannot say about Android. Nothing here reaches the iPhone app, nor the name of its compiled half (fingerprint.config.cjs).
const fs = require('node:fs');
const path = require('node:path');
const { AndroidConfig, withAndroidColors, withAndroidColorsNight, withAndroidManifest, withAndroidStyles, withDangerousMod } = require('expo/config-plugins');

// "allowBackup: false" in app.json stops copies to Google, but from Android 12 on not the move to a new phone: only these rules do.
const DOMAINS = ['root', 'file', 'database', 'sharedpref', 'external', 'device_root', 'device_file', 'device_database', 'device_sharedpref'];
const nothing = (tag) => `  <${tag}>\n${DOMAINS.map((d) => `    <exclude domain="${d}" path="." />`).join('\n')}\n  </${tag}>`;
const RULES = `<?xml version="1.0" encoding="utf-8"?>\n<data-extraction-rules>\n${nothing('cloud-backup')}\n${nothing('device-transfer')}\n</data-extraction-rules>\n`;

// All the app may ask for. Libraries bring some twenty more (badges on launchers, push, shared storage), and would with every update:
// "removeAll" refuses whatever is not listed here, so a library that needs another one fails until it is added.
// The two for shared storage come from expo-file-system after this has run: app.json blocks them.
const PERMISSIONS = [
  'android.permission.INTERNET',
  'android.permission.USE_BIOMETRIC', 'android.permission.USE_FINGERPRINT', // the lock; the second until Android 8.1
  'android.permission.POST_NOTIFICATIONS', 'android.permission.RECEIVE_BOOT_COMPLETED', // the reminder, also after a restart
  '${applicationId}.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION', // the app's own, which keeps other apps away
];

// Android's own merger adds this one for old libraries that ask to write, after "removeAll" has been and gone: it has to be named.
const READ = 'android.permission.READ_EXTERNAL_STORAGE';

/** The canvas of src/ui/theme.ts, so that the window is never another colour than the first screen. */
const CANVAS = { name: 'canvas', day: '#ffffff', night: '#000000' };
const colour = (value) => (config) => {
  config.modResults = AndroidConfig.Colors.assignColorValue(config.modResults, { name: CANVAS.name, value });
  return config;
};

module.exports = (config) => {
  config = withAndroidManifest(config, (config) => {
    AndroidConfig.Manifest.ensureToolsAvailable(config.modResults);
    config.modResults.manifest['uses-permission'] = [{ $: { 'tools:node': 'removeAll' } }, { $: { 'android:name': READ, 'tools:node': 'remove' } }, ...PERMISSIONS.map((name) => ({ $: { 'android:name': name } }))];
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(config.modResults).$;
    app['android:usesCleartextTraffic'] = 'false';
    app['android:fullBackupContent'] = 'false'; // Android 11 and older
    app['android:dataExtractionRules'] = '@xml/data_extraction_rules';
    return config;
  });
  config = withDangerousMod(config, ['android', (config) => {
    const folder = path.join(config.modRequest.platformProjectRoot, 'app/src/main/res/xml');
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, 'data_extraction_rules.xml'), RULES);
    return config;
  }]);
  config = withAndroidColors(config, colour(CANVAS.day));
  config = withAndroidColorsNight(config, colour(CANVAS.night));
  // Starts as the iPhone does, with a plain screen: the template would show Expo's picture, and Android 12 the app's icon.
  return withAndroidStyles(config, (config) => {
    const set = (style, name, value) => {
      config.modResults = AndroidConfig.Styles.assignStylesValue(config.modResults, { add: true, parent: { name: style }, name, value });
    };
    for (const style of ['AppTheme', 'Theme.App.SplashScreen']) set(style, 'android:windowBackground', `@color/${CANVAS.name}`);
    set('Theme.App.SplashScreen', 'android:windowSplashScreenBackground', `@color/${CANVAS.name}`);
    set('Theme.App.SplashScreen', 'android:windowSplashScreenAnimatedIcon', '@android:color/transparent');
    return config;
  });
};
