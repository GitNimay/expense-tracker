import { Stack, useLocalSearchParams } from 'expo-router';
import { useMemo } from 'react';
import { View } from 'react-native';
import { between, flowOf, formatINR, totals, type Flow } from '../../../analytics.ts';
import { useData } from '../../../ui/data.tsx';
import { monthYear, plural, range } from '../../../ui/format.ts';
import { Message, Money, Stats, T } from '../../../ui/kit.tsx';
import { DataState, Page } from '../../../ui/page.tsx';
import { ICONS, useColors, useTints } from '../../../ui/theme.ts';
import { TxnList } from '../../../ui/txns.tsx';

const FLOWS: Record<Flow, string> = { in: 'Received', spent: 'Spent', invested: 'Invested', moved: 'Moved' };

/** The transactions behind one figure: a category, a merchant or a kind of money, in one month, one statement or all of them. */
export default function Transactions() {
  const c = useColors();
  const tint = useTints();
  const { snapshot, merchants } = useData();
  const { month = '', category, merchant, flow, from = '', to = '9999', account } = useLocalSearchParams<{ month?: string; category?: string; merchant?: string; flow?: Flow; from?: string; to?: string; account?: string }>();
  const txns = useMemo(
    () => between(snapshot?.txns ?? [], { from, to, accountId: account }).filter((t) => t.date.startsWith(month) && (!category || t.category === category) && (!merchant || merchants[t.id] === merchant) && (!flow || flowOf(t) === flow)),
    [snapshot, merchants, month, category, merchant, flow, from, to, account],
  );
  const sum = totals(txns);
  const title = merchant ?? category ?? (flow ? FLOWS[flow] : 'Transactions');
  const facts = [plural(txns.length, 'transaction'), month ? monthYear(month) : from && range(from, to)].filter(Boolean).join(', ');
  if (!snapshot) return <><Stack.Screen options={{ title }} /><Page><DataState /></Page></>;
  return (
    <>
      <Stack.Screen options={{ title }} />
      <TxnList
        txns={txns}
        header={txns.length ? (
          <>
            <View style={{ alignItems: 'center', paddingTop: 20, paddingBottom: 8, gap: 2 }} accessible accessibilityLabel={`${formatINR(sum.in)} in, ${formatINR(sum.out)} out`}>
              <T v="small" num color={c.text3}>{facts}</T>
              <Money v="hero" paise={sum.out || sum.in} plus={!sum.out} color={sum.out ? undefined : c.in} />
            </View>
            {sum.in > 0 && sum.out > 0 && (
              <Stats items={[
                { label: 'Out', icon: ICONS.out, say: `Out, ${formatINR(sum.out)}`, value: <Money v="heading" paise={sum.out} whole /> },
                { label: 'In', icon: ICONS.in, color: tint('Income'), say: `In, ${formatINR(sum.in)}`, value: <Money v="heading" paise={sum.in} whole plus color={c.in} /> },
                { label: sum.out >= sum.in ? 'Net out' : 'Net in', icon: ICONS.moved, say: `Net, ${formatINR(Math.abs(sum.out - sum.in))}`, value: <Money v="heading" paise={Math.abs(sum.out - sum.in)} whole /> },
              ]} />
            )}
          </>
        ) : undefined}
        empty={<Message title="None">{month ? `${title}, ${monthYear(month)}` : title}</Message>}
      />
    </>
  );
}
