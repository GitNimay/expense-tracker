// The iPhone's questions, drawn. Android's own look like another app, and it has none with a text field.
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View, type AlertButton } from 'react-native';
import Animated, { interpolate, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { Press } from '../press.tsx';
import { FONT, useColors, useDark } from '../theme.ts';
import { leaveLayer, newLayer, putLayer } from './stage.tsx';

type Question = { title: string; message?: string; buttons: AlertButton[]; text?: string };

function ask(question: Question) {
  const id = newLayer();
  const answer = (button?: AlertButton, typed?: string) => { leaveLayer(id); (button?.onPress as ((typed?: string) => void) | undefined)?.(typed); };
  const no = question.buttons.find((b) => b.style === 'cancel');
  // Back answers no. A question that only has one answer takes that.
  putLayer({ id, onBack: () => { if (no || question.buttons.length === 1) answer(no ?? question.buttons[0]); }, draw: (gone, left) => <Dialog {...{ question, answer, gone, left }} /> });
}

/** What the app uses of React Native's. */
export const Alert = {
  alert: (title: string, message?: string, buttons: AlertButton[] = [{ text: 'OK' }]) => ask({ title, message, buttons }),
  prompt: (title: string, message: string, buttons: AlertButton[], _type: 'plain-text', text = '') => ask({ title, message, buttons, text }),
};

function Dialog({ question: { title, message, buttons, text }, answer, gone, left }: { question: Question; answer: (button: AlertButton, typed?: string) => void; gone: boolean; left: () => void }) {
  const c = useColors();
  const dark = useDark();
  const insets = useSafeAreaInsets();
  const { height, fontScale } = useWindowDimensions();
  const [typed, setTyped] = useState(text ?? '');
  const open = useSharedValue(0);
  useEffect(() => { open.value = gone ? withTiming(0, { duration: 180 }, (done) => { if (done) scheduleOnRN(left); }) : withSpring(1, { duration: 380, dampingRatio: 1 }); }, [gone, left, open]);
  const dim = useAnimatedStyle(() => ({ opacity: open.value }));
  const box = useAnimatedStyle(() => ({ opacity: open.value, transform: [{ scale: gone ? 1 : interpolate(open.value, [0, 1], [1.12, 1]) }] }));
  const ink = dark ? '#ffffff' : '#000000';
  const row = buttons.length === 2 && fontScale <= 1.35;
  return (
    <View style={StyleSheet.absoluteFill}>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: dark ? 'rgba(0, 0, 0, 0.48)' : 'rgba(0, 0, 0, 0.2)' }, dim]} />
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        <Animated.View accessibilityRole="alert" style={[{ width: 300, borderRadius: 34, padding: 14, backgroundColor: dark ? '#2a2a2c' : '#fafafa', boxShadow: '0 8 40 0 rgba(0, 0, 0, 0.18)' }, box]}>
          {/* Not our own Scroll: that one fills the room it is given, and here there is only as much as the words take. */}
          <ScrollView keyboardShouldPersistTaps="handled" style={{ maxHeight: (height - insets.top) * 0.5, flexGrow: 0 }} contentContainerStyle={{ paddingHorizontal: 8, paddingTop: 8, paddingBottom: 20, gap: 8 }}>
            <Text style={{ fontFamily: FONT.medium, fontSize: 17, lineHeight: 22, color: ink, includeFontPadding: false }}>{title}</Text>
            {!!message && <Text style={{ fontFamily: FONT.regular, fontSize: 15, lineHeight: 20, color: ink, opacity: 0.75, includeFontPadding: false }}>{message}</Text>}
          </ScrollView>
          {text !== undefined && (
            <TextInput
              autoFocus selectTextOnFocus value={typed} onChangeText={setTyped} accessibilityLabel={title} selectionColor={c.ink} returnKeyType="done" onSubmitEditing={() => answer(buttons.at(-1)!, typed)}
              style={{ height: 48, marginBottom: 14, borderRadius: 24, paddingHorizontal: 16, paddingVertical: 0, fontFamily: FONT.regular, fontSize: 16, color: ink, backgroundColor: dark ? '#3a3a3c' : '#ececee', includeFontPadding: false }}
            />
          )}
          <View style={{ flexDirection: row ? 'row' : 'column', gap: 8 }}>
            {buttons.map((b) => (
              <Press key={b.text} sink={1.03} accessibilityRole="button" accessibilityLabel={b.text} onPress={() => answer(b, text === undefined ? undefined : typed)} style={row ? { flex: 1 } : undefined}>
                <View style={{ minHeight: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, backgroundColor: dark ? '#3f3f42' : '#e9e9eb' }}>
                  <Text numberOfLines={2} style={{ fontFamily: FONT.medium, fontSize: 17, textAlign: 'center', includeFontPadding: false, color: b.style === 'destructive' ? (dark ? '#ff4245' : '#ff383c') : ink }}>{b.text}</Text>
                </View>
              </Press>
            ))}
          </View>
        </Animated.View>
      </KeyboardAvoidingView>
    </View>
  );
}
