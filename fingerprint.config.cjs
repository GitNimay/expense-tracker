// What the compiled half of the app is named after (.github/workflows/ios.yml). Scripts and ignored files do not go into it.
/** @type {import('@expo/fingerprint').Config} */
const config = { sourceSkips: ['PackageJsonScriptsAll', 'GitIgnore'] };
module.exports = config;
