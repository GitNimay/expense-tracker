import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import { SymbolView } from 'expo-symbols';
import { useEffect, useLayoutEffect, useRef, type PropsWithChildren, type ReactNode } from 'react';
import {
  ActivityIndicator, FlatList, Modal, Pressable, type PressableProps, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View,
  type ColorValue, type StyleProp, type TextInputProps, type TextProps, type ViewStyle,
} from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSpring, type SharedValue } from 'react-native-reanimated';
import { formatINR } from '../analytics.ts';
import type { Category } from '../contract.ts';
import { tick } from './haptics.ts';
import { categoryIcon, fade, FONT, ICONS, useColors, useTints, type IconName } from './theme.ts';

/** Distance from the edge of the screen to everything on it. */
export const EDGE = 20;

// Size, line height, weight and tracking at the default reading size; dynamicTypeRamp makes each follow the iPhone's own text setting.
const TYPE = {
  hero: [48, 56, 'light', -2, 'largeTitle'], stat: [30, 36, 'light', -1, 'largeTitle'], title: [20, 25, 'medium', -0.5, 'title3'], heading: [16, 21, 'medium', -0.3, 'callout'],
  label: [15, 20, 'regular', -0.2, 'subheadline'], body: [15, 22, 'regular', -0.2, 'subheadline'], small: [13, 18, 'regular', -0.1, 'footnote'], mini: [12, 16, 'regular', 0, 'caption1'],
} as const;

type TProps = TextProps & { v?: keyof typeof TYPE; color?: ColorValue; num?: boolean };
/** All text in the app. `num` lines digits up in columns. */
export function T({ v = 'label', color, num, style, ...rest }: TProps) {
  const c = useColors();
  const [fontSize, lineHeight, weight, letterSpacing, dynamicTypeRamp] = TYPE[v];
  return <Text {...rest} dynamicTypeRamp={dynamicTypeRamp} style={[{ fontFamily: FONT[weight], fontSize, lineHeight, letterSpacing, color: color ?? c.ink }, num && { fontVariant: ['tabular-nums'] }, style]} />;
}

/** An amount with a quiet rupee sign and quiet paise, so the rupees are what is read. */
export function Money({ paise, v = 'label', color, whole, plus, style }: { paise: number; v?: keyof typeof TYPE; color?: ColorValue; whole?: boolean; plus?: boolean; style?: TextProps['style'] }) {
  const c = useColors();
  const [, minus, rupees, rest] = /^(-?)₹([\d,]+)(.*)$/.exec(formatINR(paise, whole))!;
  const big = v === 'hero' || v === 'stat';
  return (
    <T v={v} num={!big} color={color} style={style} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5}>
      {minus || (plus ? '+' : '')}<T v={v} color={big ? c.sign : color} style={style}>₹</T>{rupees}
      {!!rest && <T v={v} color={big ? c.sign : color} style={style}>{rest}</T>}
    </T>
  );
}

