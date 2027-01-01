import { SymbolView } from 'expo-symbols';
import type { PropsWithChildren, ReactNode } from 'react';
import {
  ActivityIndicator, FlatList, Modal, Pressable, StyleSheet, Text, TextInput, useWindowDimensions, View,
  type ColorValue, type TextInputProps, type TextProps, type ViewStyle,
} from 'react-native';
import { ICONS, useColors, type IconName } from './theme.ts';

// Size and line height at the default reading size; dynamicTypeRamp makes each follow the iPhone's own text setting.
const TYPE = {
  stat: [40, 44, 'largeTitle'], title: [20, 24, 'title3'], heading: [16, 20, 'callout'], label: [14, 18, 'subheadline'],
  body: [14, 20, 'subheadline'], small: [13, 18, 'footnote'], mini: [12, 16, 'caption1'],
} as const;

type TProps = TextProps & { v?: keyof typeof TYPE; color?: ColorValue; num?: boolean };
/** All text in the app. `num` lines digits up in columns. */
export function T({ v = 'label', color, num, style, ...rest }: TProps) {
  const c = useColors();
  const [fontSize, lineHeight, dynamicTypeRamp] = TYPE[v];
  return (
    <Text
      {...rest} dynamicTypeRamp={dynamicTypeRamp}
      style={[{ fontSize, lineHeight, fontWeight: '400', color: color ?? c.ink }, v === 'stat' && { letterSpacing: -1 }, num && { fontVariant: ['tabular-nums'] }, style]}
    />
  );
}

export function Icon({ name, size = 16, color }: { name: IconName; size?: number; color?: ColorValue }) {
  const c = useColors();
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden>
      <SymbolView name={name} size={size} tintColor={color ?? c.ink} />
    </View>
  );
}

type ButtonProps = {
  title: string; onPress: () => void; label?: string; icon?: IconName; busy?: boolean; disabled?: boolean;
  /** `main` is the one action a screen is for; `danger` has a red edge, never a red fill. */
  kind?: 'main' | 'edge' | 'ghost' | 'danger'; on?: boolean;
};
export function Button({ title, onPress, label, icon, kind = 'edge', on, busy, disabled }: ButtonProps) {
  const c = useColors();
  const main = kind === 'main';
  const color = main ? c.paper : kind === 'danger' ? c.fail : c.ink;
  const off = busy || disabled;
  return (
    <Pressable
      accessibilityRole="button" accessibilityLabel={label ?? title} accessibilityState={{ busy, disabled: off }} disabled={off} onPress={onPress}
      hitSlop={main ? 0 : { top: 8, bottom: 8, left: 4, right: 4 }}
      style={({ pressed }) => [
        s.button, { minHeight: main ? 44 : 32 }, kind === 'ghost' ? { paddingHorizontal: 0 } : { borderWidth: 1 },
        { borderColor: main ? c.ink : kind === 'danger' ? c.failLine : c.edge, backgroundColor: main ? c.ink : on ? c.selected : pressed ? c.pressed : kind === 'ghost' ? 'transparent' : c.paper },
        off ? { opacity: 0.4 } : main && pressed && { opacity: 0.85 },
      ]}>
      {busy && <ActivityIndicator size="small" color={color} />}
      <T color={color} numberOfLines={2} style={{ flexShrink: 1 }}>{title}</T>
      {icon && <Icon name={icon} size={12} color={main ? c.paper : c.text3} />}
    </Pressable>
  );
}

/** Square button for a bare symbol: 32 to look at, 44 to touch. */
export function IconButton({ icon, label, onPress, disabled }: { icon: IconName; label: string; onPress: () => void; disabled?: boolean }) {
  const c = useColors();
  return (
    <Pressable
      accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} disabled={disabled} onPress={onPress} hitSlop={6}
      style={({ pressed }) => [s.square, { borderColor: c.edge, backgroundColor: pressed ? c.pressed : c.paper, opacity: disabled ? 0.4 : 1 }]}>
      <Icon name={icon} size={14} />
    </Pressable>
  );
}

function CardTop({ title, note, right }: { title: string; note?: string; right?: ReactNode }) {
  const c = useColors();
  return (
    <View style={s.cardTop}>
      <View style={[s.facts, { flexShrink: 1 }]}>
        <T accessibilityRole="header">{title}</T>
        {note && <T num color={c.text3}>{note}</T>}
      </View>
      {right}
    </View>
  );
}

/** One frame: a quiet edge that holds the title, and a paper panel that holds the content. */
export function Card({ title, note, right, children, style }: PropsWithChildren<{ title?: string; note?: string; right?: ReactNode; style?: ViewStyle }>) {
  const c = useColors();
  return (
    <View style={[s.card, { borderColor: c.frame, backgroundColor: c.card, marginTop: 12, padding: 3 }]}>
      {title && <CardTop title={title} note={note} right={right} />}
      <View style={[{ backgroundColor: c.paper, borderRadius: 6, overflow: 'hidden' }, style]}>{children}</View>
    </View>
  );
}

