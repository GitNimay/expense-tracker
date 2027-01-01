// What the compiled half of the app is named after (.github/workflows/ios.yml). Scripts and ignored files do not go into it,
// nor do `experiments` in app.json: those change only how the code is bundled.
/** @type {import('@expo/fingerprint').Config} */
const config = {
  sourceSkips: ['PackageJsonScriptsAll', 'GitIgnore'],
  fileHookTransform: (source, chunk) => {
    if (source.type !== 'contents' || source.id !== 'expoConfig' || !chunk) return chunk;
    const { experiments, ...rest } = JSON.parse(chunk.toString());
    return JSON.stringify(rest);
  },
};
module.exports = config;