const WHEEL = '0123456789'.split('');
/** One place of a number. The wheel turns to its digit, so a change reads as the amount moving, not as new text. */
function Digit({ n, size, line, color }: { n: number; size: number; line: number; color?: ColorValue }) {
  const at = useSharedValue(n);
  useEffect(() => { at.value = withSpring(n, { mass: 1, stiffness: 120, damping: 20 }); }, [at, n]);
  return (
    <View style={{ height: line }}>
      <View style={{ opacity: 0 }}><Glyph size={size} line={line}>0</Glyph></View>
      {WHEEL.map((d, i) => <Spoke key={d} i={i} at={at} line={line}><Glyph size={size} line={line} color={color}>{d}</Glyph></Spoke>)}
    </View>
  );
}
/** A digit fades and shrinks as it leaves its place, so nothing is ever cut in half. */
function Spoke({ i, at, line, children }: PropsWithChildren<{ i: number; at: SharedValue<number>; line: number }>) {
  const style = useAnimatedStyle(() => {
    const off = i - at.value;
    return { opacity: Math.max(0, 1 - Math.abs(off) * 1.5), transform: [{ translateY: off * line * 0.6 }, { scale: 1 - Math.min(1, Math.abs(off)) * 0.25 }] };
  });
  return <Animated.View style={[StyleSheet.absoluteFill, { alignItems: 'center' }, style]}>{children}</Animated.View>;
}
function Glyph({ children, size, line, color }: { children: string; size: number; line: number; color?: ColorValue }) {
  const c = useColors();
  return <Text allowFontScaling={false} style={{ fontSize: size, lineHeight: line, height: line, fontFamily: FONT.light, letterSpacing: -size * 0.045, fontVariant: ['tabular-nums'], color: color ?? c.ink }}>{children}</Text>;
}
/** The one big amount of a screen, in whole rupees. Its digits roll when it changes. */
export function Rolling({ paise, color, size = 52 }: { paise: number; color?: ColorValue; size?: number }) {
  const c = useColors();
  const { width, fontScale } = useWindowDimensions();
  const text = formatINR(paise, true);
  const fit = Math.min(size * Math.min(fontScale, 1.3), (width - 56) / (text.length * 0.56));
  const line = Math.round(fit * 1.16);
  const places = text.split('');
  return (
    <View accessible accessibilityLabel={formatINR(paise)} style={{ flexDirection: 'row' }}>
      {/* Counted from the right, so units stay units when the amount grows a digit. */}
      {places.map((ch, i) => {
        const key = places.length - i;
        return /\d/.test(ch) ? <Digit key={key} n={Number(ch)} size={fit} line={line} color={color} /> : <Glyph key={key + ch} size={fit} line={line} color={ch === '₹' ? c.sign : color}>{ch}</Glyph>;
      })}
    </View>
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

/** A bare symbol in the space that lines rows up. Without a colour it is ink. */
export function Tile({ icon, color, size = 28 }: { icon: IconName; color?: string; size?: number }) {
  return <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}><Icon name={icon} size={size * 0.68} color={color} /></View>;
}
export function CategoryTile({ category, size }: { category: Category; size?: number }) {
  return <Tile icon={categoryIcon(category)} color={useTints()(category)} size={size} />;
}

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);
const TOUCH = { duration: 260, dampingRatio: 0.72 };
/** Everything that can be pressed gives a little under the finger and springs back, from wherever it is. */
export function Press({ style, sink = 0.96, dim = 0.7, ...rest }: Omit<PressableProps, 'style'> & { style?: StyleProp<ViewStyle>; /** Size when held. */ sink?: number; /** Opacity when held. */ dim?: number }) {
  const held = useSharedValue(0);
  const give = useAnimatedStyle(() => ({ opacity: 1 - held.value * (1 - dim), transform: [{ scale: 1 - held.value * (1 - sink) }] }));
  return <AnimatedPressable {...rest} onPressIn={() => { held.value = withSpring(1, TOUCH); }} onPressOut={() => { held.value = withSpring(0, TOUCH); }} style={[style, give]} />;
}

/** Words that change in place rise into it. `of` is what they say. */
export function Swap({ of, children, style }: PropsWithChildren<{ of: string; style?: ViewStyle }>) {
  const still = useReducedMotion();
  const shown = useRef(of);
  const t = useSharedValue(1);
  useLayoutEffect(() => {
    if (shown.current === of) return;
    shown.current = of;
    if (!still) { t.value = 0; t.value = withSpring(1, { duration: 480, dampingRatio: 0.9 }); }
  }, [of, still, t]);
  const rise = useAnimatedStyle(() => ({ opacity: t.value, transform: [{ translateY: (1 - t.value) * 8 }] }));
  return <Animated.View style={[style, rise]}>{children}</Animated.View>;
}

