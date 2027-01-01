import { router, usePathname } from 'expo-router';
import { useState, type PropsWithChildren, type ReactNode } from 'react';
import { Platform, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Flow } from '../analytics.ts';
import { useData } from './data.tsx';
import { day, localDate, monthYear } from './format.ts';
import { EDGE, Icon, Message, Notice, PickSheet, Swap, T } from './kit.tsx';
import { Refresh, Spinner, TABS_ROOM, useClockRoom } from './system';
import { ICONS, useColors } from './theme.ts';

/** Padding every scrolling screen shares. */
export const PAGE = { paddingHorizontal: EDGE, paddingBottom: 40 + TABS_ROOM } as const;

/** Scrolling screen with pull to refresh. */
export function Page({ children }: PropsWithChildren) {
  const { reload, loading, snapshot } = useData();
  const c = useColors();
  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic" keyboardShouldPersistTaps="handled" contentContainerStyle={PAGE} style={{ backgroundColor: c.canvas }}
      refreshControl={<Refresh refreshing={loading && !!snapshot} onRefresh={() => void reload()} tintColor={c.text3} />}>
      {children}
    </ScrollView>
  );
}

/** Keeps the clock readable while a section's first screen, which has no bar, scrolls under it. Put it after the scrolling part. */
export function StatusVeil() {
  const c = useColors();
  return <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: useSafeAreaInsets().top, backgroundColor: c.canvas, opacity: 0.92 }} />;
}

/** Top of a section, which scrolls away: a large title on the centre line, its month under it, and a button at either side. */
export function TopBar({ title, children, left, month }: PropsWithChildren<{ title: string; left?: ReactNode; month?: boolean }>) {
  return (
    <View style={{ marginTop: (Platform.OS === 'web' ? 20 : 8) + useClockRoom(), minHeight: 40, alignItems: 'center', paddingHorizontal: 52 }}>
      <Swap of={title}><T v="stat" accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit style={{ textAlign: 'center' }}>{title}</T></Swap>
      {month && <MonthSwitcher under={title} />}
      <View style={{ position: 'absolute', left: 0, top: 0 }}>{left}</View>
      <View style={{ position: 'absolute', right: 0, top: 0 }}>{children}</View>
    </View>
  );
}

/** Loading, could-not-load and nothing-imported, for any screen that needs transactions. */
export function DataState() {
  const { snapshot, error, loading, reload } = useData();
  const c = useColors();
  if (snapshot) return <Message title="No statements yet" action={{ title: 'Import a statement', onPress: () => router.push('/import') }}>PDF or CSV from your bank.</Message>;
  if (error && !loading) return <Message title="Could not load" action={{ title: 'Try again', onPress: reload }}>{error}</Message>;
  return (
    <View accessible accessibilityLabel="Loading" accessibilityState={{ busy: true }} style={{ paddingTop: 120, alignItems: 'center' }}>
      <Spinner color={c.text3} />
    </View>
  );
}

/** Shown above older amounts when a refresh failed. */
export function StaleNotice() {
  const { error, loadedAt, reload } = useData();
  if (!error) return null;
  const at = new Date(loadedAt);
  const date = localDate(loadedAt);
  return (
    <Notice icon={ICONS.offline} title={`Last updated ${date === localDate() ? 'at' : `${day(date)},`} ${at.getHours()}:${String(at.getMinutes()).padStart(2, '0')}`} action={{ title: 'Try again', onPress: reload }}>
      {error}
    </Notice>
  );
}

/** The month in view, shared by every section. Opens the list of months. */
export function MonthSwitcher({ under }: { under: string }) {
  const c = useColors();
  const { month, months, setMonth } = useData();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Pressable accessibilityRole="button" accessibilityLabel={`${monthYear(month)}. Choose a month`} onPress={() => setOpen(true)} hitSlop={{ top: 8, bottom: 14, left: 24, right: 24 }} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 5, opacity: pressed ? 0.45 : 1 })}>
        <T num color={c.text3}>{monthYear(month).replace(`${under} `, '')}</T>
        <Icon name={ICONS.menu} size={10} color={c.text3} />
      </Pressable>
      {open && <PickSheet title="Month" options={months.map((m) => ({ value: m, label: monthYear(m) }))} selected={month} onPick={setMonth} onClose={() => setOpen(false)} />}
    </>
  );
}

/** Opens matching transactions inside the section the user is already in. */
export function useOpenTransactions() {
  const path = usePathname();
  const base = path.startsWith('/spending') ? '/spending/transactions' : path.startsWith('/invest') ? '/invest/transactions' : path.startsWith('/dashboard') ? '/dashboard/transactions' : '/transactions';
  return (params: { month?: string; category?: string; merchant?: string; flow?: Flow; from?: string; to?: string; account?: string }) => router.push({ pathname: base, params });
}
