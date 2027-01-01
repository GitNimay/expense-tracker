const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
// In the app that ships, a library starts when it is first used and not when the app does.
config.transformer.getTransformOptions = async (_, { dev }) => ({ transform: { experimentalImportSupport: true, inlineRequires: !dev } });
// Zod brings its error messages in fifty languages. Nobody reads them here, and it imports English by itself.
config.resolver.resolveRequest = (context, name, platform) =>
  /zod[\\/]v4/.test(context.originModulePath) && name.endsWith('locales/index.js') ? { type: 'empty' } : context.resolveRequest(context, name, platform);
// A tour of the app on invented data, without a server or a lock to get past.
if (process.env.TOUR) {
  const usual = config.resolver.resolveRequest;
  const fake = { 'api.ts': 'api.ts', 'expo-local-authentication': 'lock.ts', '../modules/pdf-text': '../../modules/pdf-text/index.web.ts' };
  config.resolver.resolveRequest = (context, name, platform) => {
    const to = Object.entries(fake).find(([from]) => name === from || name === `./${from}` || name === `../${from}`)?.[1];
    return to && !/scripts[\\/]tour/.test(context.originModulePath) ? { type: 'sourceFile', filePath: require('node:path').join(__dirname, 'scripts/tour', to) } : usual(context, name, platform);
  };
}
module.exports = config;
