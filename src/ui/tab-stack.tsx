import { router, Stack } from 'expo-router';
import { Pressable } from 'react-native';
import { Icon } from './kit.tsx';
import { ICONS, useColors } from './theme.ts';

/** The navigation stack used by every tab, with a small inline title. */
export default function TabStack() {
  const c = useColors();
  return <Stack screenOptions={{ headerBackButtonDisplayMode: 'minimal', headerShadowVisible: false, headerTitleAlign: 'center', headerTintColor: c.ink, headerTitleStyle: { fontSize: 16, fontWeight: '400' } }} />;
}

export const importButton = () => (
  <Pressable
    accessibilityRole="button" accessibilityLabel="Import a statement" onPress={() => router.push('/import')}
    style={({ pressed }) => ({ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.5 : 1 })}>
    <Icon name={ICONS.add} />
  </Pressable>
);
