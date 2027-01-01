import { Appearance } from 'react-native';
import { local, type Look } from '../local.ts';

// iOS turns everything at once: these colours, the tab bar, the keyboard and its own dialogs. A browser only follows its system.
const apply = (look: Look) => Appearance.setColorScheme?.(look);
apply(local.look()); // before the first screen is drawn

export const setLook = (look: Look) => {
  local.setLook(look);
  apply(look);
};