type ButtonProps = {
  title: string; onPress: () => void; label?: string; icon?: IconName; busy?: boolean; disabled?: boolean;
  /** `main` is the one action a screen is for and fills the width. */
  kind?: 'main' | 'soft' | 'danger'; on?: boolean;
};
export function Button({ title, onPress, label, icon, kind = 'soft', on, busy, disabled }: ButtonProps) {
  const c = useColors();
  const main = kind === 'main';
  const solid = main || on;
  const color = solid ? c.onInk : kind === 'danger' ? c.fail : c.ink;
  const off = busy || disabled;
  return (
    <Press
      accessibilityRole="button" accessibilityLabel={label ?? title} accessibilityState={{ busy, disabled: off, selected: on }} disabled={off} onPress={onPress}
      hitSlop={main ? 0 : { top: 6, bottom: 6, left: 3, right: 3 }}
      sink={main ? 0.975 : 0.95} style={[
        s.button, main ? { minHeight: 52, paddingHorizontal: 20 } : { minHeight: 34, paddingHorizontal: 14 },
        { backgroundColor: solid ? c.ink : c.paper },
      ]}>
      <View style={[s.inside, { opacity: disabled && !busy ? 0.35 : 1 }]}>
        {busy && <ActivityIndicator size="small" color={color} />}
        <T v={main ? 'heading' : 'label'} color={color} numberOfLines={2} style={{ flexShrink: 1 }}>{title}</T>
        {icon && <Icon name={icon} size={11} color={solid ? c.onInk : c.text3} />}
      </View>
    </Press>
  );
}

/** Liquid Glass where the iPhone has it, a quiet grey where it does not. */
const glass = isLiquidGlassAvailable();
export function Glass({ children, style }: PropsWithChildren<{ style: ViewStyle }>) {
  const c = useColors();
  return glass ? <GlassView isInteractive style={style}>{children}</GlassView> : <View style={[style, { backgroundColor: c.paper }]}>{children}</View>;
}

/** Round button for a bare symbol. */
export function IconButton({ icon, label, onPress, disabled, size = 40 }: { icon: IconName; label: string; onPress: () => void; disabled?: boolean; size?: number }) {
  return (
    // Glass has the iPhone's own give, so nothing is added to it.
    <Press
      accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} disabled={disabled} onPress={onPress} hitSlop={Math.max(0, (44 - size) / 2)}
      sink={glass ? 1 : 0.9} dim={glass ? 1 : 0.7}>
      <Glass style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.3 : 1 }}><Icon name={icon} size={Math.round(size * 0.4)} /></Glass>
    </Press>
  );
}

/** One row of choices that scrolls sideways. A dot carries the colour a choice has elsewhere. */
export function Chips<V extends string | null>({ options, selected, onPick }: { options: { value: V; label: string; color?: string; menu?: boolean; on?: boolean; hint?: string }[]; selected?: V; onPick: (v: V) => void }) {
  const c = useColors();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={{ marginHorizontal: -EDGE, flexGrow: 0 }} contentContainerStyle={{ paddingHorizontal: EDGE, gap: 6 }}>
      {options.map((o) => {
        const on = o.on ?? o.value === selected;
        return (
          <Press
            key={String(o.value)} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={o.label} accessibilityHint={o.hint} onPress={() => onPick(o.value)} hitSlop={{ top: 5, bottom: 5 }}
            sink={0.94} dim={1} style={[s.button, { minHeight: 34, paddingHorizontal: 13, backgroundColor: on ? c.ink : c.paper, transitionProperty: 'backgroundColor', transitionDuration: 220 } as ViewStyle]}>
            {o.color && <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: o.color }} />}
            <T color={on ? c.onInk : c.ink}>{o.label}</T>
            {o.menu && <Icon name={ICONS.menu} size={10} color={on ? c.onInk : c.text3} />}
          </Press>
        );
      })}
    </ScrollView>
  );
}

