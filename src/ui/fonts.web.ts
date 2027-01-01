// The iPhone has Inter built in (app.json); a browser has to fetch it.
import { loadAsync } from 'expo-font';
import { FONT } from './theme.ts';

void loadAsync({
  [FONT.light]: require('../../assets/fonts/Inter-Light.ttf'),
  [FONT.regular]: require('../../assets/fonts/Inter-Regular.ttf'),
  [FONT.medium]: require('../../assets/fonts/Inter-Medium.ttf'),
});
