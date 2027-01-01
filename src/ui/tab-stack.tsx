import { Stack } from 'expo-router';
import { STACK } from './system';
import { FONT, useColors } from './theme.ts';

/** The navigation stack used by every section. The first screen brings its own top line; the rest use the iPhone's bar and back swipe. */
export default function TabStack() {
  const c = useColors();
  return (
    <Stack screenOptions={{ headerBackButtonDisplayMode: 'minimal', headerShadowVisible: false, headerTitleAlign: 'center', headerTintColor: c.ink, headerStyle: { backgroundColor: c.canvas }, headerTitleStyle: { fontFamily: FONT.medium, fontSize: 16, fontWeight: '500' }, ...STACK }}>
      <Stack.Screen name="index" options={{ headerShown: false }} />
    </Stack>
  );
}
