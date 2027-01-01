import { router, useLocalSearchParams, useNavigation } from 'expo-router';
import { useDeferredValue, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { Modal, Pressable, ScrollView, TextInput, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { flowOf, formatINR, totals, type Flow } from '../../../analytics.ts';
import { CATEGORIES } from '../../../contract.ts';
import { accountName, useData } from '../../../ui/data.tsx';
import { dayLong, monthYear } from '../../../ui/format.ts';
import { Button, CategoryTile, Chips, EDGE, Icon, IconButton, Message, PickSheet, Row, SheetHeader, T } from '../../../ui/kit.tsx';
import { DataState, Page, StaleNotice, StatusVeil, TopBar } from '../../../ui/page.tsx';
import { FONT, ICONS, useColors, useTints } from '../../../ui/theme.ts';
import { TxnList } from '../../../ui/txns.tsx';

type Filters = { flow: Flow | null; month: string | null; category: string | null; account: string | null };
const NONE: Filters = { flow: null, month: null, category: null, account: null };
const FLOWS = { in: 'Received', spent: 'Spent', invested: 'Invested', moved: 'Moved' };

export default function Activity() {
  const c = useColors();
  const tint = useTints();
  const { snapshot, merchants, names, last4, months } = useData();
  const params = useLocalSearchParams<{ month?: string; flow?: string }>();
  const navigation = useNavigation<{ setParams(p: { month?: string; flow?: string }): void }>();
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState(NONE);
  const [filtering, setFiltering] = useState(false);
  const [choosing, setChoosing] = useState<'month' | 'category' | 'account' | null>(null);

  // Arriving from Home with a month or a kind of money shows that; choosing another filter afterwards still works.
  useEffect(() => {
    const flow = Object.hasOwn(FLOWS, params.flow ?? '') ? (params.flow as Flow) : null;
    if (!params.month && !flow) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- takes them out of the route, once
    setFilters({ ...NONE, month: params.month ?? null, flow });
    setSearch('');
    navigation.setParams({ month: undefined, flow: undefined }); // router.setParams() does not reach this screen, and the same month would not open twice
  }, [params.month, params.flow, navigation]);

  // Typing goes first; the list follows when it can.
  const typed = useDeferredValue(search);
  const shown = useMemo(() => {
    const words = typed.trim().toLowerCase();
    const digits = words.replace(/[₹,\s]/g, '');
    return (snapshot?.txns ?? []).filter((t) =>
      (!filters.flow || flowOf(t) === filters.flow) &&
      (!filters.month || t.date.startsWith(filters.month)) &&
      (!filters.category || t.category === filters.category) &&
      (!filters.account || t.accountId === filters.account) &&
      (!words ||
        (merchants[t.id] ?? '').toLowerCase().includes(words) || t.category.toLowerCase().includes(words) ||
        dayLong(t.date).toLowerCase().includes(words) || (/^\d/.test(digits) && formatINR(t.amountPaise).replace(/[₹,]/g, '').startsWith(digits))));
  }, [snapshot, merchants, filters, typed]);

  if (!snapshot?.txns.length) return <><Page><TopBar title="Activity">{add}</TopBar><DataState /></Page><StatusVeil /></>;

  const choices = {
    month: { title: 'Month', all: 'All months', options: months.map((m) => ({ value: m, label: monthYear(m) })) },
    category: { title: 'Category', all: 'All categories', options: CATEGORIES.map((v) => ({ value: v as string, label: v as string, tile: <CategoryTile category={v} /> })) },
    account: { title: 'Account', all: 'All accounts', options: snapshot.accounts.map((a) => ({ value: a.id, label: accountName(a, { names, last4 }) })) },
  };
  const keys = ['month', 'category', 'account'] as const;
  const picked = (key: (typeof keys)[number]) => choices[key].options.find((o) => o.value === filters[key])?.label;
  const active = keys.flatMap((key) => picked(key) ?? []);
  const dot = { in: tint('Income'), spent: filters.flow === 'spent' ? c.onInk : c.ink, invested: tint('Investments'), moved: tint('Transfers') };
  const sum = totals(shown);

  return (
    <>
      <TxnList
        txns={shown}
        header={
          <>
            <Top search={search} onSearch={setSearch} />
            <View style={{ marginTop: 12 }}>
              <Chips<Flow | null>
                selected={filters.flow} onPick={(flow) => setFilters({ ...filters, flow })}
                options={[{ value: null, label: 'All' }, ...(Object.keys(FLOWS) as Flow[]).map((f) => ({ value: f, label: FLOWS[f], color: dot[f] }))]}
              />
            </View>
            <StaleNotice />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 16 }}>
              <View accessible accessibilityLabel={`${formatINR(sum.in)} in, ${formatINR(sum.out)} out`} style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 14 }}>
                {sum.in > 0 && <T num color={c.in}>{`+${formatINR(sum.in, true)} in`}</T>}
                {sum.out > 0 && <T num>{`${formatINR(sum.out, true)} out`}</T>}
              </View>
              <Button
                title={active.length > 1 ? `${active.length} filters` : active[0] ?? 'Filter'} icon={ICONS.menu} on={active.length > 0}
                label={`Filter by month, category or account${active.length ? `. Now ${active.join(', ')}` : ''}`} onPress={() => setFiltering(true)}
              />
            </View>
          </>
        }
        empty={
          <Message title="No matches" more={Object.values(filters).some(Boolean) && <Button title="Clear filters" onPress={() => setFilters(NONE)} />}>
            {search ? 'Try a merchant, an amount, or a date like 5 Dec.' : undefined}
          </Message>
        }
      />
      <StatusVeil />
      {filtering && (
        <Modal animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setFiltering(false)} allowSwipeDismissal>
          <View style={{ flex: 1, backgroundColor: c.canvas }}>
            <SheetHeader title="Filter" close="Done" onClose={() => setFiltering(false)} />
            <ScrollView contentContainerStyle={{ paddingHorizontal: EDGE, paddingBottom: 32 }}>
              {keys.map((key, i) => <Row key={key} first={i === 0} title={choices[key].title} value={picked(key) ?? 'All'} opens onPress={() => setChoosing(key)} />)}
              {active.length > 0 && <View style={{ marginTop: 20, alignItems: 'center' }}><Button title="Clear" onPress={() => setFilters({ ...NONE, flow: filters.flow })} /></View>}
            </ScrollView>
          </View>
          {choosing && (
            <PickSheet<string | null>
              title={choices[choosing].title} options={[{ value: null, label: choices[choosing].all }, ...choices[choosing].options]}
              selected={filters[choosing]} onPick={(v) => setFilters({ ...filters, [choosing]: v })} onClose={() => setChoosing(null)}
            />
          )}
        </Modal>
      )}
    </>
  );
}

