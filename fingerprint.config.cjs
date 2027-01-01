// What the compiled half of the app is named after (.github/workflows). Scripts and ignored files do not go into it,
// nor do the version (written in while packing) and `experiments` in app.json: those change only how the code is bundled.
// Neither does what only the other platform is made from, so that a change for Android never asks for a Mac.
const ios = process.argv.includes('ios');
const ANDROID_PLUGIN = './plugins/android.cjs';
/** Options of plugins that only Android reads. */
const ANDROID_OPTIONS = ['android', 'configureAndroidBackup', 'icon', 'color'];

const forIos = ({ android, web, platforms, ...config }) => ({
  ...config,
  plugins: config.plugins.filter((p) => p !== ANDROID_PLUGIN).map((p) => {
    if (!Array.isArray(p)) return p;
    const options = Object.entries(p[1]).filter(([name]) => !ANDROID_OPTIONS.includes(name));
    return options.length ? [p[0], Object.fromEntries(options)] : p[0];
  }).sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1)), // as they come, which an option taken away upsets
});

/** @type {import('@expo/fingerprint').Config} */
const config = {
  sourceSkips: ['PackageJsonScriptsAll', 'GitIgnore', 'ExpoConfigVersions'],
  ignorePaths: ios ? [ANDROID_PLUGIN.slice(2)] : [],
  fileHookTransform: (source, chunk) => {
    if (source.type !== 'contents' || source.id !== 'expoConfig' || !chunk) return chunk;
    const { experiments, ...rest } = JSON.parse(chunk.toString());
    return JSON.stringify(ios ? forIos(rest) : rest);
  },
};
module.exports = config;
