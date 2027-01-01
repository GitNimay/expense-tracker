import { Platform } from 'react-native';

/** What to call the thing the app runs on: "on this iPhone", "on this phone". */
export const PHONE = Platform.OS === 'android' ? 'phone' : 'iPhone';
