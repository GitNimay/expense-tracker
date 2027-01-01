import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { cumulative, formatINR, monthSummary, recurringPayments } from '../../../analytics.ts';
import { Pace, PixelBar, PixelColumns } from '../../../ui/charts.tsx';
import { useData } from '../../../ui/data.tsx';
import { day, monthName, monthShort } from '../../../ui/format.ts';
import { Card, CategoryTile, Message, Money, Rolling, Row, T } from '../../../ui/kit.tsx';
import { DataState, Page, StaleNotice, StatusVeil, TopBar, useOpenTransactions } from '../../../ui/page.tsx';
import { categoryIcon, ICONS, useColors, useTints } from '../../../ui/theme.ts';

/** What was spent, and only that: investments, transfers and income are never counted here. */
export default function Spending() {
  const { snapshot } = useData();
  const ready = !!snapshot?.txns.length;
  return (
    <>
      <Page>
        <TopBar title="Spending" month={ready} />
        {ready ? <Month /> : <DataState />}
      </Page>
      <StatusVeil />
    </>
  );
}

const REST = 'Everything else';
const EVERY = { weekly: 'Weekly', fortnightly: 'Every 2 weeks', monthly: 'Monthly' };
/** 1 to 18 Dec */
const span = (through: number, month: string) => `${through > 1 ? '1 to ' : ''}${through} ${monthShort(month)}`;
const percent = (ratio: number) => (ratio < 0.01 ? 'under 1%' : `${Math.round(ratio * 100)}%`);
const apart = (change: number) => (change ? `${formatINR(Math.abs(change), true)} ${change > 0 ? 'more' : 'less'}` : 'the same');

