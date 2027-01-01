import { router, usePathname } from 'expo-router';
import { useState, type PropsWithChildren } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';
import { useData } from './data.tsx';
import { monthYear } from './format.ts';
import { Button, IconButton, Message, Notice, PickSheet } from './kit.tsx';
import { ICONS, useColors } from './theme.ts';

/** Scrolling screen with pull to refresh. */
export function Page({ children }: PropsWithChildren) {
  const { reload, loading, snapshot } = useData();
  const c = useColors();
  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic" keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 32 }}
      refreshControl={<RefreshControl refreshing={loading && !!snapshot} onRefresh={() => void reload()} tintColor={c.text3} />}>
      {children}
    </ScrollView>
  );
}

/** Loading, could-not-load and nothing-imported, for any screen that needs transactions. */
export function DataState() {
  const { snapshot, error, loading, reload } = useData();
  const c = useColors();
  if (snapshot) return <Message title="No statements yet" action={{ title: 'Import a statement', onPress: () => router.push('/import') }}>PDF or CSV from your bank.</Message>;
  if (error && !loading) return <Message title="Could not load" action={{ title: 'Try again', onPress: reload }}>{error}</Message>;
  return (
    <View accessible accessibilityLabel="Loading" accessibilityState={{ busy: true }} style={{ paddingTop: 12, gap: 12 }}>
      {[32, 72, 56, 260, 180].map((height, i) => <View key={height} style={{ height, width: i < 2 ? '60%' : '100%', borderRadius: i < 2 ? 6 : 10, backgroundColor: c.cell }} />)}
    </View>
  );
}

/** Shown above older amounts when a refresh failed. */
export function StaleNotice() {
  const { error, loadedAt, reload } = useData();
  if (!error) return null;
  const at = new Date(loadedAt);
  return (
    <Notice icon={ICONS.offline} title={`Last updated at ${at.getHours()}:${String(at.getMinutes()).padStart(2, '0')}`} action={{ title: 'Try again', onPress: reload }}>
      {error}
    </Notice>
  );
}

/** Shared by Summary and Analysis, so both always talk about the same month. */
export function MonthSwitcher() {
  const { month, months, earlier, later, setMonth } = useData();
  const [open, setOpen] = useState(false);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 8 }}>
      <View style={{ flex: 1, alignItems: 'flex-start' }}>
        <Button kind="ghost" title={monthYear(month)} icon={ICONS.menu} label={`${monthYear(month)}. Choose a month`} onPress={() => setOpen(true)} />
      </View>
      <IconButton icon={ICONS.back} label="Previous month" disabled={!earlier} onPress={() => setMonth(earlier)} />
      <IconButton icon={ICONS.next} label="Next month" disabled={!later} onPress={() => setMonth(later)} />
      {open && <PickSheet title="Month" options={months.map((m) => ({ value: m, label: monthYear(m) }))} selected={month} onPick={setMonth} onClose={() => setOpen(false)} />}
    </View>
  );
}

/** Opens matching transactions inside the tab the user is already in. */
export function useOpenTransactions() {
  const base = usePathname().startsWith('/analysis') ? '/analysis/transactions' : '/transactions';
  return (params: { month?: string; category?: string; merchant?: string }) => router.push({ pathname: base, params });
}
