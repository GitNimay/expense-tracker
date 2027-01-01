import { Stack } from 'expo-router';
import { useMemo, useState } from 'react';
import { addMonths, biggestExpenses, dailySpending, formatINR, monthlyTrend, monthSummary, recurringPayments, unusualIncreases } from '../../../analytics.ts';
import { Columns, MiniColumns } from '../../../ui/charts.tsx';
import { useData } from '../../../ui/data.tsx';
import { day, monthName, monthShort, plural } from '../../../ui/format.ts';
import { Card, Row } from '../../../ui/kit.tsx';
import { DataState, MonthSwitcher, Page, StaleNotice, useOpenTransactions } from '../../../ui/page.tsx';
import { importButton } from '../../../ui/tab-stack.tsx';
import { TxnRow } from '../../../ui/txns.tsx';

export default function Analysis() {
  const { snapshot } = useData();
  return (
    <>
      <Stack.Screen options={{ title: 'Analysis', headerRight: importButton }} />
      <Page>{snapshot?.txns.length ? <Month /> : <DataState />}</Page>
    </>
  );
}

const SPAN = 6;

function Month() {
  const { snapshot, merchants, month, months, setMonth, asOf } = useData();
  const { txns, imports } = snapshot!;
  const open = useOpenTransactions();
  const newest = months[0];
  const oldest = months.at(-1)!;

  // The chart keeps still while the month moves inside it, and slides only when the month is older than what it shows.
  const end = month > addMonths(newest, -SPAN) ? newest : addMonths(month, SPAN - 1);
  const trend = useMemo(() => monthlyTrend(txns, end, SPAN, asOf, imports).filter((p) => p.month >= oldest), [txns, end, asOf, oldest, imports]);

  const perMonth = useMemo(
    () => Array.from({ length: SPAN }, (_, i) => addMonths(month, i - SPAN + 1)).filter((m) => m >= oldest).map((m) => monthSummary(txns, m, asOf, imports)),
    [txns, month, asOf, oldest, imports],
  );
  const current = perMonth.at(-1)!;
  const spentOn = (s: typeof current | undefined, category: string) => s?.byCategory.find((x) => x.category === category)?.spent ?? 0;

  const daily = useMemo(() => dailySpending(txns, month), [txns, month]);
  const peak = daily.reduce((best, d, i) => (d.spent > daily[best].spent ? i : best), 0);
  const [pickedDay, setPickedDay] = useState({ month: '', index: 0 }); // counts only in the month it was picked in
  const shownDay = pickedDay.month === month ? pickedDay.index : peak;

  const biggest = useMemo(() => biggestExpenses(txns, month), [txns, month]);
  const unusual = useMemo(() => unusualIncreases(txns, month, imports), [txns, month, imports]);
  const recurring = useMemo(
    () => recurringPayments(txns.filter((t) => t.date.slice(0, 7) <= month), merchants).filter((r) => r.lastDate.slice(0, 7) >= addMonths(month, -1)),
    [txns, merchants, month],
  );

  return (
    <>
      <MonthSwitcher />
      <StaleNotice />

      {unusual.length > 0 && (
        <Card title="Higher than usual">
          {unusual.map((u, i) => (
            <Row
              key={u.category} first={i === 0} title={u.category} value={formatINR(u.spent, true)} opens hint="Shows these transactions" onPress={() => open({ month, category: u.category })}
              facts={[u.average ? `${formatINR(u.spent - u.average, true)} over the 3-month average` : 'None in the 3 months before']}
            />
          ))}
        </Card>
      )}

      <Columns
        title="Months" values={trend.map((p) => p.spent)} selected={Math.max(0, trend.findIndex((p) => p.month === month))}
        onSelect={(i) => setMonth(trend[i].month)} tick={(i) => monthShort(trend[i].month)}
        name={(i) => `${monthShort(trend[i].month)} ${trend[i].month.slice(0, 4)}${trend[i].noData ? ', no statement' : trend[i].inProgress ? ' so far' : ''}`}
      />

      <Columns
        title="Days" values={daily.map((d) => d.spent)} selected={shownDay} onSelect={(index) => setPickedDay({ month, index })}
        name={(i) => day(daily[i].date) + (current.inProgress && i + 1 > current.throughDay ? ', no data yet' : '')}
        tick={(i) => (i === 0 || (i + 1) % 5 === 0 ? String(i + 1) : null)}
      />

      <Card title="Category trends" note={perMonth.length > 1 ? plural(perMonth.length, 'month') : undefined}>
        {current.byCategory.map(({ category, spent }, i) => {
          const before = perMonth.at(-2);
          return (
            <Row
              key={category} first={i === 0} title={category} value={formatINR(spent, true)} opens hint="Shows these transactions" onPress={() => open({ month, category })}
              label={`${category}, ${formatINR(spent)}${before && current.previous ? `. ${monthName(before.month)}, ${formatINR(spentOn(before, category))}` : ''}`}
              chart={before && <MiniColumns values={perMonth.map((s) => spentOn(s, category))} />}
            />
          );
        })}
        {!current.byCategory.length && <Row first title="None" />}
      </Card>

      <Card title="Biggest expenses">
        {biggest.map((t, i) => <TxnRow key={t.id} t={t} merchant={merchants[t.id]} first={i === 0} />)}
        {!biggest.length && <Row first title="None" />}
      </Card>

      <Card title="Recurring" note={recurring.length ? 'Monthly' : undefined}>
        {recurring.map((r, i) => (
          <Row
            key={r.merchant + r.amountPaise} first={i === 0} title={r.merchant} value={formatINR(r.amountPaise)}
            facts={[`Last ${day(r.lastDate)}`, r.nextDate > asOf ? `Next about ${day(r.nextDate)}` : undefined]}
          />
        ))}
        {!recurring.length && <Row first title="None" facts={['Shown after 3 similar monthly payments']} />}
      </Card>
    </>
  );
}
