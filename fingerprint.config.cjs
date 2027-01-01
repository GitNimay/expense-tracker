// What the compiled half of the iPhone app is named after (.github/workflows/ios.yml). Scripts and ignored files do not go into it,
// nor what cannot change it in app.json: everything for Android and the web, the version (written in while packing), and
// `experiments` (only how the code is bundled).
/** @type {import('@expo/fingerprint').Config} */
const config = {
  sourceSkips: ['PackageJsonScriptsAll', 'GitIgnore', 'ExpoConfigVersions'],
  fileHookTransform: (source, chunk) => {
    if (source.type !== 'contents' || source.id !== 'expoConfig' || !chunk) return chunk;
    const { experiments, platforms, web, ...rest } = JSON.parse(chunk.toString(), (key, value) => (key === 'android' ? undefined : value));
    return JSON.stringify(rest);
  },
};
module.exports = config;