/** The same frame for long lists, drawn in pieces so the list can recycle its rows. */
export function ListTop(props: { title: string; note?: string }) {
  const c = useColors();
  return (
    <View style={{ marginTop: 12, paddingHorizontal: 3, paddingTop: 3, borderWidth: 1, borderBottomWidth: 0, borderColor: c.frame, backgroundColor: c.card, borderTopLeftRadius: 10, borderTopRightRadius: 10 }}>
      <CardTop {...props} />
    </View>
  );
}
export function ListItem({ first, last, children }: PropsWithChildren<{ first: boolean; last: boolean }>) {
  const c = useColors();
  return (
    <View style={[
      { paddingHorizontal: 3, borderLeftWidth: 1, borderRightWidth: 1, borderColor: c.frame, backgroundColor: c.card },
      last && { paddingBottom: 3, borderBottomWidth: 1, borderBottomLeftRadius: 10, borderBottomRightRadius: 10 },
    ]}>
      <View style={[{ backgroundColor: c.paper, overflow: 'hidden' }, first && { borderTopLeftRadius: 6, borderTopRightRadius: 6 }, last && { borderBottomLeftRadius: 6, borderBottomRightRadius: 6 }]}>
        {children}
      </View>
    </View>
  );
}

/** Large text needs the width, so rows stop sharing it with pictures. */
export const useRoomy = () => useWindowDimensions().fontScale < 1.35;

type RowProps = {
  title: string; /** Short facts under the title, set apart by space. */ facts?: (string | undefined)[]; value?: string;
  onPress?: () => void; opens?: boolean; first?: boolean; on?: boolean; label?: string; hint?: string;
  /** A small chart between the name and the value. */ chart?: ReactNode; /** Anything else at the end. */ end?: ReactNode;
};
/** One line of a list: 40 high, 44 when it can be tapped, 56 with facts. An amount wraps under the name before it is ever cut. */
export function Row({ title, facts, value, onPress, opens, first, on, label, hint, chart, end }: RowProps) {
  const c = useColors();
  const beside = useRoomy() && !!chart;
  const shown = facts?.filter(Boolean);
  return (
    <Pressable
      accessible accessibilityRole={onPress ? 'button' : undefined} accessibilityState={on === undefined ? undefined : { selected: on }}
      accessibilityLabel={label ?? [title, value, ...(shown ?? [])].filter(Boolean).join(', ')} accessibilityHint={hint} disabled={!onPress} onPress={onPress}
      style={({ pressed }) => [
        s.row, { minHeight: shown?.length ? 56 : onPress ? 44 : 40, backgroundColor: pressed ? c.pressed : on ? c.selected : 'transparent' },
        !first && { borderTopWidth: 1, borderTopColor: c.rule },
      ]}>
      <View style={s.wrap}>
        <View style={beside ? { width: 100 } : { flexGrow: 1, flexShrink: 1, flexBasis: value ? 120 : 0, gap: 2 }}>
          <T numberOfLines={2}>{title}</T>
          {!!shown?.length && <View style={s.facts}>{shown.map((f) => <T key={f} v="mini" num color={c.text3}>{f}</T>)}</View>}
        </View>
        {beside && <View style={{ width: 88 }}>{chart}</View>}
        {value && <T num style={{ marginLeft: 'auto' }}>{value}</T>}
        {chart && !beside && <View style={{ width: '100%' }}>{chart}</View>}
      </View>
      {end}
      {opens && <Icon name={ICONS.next} size={12} color={c.text3} />}
    </Pressable>
  );
}

type Action = { title: string; onPress: () => void };
/** Something is wrong: a frame, a symbol, a title, one line, and at most one way out. */
export function Notice({ icon = ICONS.warn, title, children, action, bad }: PropsWithChildren<{ icon?: IconName; title: string; action?: Action; bad?: boolean }>) {
  const c = useColors();
  return (
    <View style={[s.card, { flexDirection: 'row', gap: 12, padding: 15, marginTop: 12, borderColor: c.frame, backgroundColor: c.paper }]} accessibilityLiveRegion="polite">
      <View style={{ paddingTop: 1 }}><Icon name={icon} color={bad ? c.fail : c.warn} /></View>
      <View style={{ flex: 1, gap: 4, alignItems: 'flex-start' }}>
        <T color={bad ? c.fail : c.warn}>{title}</T>
        {children && <T v="small" color={c.text2}>{children}</T>}
        {action && <View style={{ marginTop: 8 }}><Button {...action} /></View>}
      </View>
    </View>
  );
}

