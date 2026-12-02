// The app shares types, strings and the API definition with the website in ../web/src.
const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

const config = getDefaultConfig(__dirname);
const web = path.resolve(__dirname, '../web');
config.watchFolders = [path.join(web, 'src')];
config.resolver.nodeModulesPaths = [path.resolve(__dirname, 'node_modules')];
// A file under ../web that imports a package (react) must get this app's copy, never ../web/node_modules:
// two copies of React in one bundle break hooks and context.
config.resolver.resolveRequest = (context, name, platform) => {
  if (!name.startsWith('.') && context.originModulePath.startsWith(web + path.sep)) {
    return context.resolveRequest({ ...context, originModulePath: path.join(__dirname, 'package.json') }, name, platform);
  }
  return context.resolveRequest(context, name, platform);
};
module.exports = config;
