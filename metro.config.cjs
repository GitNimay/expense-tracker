const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
// In the app that ships, a library starts when it is first used and not when the app does.
config.transformer.getTransformOptions = async (_, { dev }) => ({ transform: { experimentalImportSupport: true, inlineRequires: !dev } });
// Zod brings its error messages in fifty languages. Nobody reads them here, and it imports English by itself.
config.resolver.resolveRequest = (context, name, platform) =>
  /zod[\\/]v4/.test(context.originModulePath) && name.endsWith('locales/index.js') ? { type: 'empty' } : context.resolveRequest(context, name, platform);
module.exports = config;