/** Empty, error and finished states: top left, no box, no picture. */
export function Message({ title, children, action, more }: PropsWithChildren<{ title: string; action?: Action; more?: ReactNode }>) {
  const c = useColors();
  return (
    <View style={{ paddingTop: 24, gap: 4 }}>
      <T v="title" accessibilityRole="header">{title}</T>
      {children && <T v="body" color={c.text3}>{children}</T>}
      {action && <View style={{ marginTop: 20 }}><Button kind="main" {...action} /></View>}
      {more && <View style={{ marginTop: 12, flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{more}</View>}
    </View>
  );
}

export function Field({ label, error, style, ...input }: TextInputProps & { label: string; error?: string | null }) {
  const c = useColors();
  return (
    <View style={{ gap: 6 }}>
      <T v="small" color={c.text2}>{label}</T>
      <TextInput
        {...input} accessibilityLabel={label} placeholderTextColor={c.text3} selectionColor={c.ink} autoCorrect={false}
        style={[{ minHeight: 44, borderRadius: 6, borderWidth: 1, borderColor: error ? c.failLine : c.edge, backgroundColor: c.paper, color: c.ink, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14 }, style]}
      />
      {error && <T v="small" color={c.fail} accessibilityLiveRegion="polite">{error}</T>}
    </View>
  );
}

type PickProps<V> = { title: string; note?: string; options: { value: V; label: string; note?: string }[]; selected?: V; onPick: (v: V) => void; onClose: () => void };
/** One-choice sheet. Render it only while open. */
export function PickSheet<V extends string | null>({ title, note, options, selected, onPick, onClose }: PickProps<V>) {
  const c = useColors();
  return (
    <Modal animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose} allowSwipeDismissal>
      <View style={{ flex: 1, backgroundColor: c.canvas }}>
        <SheetHeader title={title} note={note} onClose={onClose} />
        <FlatList
          data={options} keyExtractor={(o) => String(o.value)} contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 32 }}
          renderItem={({ item, index }) => {
            const on = item.value === selected;
            return (
              <View style={[
                { borderColor: c.frame, borderLeftWidth: 1, borderRightWidth: 1, backgroundColor: c.paper, overflow: 'hidden' },
                index === 0 && { borderTopWidth: 1, borderTopLeftRadius: 10, borderTopRightRadius: 10 },
                index === options.length - 1 && { borderBottomWidth: 1, borderBottomLeftRadius: 10, borderBottomRightRadius: 10 },
              ]}>
                <Row first={index === 0} title={item.label} value={item.note} on={on} end={on && <Icon name={ICONS.check} size={14} />} label={[item.label, item.note].filter(Boolean).join(', ')} onPress={() => { onPick(item.value); onClose(); }} />
              </View>
            );
          }}
        />
      </View>
    </Modal>
  );
}

export function SheetHeader({ title, note, onClose, close = 'Cancel' }: { title: string; note?: string; onClose: () => void; close?: string }) {
  const c = useColors();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16, paddingHorizontal: 16, paddingTop: 16, paddingBottom: 12 }}>
      <View style={{ flex: 1, gap: 2 }}>
        <T v="title" accessibilityRole="header">{title}</T>
        {note && <T v="small" color={c.text3}>{note}</T>}
      </View>
      <Button title={close} onPress={onClose} />
    </View>
  );
}

const s = StyleSheet.create({
  button: { borderRadius: 6, paddingHorizontal: 9, paddingVertical: 6, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center' },
  square: { width: 32, height: 32, borderRadius: 6, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  card: { borderRadius: 10, borderWidth: 1 },
  cardTop: { alignContent: 'center', minHeight: 36, paddingHorizontal: 12, paddingBottom: 3, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: 12 },
  row: { paddingHorizontal: 12, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', gap: 12 },
  wrap: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 12, rowGap: 4 },
  facts: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 10 },
});

/** Two or three figures in one frame, split by a rule. */
export function Stats({ items }: { items: { value: string; label: string }[] }) {
  const c = useColors();
  const roomy = useRoomy();
  return (
    <View style={[s.card, { marginTop: 12, flexDirection: roomy ? 'row' : 'column', borderColor: c.frame, backgroundColor: c.paper }]}>
      {items.map(({ value, label }, i) => (
        <View key={label} accessible accessibilityLabel={`${value} ${label}`} style={[{ padding: 12, paddingHorizontal: 15, gap: 2 }, roomy && { flex: 1 }, i > 0 && { borderColor: c.rule, [roomy ? 'borderLeftWidth' : 'borderTopWidth']: 1 }]}>
          <T num>{value}</T>
          <T v="mini" color={c.text3}>{label}</T>
        </View>
      ))}
    </View>
  );
}