function Month() {
  const c = useColors();
  const tint = useTints();
  const { width } = useWindowDimensions();
  const { snapshot, merchants, month, asOf } = useData();
  const { txns, imports } = snapshot!;
  const open = useOpenTransactions();
  const [category, setCategory] = useState<string | null>(null);
  const [held, setHeld] = useState<number | null>(null); // the day under the finger

  const { spent, byCategory, inProgress, throughDay, previous } = useMemo(() => monthSummary(txns, month, asOf, imports), [txns, month, asOf, imports]);
  const last = previous?.month;
  /** Each category over the same days of the month before. */
  const before = useMemo(() => {
    if (!last) return null;
    const sameDays = inProgress ? txns.filter((t) => Number(t.date.slice(8)) <= throughDay) : txns;
    return new Map(monthSummary(sameDays, last, asOf, imports).byCategory.map((x) => [x.category, x.spent]));
  }, [txns, last, inProgress, throughDay, asOf, imports]);
  const now = useMemo(() => cumulative(txns, month).slice(0, throughDay), [txns, month, throughDay]);
  const dashed = useMemo(() => (last ? cumulative(txns, last) : undefined), [txns, last]);
  /** Those still running in this month, as it was known then. */
  const repeating = useMemo(
    () => recurringPayments(txns.filter((t) => t.date.slice(0, 7) <= month), merchants).filter((r) => r.nextDate.slice(0, 7) >= month),
    [txns, merchants, month],
  );

  const at = Math.min(held ?? now.length - 1, now.length - 1);
  // A finished month is set against the whole one before, whichever is longer; a day against the same day.
  const whole = !inProgress && at === now.length - 1;
  const then = dashed && (whole ? dashed.length - 1 : Math.min(at, dashed.length - 1));
  const change = then === undefined ? 0 : now[at] - dashed![then];
  const sign = (by: number) => (by > 0 ? c.warn : c.in);
  const line = previous ? sign(previous.change) : c.ink; // the month's own, whichever day is held
  const against = then === undefined ? '' : `${change ? ' than' : ' as'} ${whole ? monthName(last!) : `${then ? '1 to ' : ''}${then + 1} ${monthShort(last!)}`}`;
  const words = apart(change);

  // As many columns as stay wide enough to read and touch; the smallest categories share the last one, so the chart is the whole month.
  const most = width < 360 ? 6 : 7;
  const big = byCategory.length > most ? byCategory.slice(0, most - 1) : byCategory;
  const small = byCategory.slice(big.length);
  const columns = big.map((x) => ({ key: x.category as string, icon: categoryIcon(x.category), value: x.spent, share: x.share, color: tint(x.category) }));
  if (small.length) columns.push({ key: REST, icon: ICONS.more, value: small.reduce((n, x) => n + x.spent, 0), share: small.reduce((n, x) => n + x.share, 0), color: tint('Other') });
  const one = columns.find((x) => x.key === category); // a pick outlives the month if the category does
  const when = inProgress ? span(throughDay, month) : monthName(month);

  if (!spent && !txns.some((t) => t.date.startsWith(month))) return <><StaleNotice /><Message title={`No statement for ${monthName(month)}`} action={{ title: 'Import a statement', onPress: () => router.push('/import') }} /></>;
  return (
    <>
      <StaleNotice />
      <View style={{ marginTop: 28, marginBottom: 20 }} accessibilityLiveRegion="polite">
        {/* A column lends the one figure its own amount, and touching it again gives the month back. */}
        <Rolling paise={one?.value ?? spent} />
        <T v="small" num color={c.text3}>{one ? `${one.key}, ${percent(one.share)} of spending` : `Spent ${inProgress ? '' : 'in '}${when}`}</T>
      </View>

      {spent > 0 && (
        <>
          <PixelColumns
            stacks={columns.map((x) => ({ ...x, name: x.key, label: `${x.key}, ${formatINR(x.value)}, ${percent(x.share)} of spending` }))}
            selected={one?.key} onSelect={(key) => setCategory(key === category ? null : key)}
          />
          <View style={{ marginTop: 40, gap: 6 }}>
            {!last ? <T v="small" color={c.text3}>Running total</T> : (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: 12 }}>
                <T v="small" num color={c.text3}><T v="small" num color={sign(change)}>{words[0].toUpperCase() + words.slice(1)}</T>{against}</T>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <View style={{ flexDirection: 'row', gap: 3 }}>{[0, 1, 2].map((i) => <View key={i} style={{ width: 4, height: 1.5, borderRadius: 1, backgroundColor: c.sign }} />)}</View>
                  <T v="small" color={c.text3}>{monthShort(last)}</T>
                </View>
              </View>
            )}
            <Pace
              now={now} before={dashed} color={line} at={at} onMove={setHeld} mark={held === null ? undefined : `${at + 1} ${monthShort(month)}, ${formatINR(now[at], true)}`} label={`Running total of ${monthName(month)}${last ? ` against ${monthName(last)}` : ''}`}
              value={`${at + 1} ${monthName(month)}, ${formatINR(now[at])}${last ? `, ${words}${against}` : ''}`}
            />
          </View>

          <Card title="Categories" note={last && `Against ${inProgress ? span(throughDay, last) : monthName(last)}`}>
            {byCategory.map(({ category: name, spent: amount, share }, i) => {
              const was = before?.get(name);
              const under = before ? (was ? apart(amount - was) : 'new') : undefined;
              return (
                <Row
                  key={name} first={i === 0} title={name} tile={<CategoryTile category={name} />} value={<Money paise={amount} whole />} under={under} facts={[percent(share)]} chart={<PixelBar ratio={amount / byCategory[0].spent} color={tint(name)} />}
                  onPress={() => open({ month, category: name })} label={`${name}, ${formatINR(amount)}, ${percent(share)} of spending${under ? `, ${under}` : ''}`} hint="Shows these transactions"
                />
              );
            })}
          </Card>
        </>
      )}

      {repeating.length > 0 && (
        <Card title="Repeating">
          {repeating.map((r, i) => {
            const next = r.nextDate > asOf ? `next ${day(r.nextDate)}` : `last ${day(r.lastDate)}`;
            return (
              <Row
                key={r.merchant + r.amountPaise} first={i === 0} title={r.merchant} tile={<CategoryTile category={r.category} />} facts={[EVERY[r.cadence]]} value={<Money paise={r.amountPaise} whole />} under={next}
                label={`${r.merchant}, ${formatINR(r.amountPaise)}, ${EVERY[r.cadence]}, ${next}`}
              />
            );
          })}
        </Card>
      )}
    </>
  );
}