const add = <IconButton icon={ICONS.add} label="Import a statement" onPress={() => router.push('/import')} />;
const SPRING = { duration: 420, dampingRatio: 0.9 };

/** The search button grows into the field, over the title, and shrinks back. */
function Top({ search, onSearch }: { search: string; onSearch: (v: string) => void }) {
  const c = useColors();
  const [open, setOpen] = useState(false);
  const field = useRef<ComponentRef<typeof TextInput>>(null);
  const grown = useSharedValue(0);
  const [width, setWidth] = useState(0);
  const toggle = (on: boolean) => {
    setOpen(on);
    grown.value = withSpring(on ? 1 : 0, SPRING);
    if (on) field.current?.focus();
    else {
      field.current?.blur();
      onSearch('');
    }
  };
  const under = useAnimatedStyle(() => ({ opacity: 1 - grown.value }));
  const over = useAnimatedStyle(() => ({ opacity: Math.min(1, grown.value * 4), width: 40 + grown.value * (width - 40) }));
  return (
    <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      <Animated.View style={under} pointerEvents={open ? 'none' : 'auto'} accessibilityElementsHidden={open} importantForAccessibility={open ? 'no-hide-descendants' : 'auto'}>
        <TopBar title="Activity" left={<IconButton icon={ICONS.search} label="Search" onPress={() => toggle(true)} />}>{add}</TopBar>
      </Animated.View>
      <Animated.View
        pointerEvents={open ? 'auto' : 'none'} accessibilityElementsHidden={!open} importantForAccessibility={open ? 'auto' : 'no-hide-descendants'}
        style={[{ position: 'absolute', left: 0, bottom: -2, height: 44, borderRadius: 22, overflow: 'hidden', flexDirection: 'row', alignItems: 'center', paddingLeft: 13, backgroundColor: c.cell }, over]}>
        <Icon name={ICONS.search} size={15} color={c.text3} />
        <TextInput
          ref={field} accessibilityLabel="Search" placeholder="Merchant, amount or date" placeholderTextColor={c.text3} selectionColor={c.ink} value={search} onChangeText={onSearch} onBlur={() => { if (!search) toggle(false); }}
          autoCapitalize="none" autoCorrect={false} returnKeyType="search" style={{ flex: 1, minWidth: 0, height: 44, paddingHorizontal: 10, fontFamily: FONT.regular, fontSize: 15, color: c.ink }}
        />
        <Pressable accessibilityRole="button" accessibilityLabel="Close search" onPress={() => toggle(false)} style={({ pressed }) => ({ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.5 : 1 })}>
          <Icon name={ICONS.close} size={13} color={c.text2} />
        </Pressable>
      </Animated.View>
    </View>
  );
}
