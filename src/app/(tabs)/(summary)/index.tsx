import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { GestureDetector, usePanGesture, useTapGesture, useSimultaneousGestures } from 'react-native-gesture-handler';
import Animated, { useAnimatedScrollHandler, useSharedValue, withSpring } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { formatINR, monthSummary } from '../../../analytics.ts';
import type { Category } from '../../../contract.ts';
import { Bloom, type Bar } from '../../../ui/bloom';
import { BAR_HIGH } from '../../../ui/bloom-size.ts';
import { useData } from '../../../ui/data.tsx';
import { monthName, monthShort } from '../../../ui/format.ts';
import { CategoryTile, EDGE, IconButton, Money, Rolling, Row, Stats, Swap, T, Tile } from '../../../ui/kit.tsx';
import { DataState, Page, PAGE, StaleNotice, StatusVeil, TopBar, useOpenTransactions } from '../../../ui/page.tsx';
import { tick } from '../../../ui/haptics.ts';
import { Refresh } from '../../../ui/system';
import { ICONS, useColors, useDark, useTints } from '../../../ui/theme.ts';

const settings = <IconButton icon={ICONS.settings} label="Settings" onPress={() => router.push('/settings')} />;
const add = <IconButton icon={ICONS.add} label="Import a statement" onPress={() => router.push('/import')} />;

export default function Home() {
  const { snapshot } = useData();
  return (
    <>
      {snapshot?.txns.length ? <Month /> : <Page><TopBar title="Home" left={settings}>{add}</TopBar><DataState /></Page>}
      <StatusVeil />
    </>
  );
}

/** 1 to 18 Dec */
const span = (through: number, month: string) => `${through > 1 ? '1 to ' : ''}${through} ${monthShort(month)}`;
const percent = (ratio: number) => (ratio < 0.01 ? 'under 1%' : `${Math.round(ratio * 100)}%`);
const SHOWN = 5;
const REST = 'Everything else';

