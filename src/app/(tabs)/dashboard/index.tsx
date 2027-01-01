import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { between, categoryChanges, extremes, formatINR, monthPeriods, statementPeriods, type Period } from '../../../analytics.ts';
import { PixelColumns } from '../../../ui/charts.tsx';
import { accountName, bankName, useData } from '../../../ui/data.tsx';
import { monthName, monthShort, monthYear, range } from '../../../ui/format.ts';
import { Button, Card, CategoryTile, Hero, Money, Row, Segments, Stats, T } from '../../../ui/kit.tsx';
import { DataState, Page, StaleNotice, StatusVeil, TopBar, useOpenTransactions } from '../../../ui/page.tsx';
import { ICONS, useColors } from '../../../ui/theme.ts';

/** Every month, or every statement, side by side: which took the most, which the least, and what made the difference. */
export default function Dashboard() {
  const { snapshot } = useData();
  return (
    <>
      <Page>
        <TopBar title="Dashboard" />
        {snapshot?.txns.length ? <Compare /> : <DataState />}
      </Page>
      <StatusVeil />
    </>
  );
}

const CHANGES = 6;
const apart = (change: number) => (change ? `${formatINR(Math.abs(change), true)} ${change > 0 ? 'more' : 'less'}` : 'the same');

function Compare() {
  const c = useColors();
  const { snapshot, asOf, names, last4 } = useData();
  const { txns, imports, accounts } = snapshot!;
  const open = useOpenTransactions();
  const [by, setBy] = useState<'month' | 'statement'>('month');
  const [picked, setPicked] = useState<string | null>(null);

  const monthly = by === 'month' || imports.length < 2;
  const periods = useMemo(() => (monthly ? monthPeriods(txns, asOf, imports) : statementPeriods(txns, imports)), [monthly, txns, asOf, imports]);
  const { highest, lowest, average, averaged, known } = useMemo(() => extremes(periods), [periods]);
  const one = periods.find((p) => p.key === picked);

  const unit = monthly ? 'month' : 'statement';
  /** December, or 1 to 30 Nov */
  const name = (p: { from: string; to: string }) => (monthly && p.to.slice(8) >= '28' ? monthName(p.from) : range(p.from, p.to));
  /** Statements of two banks share their days, so the bank goes first: HDFC Sep. */
  const short = (p: { from: string; to: string; accountId?: string }) => {
    const account = !monthly && accounts.length > 1 && accounts.find((a) => a.id === p.accountId);
    return account ? `${bankName(account)} ${monthShort(p.to)}` : name(p);
  };
  const rank = (p: Period) => (p === highest ? 'Highest' : p === lowest ? 'Lowest' : undefined);
  const color = (p: Period) => (p === highest ? c.high : p === lowest ? c.low : c.sign);
  const sign = (change: number) => (change > 0 ? c.warn : c.in);
  const pick = (key: string) => setPicked(key === picked ? null : key);

  // The one picked against the one before it; otherwise the highest against the lowest.
  const [now, was] = one ? [one, one.before] : [highest, lowest];
  const changes = now && was ? categoryChanges(between(txns, now), between(txns, was)).slice(0, CHANGES) : [];

  const columns = periods.map((p) => ({
    key: p.key, name: periods.length > 7 ? monthShort(p.to)[0] : monthShort(p.to), noData: p.noData, value: p.spent, color: color(p),
    label: [monthly ? monthYear(p.from) : name(p), p.noData ? 'no statement' : `${formatINR(p.spent)} spent`, rank(p)].filter(Boolean).join(', '),
  }));

  return (
    <>
      <StaleNotice />
      {imports.length > 1 && (
        <View style={{ marginTop: 16 }}>
          <Segments selected={by} onPick={(v) => { setBy(v); setPicked(null); }} options={[{ value: 'month', label: 'Months' }, { value: 'statement', label: 'Statements' }]} />
        </View>
      )}

      {one?.noData ? <T v="title" style={{ textAlign: 'center', marginVertical: 48 }}>{`No statement for ${name(one)}`}</T> : (
        <Hero paise={one?.spent ?? average}>
          {!one ? (known > 1 ? `Average of ${averaged} ${averaged < known ? 'full ' : ''}${unit}${averaged > 1 ? 's' : ''}` : `Spent in ${name(periods[0])}`) : one.before
            ? <>{`${name(one)}, `}<T v="small" num color={sign(one.spent - one.before.spent)}>{apart(one.spent - one.before.spent)}</T>{` ${one.spent === one.before.spent ? 'as' : 'than'} ${name(one.before)}`}</>
            : `Spent in ${name(one)}`}
        </Hero>
      )}

      <PixelColumns stacks={columns} selected={one?.key} onSelect={pick} />

      {highest && lowest ? (
        <Stats items={[
          ...[highest, lowest].map((p) => ({ label: rank(p)!, color: color(p), icon: p === highest ? ICONS.up : ICONS.down, say: `${rank(p)}, ${name(p)}, ${formatINR(p.spent)}`, value: <><Money v="heading" paise={p.spent} whole /><T v="mini" num color={c.text3}>{short(p)}</T></>, onPress: () => pick(p.key) })),
          { label: 'Apart', icon: ICONS.apart, say: `${formatINR(highest.spent - lowest.spent)} apart`, value: <Money v="heading" paise={highest.spent - lowest.spent} whole /> },
        ]} />
      ) : (
        <View style={{ marginTop: 24, gap: 12, alignItems: 'center' }}>
          <T v="small" color={c.text3} style={{ textAlign: 'center' }}>{`One more full ${unit} shows the highest and the lowest.`}</T>
          <Button title="Import a statement" onPress={() => router.push('/import')} />
        </View>
      )}

      {changes.length > 0 && (
        <Card title="What changed" note={`${short(now!)} against ${short(was!)}`}>
          {changes.map(({ category, spent, was: before, change }, i) => (
            <Row
              key={category} first={i === 0} title={category} tile={<CategoryTile category={category} />} value={<Money paise={change} whole plus={change > 0} color={sign(change)} />} under={`${formatINR(before, true)} to ${formatINR(spent, true)}`}
              label={`${category}, ${apart(change)}, from ${formatINR(before)} to ${formatINR(spent)}`}
            />
          ))}
        </Card>
      )}

      <Card title={monthly ? 'Month by month' : 'Statement by statement'}>
        {[...periods].reverse().map((p, i) => {
          const change = p.before && p.spent - p.before.spent;
          const account = p.accountId && accountName(accounts.find((a) => a.id === p.accountId), { names, last4 });
          return (
            <Row
              key={p.key} first={i === 0} title={monthly ? monthYear(p.from) : name(p)} facts={[account, rank(p), monthly && p.partial && !p.noData ? 'Not the whole month' : undefined].filter((f) => f !== '')} value={p.noData ? 'No statement' : <Money paise={p.spent} whole />}
              under={change === null ? undefined : apart(change)} onPress={p.noData ? undefined : () => open(monthly ? { month: p.key, flow: 'spent' } : { from: p.from, to: p.to, account: p.accountId, flow: 'spent' })} hint={p.noData ? undefined : 'Shows these transactions'}
              label={[monthly ? monthYear(p.from) : name(p), account, p.noData ? 'no statement' : formatINR(p.spent), rank(p), change !== null && `${apart(change)} ${change ? 'than' : 'as'} ${name(p.before!)}`].filter(Boolean).join(', ')}
            />
          );
        })}
      </Card>
    </>
  );
}