/** A heading and its rows, straight on the canvas. Space around it does what a box would. */
export function Card({ title, note, right, children, style }: PropsWithChildren<{ title?: string; note?: string; right?: ReactNode; style?: ViewStyle }>) {
  return (
    <View style={{ marginTop: title ? 0 : 16 }}>
      {title && <ListTop title={title} note={note} right={right} />}
      <View style={style}>{children}</View>
    </View>
  );
}
export function ListTop({ title, note, right }: { title: string; note?: string; right?: ReactNode }) {
  const c = useColors();
  return (
    <View style={{ marginTop: 36, marginBottom: 4, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', columnGap: 12 }}>
      <T v="title" accessibilityRole="header">{title}</T>
      {note && <T v="small" num color={c.text3}>{note}</T>}
      {right}
    </View>
  );
}
/** A row of a recycled list. */
export const ListItem = ({ children }: PropsWithChildren<{ first?: boolean; last?: boolean }>) => <>{children}</>;

/** Large text needs the width, so rows stop sharing it with pictures. */
export const useRoomy = () => useWindowDimensions().fontScale < 1.35;

type RowProps = {
  title: string; /** Short facts under the title, set apart by space. */ facts?: (string | undefined)[];
  /** Text at the end, or a <Money>. */ value?: ReactNode; /** Quiet words under the value. */ under?: string;
  /** Usually a Tile. */ tile?: ReactNode; /** Full width under the words: a Meter. */ chart?: ReactNode; /** Anything else at the end. */ end?: ReactNode;
  onPress?: () => void; opens?: boolean; first?: boolean; on?: boolean; label?: string; hint?: string;
};
/** One line of a list. An amount wraps under the name before it is ever cut. Give `label` whenever `value` is not a string. */
export function Row({ title, facts, value, under, tile, chart, end, onPress, opens, first, on, label, hint }: RowProps) {
  const c = useColors();
  const shown = facts?.filter(Boolean);
  return (
    <Press
      accessible accessibilityRole={onPress ? 'button' : undefined} accessibilityState={on === undefined ? undefined : { selected: on }}
      accessibilityLabel={label ?? [title, typeof value === 'string' && value, under, ...(shown ?? [])].filter(Boolean).join(', ')} accessibilityHint={hint} disabled={!onPress} onPress={onPress}
      sink={0.985} dim={0.5} style={[s.row, !!chart && { alignItems: 'flex-start' }]}>
      {chart && tile ? <View style={{ marginVertical: -4 }}>{tile}</View> : tile /* level with the name, not with name and chart together */}
      {/* The rule starts where the words start. */}
      {!first && <View style={{ position: 'absolute', top: 0, right: 0, left: tile ? 40 : 0, height: StyleSheet.hairlineWidth, backgroundColor: c.edge }} />}
      <View style={{ flex: 1, gap: 7 }}>
        <View style={s.wrap}>
          <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: value ? 110 : 0, gap: 1 }}>
            <T numberOfLines={2}>{title}</T>
            {!!shown?.length && <View style={s.facts}>{shown.map((f) => <T key={f} v="mini" num color={c.text3}>{f}</T>)}</View>}
          </View>
          {value !== undefined && (
            <View style={{ marginLeft: 'auto', alignItems: 'flex-end', gap: 1 }}>
              {typeof value === 'string' ? <T num>{value}</T> : value}
              {under && <T v="mini" num color={c.text3}>{under}</T>}
            </View>
          )}
        </View>
        {chart}
      </View>
      {end}
      {opens && <Icon name={ICONS.next} size={11} color={c.sign} />}
    </Press>
  );
}

/** How much of the whole this is, on a track of its own tint. */
export function Meter({ ratio, color }: { ratio: number; color: string }) {
  return (
    <View style={{ height: 6, borderRadius: 3, overflow: 'hidden', backgroundColor: fade(color, 0.16) }}>
      <View style={{ height: 6, minWidth: 6, borderRadius: 3, width: `${Math.min(1, ratio) * 100}%`, backgroundColor: color }} />
    </View>
  );
}

type Action = { title: string; onPress: () => void };
/** Something is wrong: a grey sheet, a symbol, a title, one line, and at most one way out. */
export function Notice({ icon = ICONS.warn, title, children, action, bad }: PropsWithChildren<{ icon?: IconName; title: string; action?: Action; bad?: boolean }>) {
  const c = useColors();
  const color = bad ? c.fail : c.warn;
  return (
    <View style={{ borderRadius: 18, flexDirection: 'row', gap: 10, padding: 14, marginTop: 16, backgroundColor: c.paper }} accessibilityLiveRegion="polite">
      <Tile icon={icon} color={color} />
      <View style={{ flex: 1, gap: 2, alignItems: 'flex-start', justifyContent: 'center' }}>
        <T color={color}>{title}</T>
        {typeof children === 'string' ? <T v="small" color={c.text2}>{children}</T> : children}
        {action && <View style={{ marginTop: 8 }}><Button {...action} /></View>}
      </View>
    </View>
  );
}