function Month() {
  const c = useColors();
  const dark = useDark();
  const tint = useTints();
  const { width } = useWindowDimensions();
  const { snapshot, month, asOf, earlier, later, setMonth, reload, loading } = useData();
  const { txns, imports } = snapshot!;
  const open = useOpenTransactions();
  const { spent, received, invested, moved, byCategory, inProgress, throughDay, previous } = useMemo(() => monthSummary(txns, month, asOf, imports), [txns, month, asOf, imports]);

  const total = byCategory.reduce((n, x) => n + x.spent, 0);
  const parts = useMemo(
    () => byCategory.map((x) => ({ key: x.category, color: tint(x.category), share: x.spent / total })),
    [byCategory, total, dark], // eslint-disable-line react-hooks/exhaustive-deps -- tint changes only with the mode
  );
  const radius = Math.min(width - 88, 300) / 2;
  const [top, setTop] = useState(0); // of the bloom's box, inside the scrolling content
  const [rows, setRows] = useState<Record<number, number>>({}); // bottom edge of each line: by line and not by category, as a row that only moves reports no layout
  const [height, setHeight] = useState(0);
  const inset = EDGE + 40;
  const few = byCategory.length <= SHOWN + 1;
  const rest = byCategory.slice(SHOWN);
  const left = (key: 'spent' | 'share') => rest.reduce((n, x) => n + x[key], 0);
  const list: { category: Category | typeof REST; spent: number; share: number }[] = few ? byCategory : [...byCategory.slice(0, SHOWN), { category: REST, spent: left('spent'), share: left('share') }];
  const [listTop, setListTop] = useState(0);
  const bars = useMemo<Bar[]>(() => {
    const until = (n: number) => Math.min(1, list.slice(0, n).reduce((sum, x) => sum + x.spent, 0) / total);
    return listTop && list.every((_, i) => rows[i]) ? list.map((_, i) => ({ y: listTop + rows[i] - 11 - BAR_HIGH, from: until(i), to: until(i + 1) })) : [];
  }, [parts, rows, listTop]); // eslint-disable-line react-hooks/exhaustive-deps -- list and total follow parts

  const scroll = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((e) => { scroll.value = e.contentOffset.y + (e.contentInset?.top ?? 0); });
  const pickedAt = useSharedValue(-1);
  const finger = useSharedValue({ x: -1, y: 0 });
  const tapped = useSharedValue({ x: 0, y: 0, n: 0 });
  const pull = useSharedValue(0);

  const [picked, setPicked] = useState<{ month: string; key: string } | null>(null);
  const ring = picked?.month === month ? byCategory.find((x) => x.category === picked.key) : undefined;
  const pick = (key: string | null) => {
    pickedAt.value = key === null ? -1 : parts.findIndex((x) => x.key === key);
    setPicked(key === null ? null : { month, key });
  };
  /** Which ring a touch is on: the parts are laid from the centre outwards, each as large as its share. */
  const tapAt = (x: number, y: number) => {
    const at = (Math.hypot(x - width / 2, y - radius) / radius) ** 2;
    let until = 0;
    const hit = at > 1.05 ? undefined : parts.find((k) => (until += k.share) >= at) ?? parts.at(-1);
    tick();
    pick(!hit || hit.key === ring?.category ? null : hit.key);
  };
  const go = (to: string | null) => { if (to) { tick(); pick(null); setMonth(to); } };

  const touch = (e: { x: number; y: number }) => { 'worklet'; finger.value = { x: e.x, y: e.y + top }; };
  const pan = usePanGesture({
    activeOffsetX: [-14, 14], failOffsetY: [-10, 10],
    onBegin: touch,
    onUpdate: (e) => { 'worklet'; touch(e); pull.value = e.translationX; },
    onDeactivate: (e) => {
      'worklet';
      if (Math.abs(e.translationX) > 56 || Math.abs(e.velocityX) > 500) scheduleOnRN(go, e.translationX > 0 ? earlier : later);
    },
    onFinalize: () => { 'worklet'; finger.value = { x: -1, y: 0 }; pull.value = withSpring(0, { mass: 1, stiffness: 140, damping: 18 }); },
  });
  const tap = useTapGesture({ onDeactivate: (e) => { 'worklet'; tapped.value = { x: e.x, y: e.y + top, n: tapped.value.n + 1 }; scheduleOnRN(tapAt, e.x, e.y); } });
  const gesture = useSimultaneousGestures(pan, tap);

  const before = previous && (inProgress ? span(throughDay, previous.month) : monthName(previous.month));
  const flows = [
    { label: 'Received', paise: received, color: tint('Income'), icon: ICONS.in, flow: 'in' as const },
    { label: 'Invested', paise: invested, color: tint('Investments'), icon: ICONS.invest, flow: 'invested' as const },
    { label: 'Moved', paise: moved, color: undefined, icon: ICONS.moved, flow: 'moved' as const },
  ];

  return (
    <Animated.ScrollView
      onScroll={onScroll} scrollEventThrottle={16} contentInsetAdjustmentBehavior="automatic" showsVerticalScrollIndicator={false} style={{ backgroundColor: c.canvas }} contentContainerStyle={PAGE}
      onContentSizeChange={(_, h) => setHeight(h)} refreshControl={<Refresh refreshing={loading} onRefresh={() => void reload()} tintColor={c.text3} />}>
      {/* First, so that it is drawn behind the words. */}
      {height > 0 && top > 0 && parts.length > 0 && (
        <Bloom
          parts={parts} bars={bars} barX={inset} barWidth={width - inset - EDGE} width={width} height={height} cx={width / 2} cy={top + radius} radius={radius} dark={dark}
          scroll={scroll} picked={pickedAt} finger={finger} tapped={tapped} pull={pull}
        />
      )}
      <TopBar title={monthName(month)} month left={settings}>{add}</TopBar>
      <StaleNotice />

      {/* Measured out here: on iOS the detector is a view of its own, in which its child is always at 0. */}
      <View onLayout={(e) => setTop(e.nativeEvent.layout.y)} style={{ marginTop: 16, marginHorizontal: -EDGE }}>
      <GestureDetector gesture={gesture}>
        <View
          accessible accessibilityRole="adjustable" accessibilityLabel={`Spending by category. ${list.map((x) => `${x.category} ${percent(x.share)}`).join(', ')}`}
          accessibilityHint="Changes the month" accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]} onAccessibilityAction={(e) => go(e.nativeEvent.actionName === 'increment' ? later : earlier)}
          style={{ height: radius * 2 }}
        />
      </GestureDetector>
      </View>

      <View style={{ alignItems: 'center', marginTop: 24, gap: 4 }} accessible accessibilityLiveRegion="polite" accessibilityLabel={ring ? `${ring.category}, ${formatINR(ring.spent)}` : `${formatINR(spent)} spent`}>
        <Rolling paise={ring?.spent ?? spent} />
        <T v="small" num color={c.text3}>
          {ring ? `${ring.category}, ${percent(ring.share)}` : !previous ? `Spent${inProgress ? ` ${span(throughDay, month)}` : ''}` : previous.change
            ? <><T v="small" num color={previous.change > 0 ? c.warn : c.in}>{`${formatINR(Math.abs(previous.change), true)} ${previous.change > 0 ? 'more' : 'less'}`}</T>{` than ${before}`}</>
            : `The same as ${before}`}
        </T>
      </View>

      <View style={{ marginTop: 4 }}>
        <Stats items={flows.map(({ label, paise, color, icon, flow }) => ({ label, color, icon, say: `${label}, ${formatINR(paise)}`, value: <Money v="heading" paise={paise} whole />, onPress: () => open({ month, flow }) }))} />
      </View>

      <View style={{ marginTop: 28 }} onLayout={(e) => setListTop(e.nativeEvent.layout.y)}>
        {list.map(({ category, spent: amount, share }, i) => (
          <View key={i} onLayout={(e) => { const { y, height: h } = e.nativeEvent.layout; setRows((all) => ({ ...all, [i]: y + h })); }}>
            <Row
              first={i === 0} title={category} value={<Swap of={`${category} ${amount}`}><Money paise={amount} whole /></Swap>}
              tile={category === REST ? <Tile icon={ICONS.more} color={c.text3} /> : <CategoryTile category={category} />} onPress={() => (category === REST ? router.navigate('/spending') : open({ month, category }))}
              chart={<View style={{ height: BAR_HIGH }} />} label={`${category}, ${formatINR(amount)}, ${percent(share)} of spending`} hint={category === REST ? 'Opens Spending' : 'Shows these transactions'}
            />
          </View>
        ))}
      </View>
    </Animated.ScrollView>
  );
}
