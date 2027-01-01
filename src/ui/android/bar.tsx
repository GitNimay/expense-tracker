// The line over a screen that was opened from another: a round glass button and the title on the centre line.
import type { ComponentProps } from 'react';
import { Stack } from 'expo-router';
import { Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FONT, ICONS, useColors } from '../theme.ts';
import { Press } from '../press.tsx';
import { Glass, GIVE } from './controls.tsx';
import { Pictogram } from './symbol.tsx';

type Options = Exclude<ComponentProps<typeof Stack>['screenOptions'], ((...a: never[]) => unknown) | undefined>;
const Bar: NonNullable<Options['header']> = ({ options, navigation }) => <Line title={typeof options.title === 'string' ? options.title : ''} onBack={() => navigation.goBack()} />;
function Line({ title, onBack }: { title: string; onBack: () => void }) {
  const c = useColors();
  return (
    <View style={{ paddingTop: useSafeAreaInsets().top, backgroundColor: c.canvas }}>
      <View style={{ height: 54 }}>
        <View style={{ position: 'absolute', left: 76, right: 76, top: 0, height: 44, justifyContent: 'center' }}>
          <Text accessibilityRole="header" numberOfLines={1} maxFontSizeMultiplier={1.3} style={{ textAlign: 'center', fontFamily: FONT.medium, fontSize: 16, includeFontPadding: false, color: c.ink }}>{title}</Text>
        </View>
        <Press accessibilityRole="button" accessibilityLabel="Back" onPress={onBack} {...GIVE} style={{ position: 'absolute', left: 16, top: 0 }}>
          <Glass style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' }}><Pictogram name={ICONS.back} size={20} color={c.ink} /></Glass>
        </Press>
      </View>
    </View>
  );
}
/** Added to the options of every stack. */
export const STACK: Options = { header: Bar, animation: 'ios_from_right' };