/** Empty, error and finished states. */
export function Message({ title, children, action, more }: PropsWithChildren<{ title: string; action?: Action; more?: ReactNode }>) {
  const c = useColors();
  return (
    <View style={{ paddingTop: 32, gap: 6 }}>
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
      <T v="small" color={c.text2} style={{ paddingLeft: 4 }}>{label}</T>
      <TextInput
        {...input} accessibilityLabel={label} placeholderTextColor={c.text3} selectionColor={c.ink} autoCorrect={false}
        style={[{ minHeight: 50, borderRadius: 16, borderWidth: 1, borderColor: error ? c.fail : 'transparent', backgroundColor: c.paper, color: c.ink, paddingHorizontal: 16, paddingVertical: 12, fontFamily: FONT.regular, fontSize: 15 }, style]}
      />
      {error && <T v="small" color={c.fail} style={{ paddingLeft: 4 }} accessibilityLiveRegion="polite">{error}</T>}
    </View>
  );
}

type PickProps<V> = { title: string; note?: string; options: { value: V; label: string; note?: string; tile?: ReactNode }[]; selected?: V; onPick: (v: V) => void; onClose: () => void };
/** One-choice sheet. Render it only while open. */
export function PickSheet<V extends string | null>({ title, note, options, selected, onPick, onClose }: PickProps<V>) {
  const c = useColors();
  return (
    <Modal animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose} allowSwipeDismissal>
      <View style={{ flex: 1, backgroundColor: c.canvas }}>
        <SheetHeader title={title} note={note} onClose={onClose} />
        <FlatList
          data={options} keyExtractor={(o) => String(o.value)} contentContainerStyle={{ paddingHorizontal: EDGE, paddingBottom: 32 }}
          renderItem={({ item, index }) => {
            const on = item.value === selected;
            return (
              <ListItem first={index === 0} last={index === options.length - 1}>
                <Row
                  first={index === 0} title={item.label} facts={[item.note]} tile={item.tile} on={on} end={on && <Icon name={ICONS.check} size={14} />}
                  label={[item.label, item.note].filter(Boolean).join(', ')} onPress={() => { tick(); onPick(item.value); onClose(); }}
                />
              </ListItem>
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
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16, paddingHorizontal: EDGE, paddingTop: 20, paddingBottom: 14 }}>
      <View style={{ flex: 1, gap: 2 }}>
        <T v="title" accessibilityRole="header">{title}</T>
        {note && <T v="small" color={c.text3}>{note}</T>}
      </View>
      <IconButton icon={close === 'Cancel' ? ICONS.close : ICONS.check} label={close} onPress={onClose} size={36} />
    </View>
  );
}

const s = StyleSheet.create({
  button: { borderRadius: 999, paddingVertical: 7, flexDirection: 'row', gap: 7, alignItems: 'center', justifyContent: 'center' },
  inside: { flexDirection: 'row', gap: 7, alignItems: 'center', justifyContent: 'center', flexShrink: 1 },
  row: { minHeight: 52, paddingVertical: 11, flexDirection: 'row', alignItems: 'center', gap: 12 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 12, rowGap: 2 },
  facts: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 10 },
});

/** Two or three figures side by side, held together by space alone. */
export function Stats({ items }: { items: { value: ReactNode; label: string; color?: string; icon?: IconName; say?: string; onPress?: () => void }[] }) {
  const c = useColors();
  const roomy = useRoomy();
  return (
    <View style={{ marginTop: 20, flexDirection: roomy ? 'row' : 'column', gap: 16 }}>
      {items.map(({ value, label, color, icon, say, onPress }) => (
        <Press
          key={label} accessible accessibilityRole={onPress ? 'button' : undefined} accessibilityLabel={say ?? `${label}, ${value}`} disabled={!onPress} onPress={onPress} hitSlop={6}
          style={[{ gap: 3, minHeight: 44 }, roomy && { flex: 1 }]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
            {icon && <Icon name={icon} size={11} color={color ?? c.text3} />}
            <T v="small" color={c.text3}>{label}</T>
          </View>
          <Swap of={say ?? String(value)}>{typeof value === 'string' ? <T v="heading" num numberOfLines={1} adjustsFontSizeToFit>{value}</T> : value}</Swap>
        </Press>
      ))}
    </View>
  );
}
