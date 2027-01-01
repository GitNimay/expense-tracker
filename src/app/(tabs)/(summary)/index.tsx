import { router, Stack } from 'expo-router';
import { useMemo } from 'react';
import { View } from 'react-native';
import { formatINR, monthSummary, topMerchants } from '../../../analytics.ts';
import { Share } from '../../../ui/charts.tsx';
import { useData } from '../../../ui/data.tsx';
import { monthName, monthShort, plural } from '../../../ui/format.ts';
import { Card, Row, Stats, T } from '../../../ui/kit.tsx';
import { DataState, MonthSwitcher, Page, StaleNotice, useOpenTransactions } from '../../../ui/page.tsx';
import { importButton } from '../../../ui/tab-stack.tsx';
import { useColors } from '../../../ui/theme.ts';
import { TxnRow } from '../../../ui/txns.tsx';

export default function Summary() {
  const { snapshot } = useData();
  return (
    <>
      <Stack.Screen options={{ title: 'Summary', headerRight: importButton }} />
      <Page>{snapshot?.txns.length ? <Month /> : <DataState />}</Page>
    </>
  );
}

/** 1 to 18 Dec */
const span = (through: number, month: string) => `${through > 1 ? '1 to ' : ''}${through} ${monthShort(month)}`;
const percent = (ratio: number) => (ratio < 0.01 ? 'under 1%' : `${Math.round(ratio * 100)}%`);

function Month() {
  const c = useColors();
  const { snapshot, merchants, month, asOf } = useData();
  const { txns, imports } = snapshot!;
  const open = useOpenTransactions();
  const { spent, received, byCategory, inProgress, throughDay, previous } = useMemo(() => monthSummary(txns, month, asOf, imports), [txns, month, asOf, imports]);
  const top = useMemo(() => topMerchants(txns, merchants, month), [txns, merchants, month]);
  const recent = useMemo(() => txns.filter((t) => t.date.startsWith(month)).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5), [txns, month]);
  const name = monthName(month);
  const before = previous && (inProgress ? span(throughDay, previous.month) : monthName(previous.month));

  return (
    <>
      <MonthSwitcher />
      <StaleNotice />
      <View style={{ marginTop: 16, marginBottom: 8, gap: 4 }}>
        <T v="stat" adjustsFontSizeToFit numberOfLines={1} accessibilityLabel={`${formatINR(spent)} spent in ${name}`}>{formatINR(spent)}</T>
        <T color={c.text3}>{inProgress ? `Spent so far, ${span(throughDay, month)}` : 'Spent'}</T>
      </View>

      <Stats items={[
        ...(previous ? [previous.change
          ? { value: `${formatINR(Math.abs(previous.change), true)} ${previous.change > 0 ? 'more' : 'less'}`, label: `than ${before}` }
          : { value: 'The same', label: `as ${before}` }] : []),
        { value: formatINR(received, true), label: 'Received' },
      ]} />

      <Card title="Categories">
        {byCategory.map(({ category, spent: amount, share }, i) => (
          <Row
            key={category} first={i === 0} title={category} value={formatINR(amount, true)} chart={<Share ratio={share} />} opens onPress={() => open({ month, category })}
            label={`${category}, ${formatINR(amount)}, ${percent(share)} of spending`} hint="Shows these transactions"
          />
        ))}
        {!byCategory.length && <Row first title="None" />}
      </Card>

      {top.length > 0 && (
        <Card title="Top merchants">
          {top.map((m, i) => (
            <Row
              key={m.merchant} first={i === 0} title={m.merchant} facts={[plural(m.count, 'payment')]} value={formatINR(m.spent, true)} opens
              label={`${m.merchant}, ${formatINR(m.spent)}, ${plural(m.count, 'payment')}`} hint="Shows these transactions" onPress={() => open({ month, merchant: m.merchant })}
            />
          ))}
        </Card>
      )}

      {recent.length > 0 && (
        <Card title="Recent">
          {recent.map((t, i) => <TxnRow key={t.id} t={t} merchant={merchants[t.id]} first={i === 0} />)}
          <Row title={`All of ${name}`} opens onPress={() => router.navigate({ pathname: '/history', params: { month } })} />
        </Card>
      )}
    </>
  );
}
