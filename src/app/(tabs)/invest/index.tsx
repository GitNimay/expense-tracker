import { router } from 'expo-router';
import { useMemo } from 'react';
import { View } from 'react-native';
import { addMonths, formatINR, investmentPlans, investmentsByMerchant, monthlyTrend, monthSummary } from '../../../analytics.ts';
import { PixelBar, PixelColumns } from '../../../ui/charts.tsx';
import { useData } from '../../../ui/data.tsx';
import { day, monthName, monthShort, monthYear } from '../../../ui/format.ts';
import { Card, Message, Money, Rolling, Row, T } from '../../../ui/kit.tsx';
import { DataState, Page, StaleNotice, StatusVeil, TopBar, useOpenTransactions } from '../../../ui/page.tsx';
import { useColors, useTints } from '../../../ui/theme.ts';

/** Money set aside. It is found by its category, so moving a payment to Investments moves it here. */
export default function Invest() {
  const { snapshot } = useData();
  const ready = !!snapshot?.txns.length;
  const any = snapshot?.txns.some((t) => t.category === 'Investments');
  return (
    <>
      <Page>
        <TopBar title="Invest" month={any} />
        {!ready ? <DataState /> : any ? <Month /> : (
          <>
            <StaleNotice />
            <Message title="No investments yet" action={{ title: 'Find a payment', onPress: () => router.navigate('/history') }}>
              Zerodha, ET Money, Groww and SIPs appear here on their own. To move a payment here, change its category to Investments.
            </Message>
          </>
        )}
      </Page>
      <StatusVeil />
    </>
  );
}

const SPAN = 6;
const EVERY = { weekly: 'Weekly', fortnightly: 'Every 2 weeks', monthly: 'Monthly' };
/** What analytics calls a payment whose merchant this phone does not know. */
const NAMELESS = 'Investment';

/** The day a payment is due, as on a calendar. */
function Due({ date }: { date: string }) {
  const c = useColors();
  return (
    <View style={{ width: 28, alignItems: 'center' }}>
      <T v="heading" num maxFontSizeMultiplier={1.2}>{Number(date.slice(8))}</T>
      <T v="mini" color={c.text3} maxFontSizeMultiplier={1.2} style={{ marginTop: -2 }}>{monthShort(date)}</T>
    </View>
  );
}

function Month() {
  const c = useColors();
  const color = useTints()('Investments');
  const { snapshot, merchants, month, months, setMonth, asOf } = useData();
  const { txns, imports } = snapshot!;
  const open = useOpenTransactions();

  const { invested, inBySource, inProgress, throughDay } = useMemo(() => monthSummary(txns, month, asOf, imports), [txns, month, asOf, imports]);
  // The chart keeps still while the month moves inside it, and slides only when the month is older than what it shows.
  const [newest, oldest] = [months[0], months.at(-1)!];
  const end = month > addMonths(newest, -SPAN) ? newest : addMonths(month, SPAN - 1);
  const trend = useMemo(() => monthlyTrend(txns, end, SPAN, asOf, imports).filter((p) => p.month >= oldest), [txns, end, oldest, asOf, imports]);
  /** In the order they fall due. */
  const plans = useMemo(() => investmentPlans(txns, merchants, asOf).sort((a, b) => a.nextDate.localeCompare(b.nextDate)), [txns, merchants, asOf]);
  const places = useMemo(() => investmentsByMerchant(txns, merchants), [txns, merchants]);

  const columns = trend.map((p) => ({
    key: p.month, name: monthShort(p.month), noData: p.noData, value: p.invested, color,
    label: `${monthYear(p.month)}${p.noData ? ', no statement' : `${p.inProgress ? ' so far' : ''}, ${formatINR(p.invested)} invested`}`,
  }));
  const unknown = trend.find((p) => p.month === month)?.noData;
  const back = inBySource.find((s) => s.category === 'Investments')?.amount;
  const name = monthName(month);

  return (
    <>
      <StaleNotice />
      <View style={{ marginTop: 28, marginBottom: 20 }} accessibilityLiveRegion="polite">
        {/* Unknown is not ₹0. */}
        {unknown ? <T v="title">{`No statement for ${name}`}</T> : (
          <>
            <Rolling paise={invested} color={c.invested} />
            <T v="small" num color={c.text3}>
              {inProgress ? `Invested ${throughDay > 1 ? '1 to ' : ''}${throughDay} ${monthShort(month)}` : `Invested in ${name}`}
              {back ? <>, <T v="small" num color={c.in}>{`${formatINR(back, true)} came back`}</T></> : null}
            </T>
          </>
        )}
      </View>
      {/* One month alone has nothing to be compared with. */}
      {columns.length > 1 && <PixelColumns stacks={columns} selected={month} onSelect={setMonth} />}

      {plans.length > 0 && (
        <Card title="Coming SIPs" note={`${formatINR(plans.reduce((n, p) => n + p.perMonthPaise, 0), true)} a month`}>
          {plans.map((p, i) => (
            <Row
              key={i} first={i === 0} title={p.merchant} tile={<Due date={p.nextDate} />} facts={[EVERY[p.cadence]]} value={<Money paise={p.amountPaise} whole />}
              label={`${p.merchant}, ${formatINR(p.amountPaise)}, ${EVERY[p.cadence]}, next expected ${day(p.nextDate)}`}
            />
          ))}
        </Card>
      )}

      <Card title="Platforms" note={`${formatINR(places.reduce((n, p) => n + p.invested, 0), true)} since ${monthShort(oldest)} ${oldest.slice(0, 4)}`}>
        {places.map(({ merchant, invested: amount, returned, share }, i) => {
          const known = merchant !== NAMELESS;
          const title = known ? merchant : places.length > 1 ? 'Name not known' : 'All investments';
          const under = returned ? `${formatINR(returned, true)} came back` : undefined;
          const part = `${Math.round(share * 100)}%`;
          // Payments without a name cannot be told apart from the rest, unless there is no rest.
          const show = known ? () => open({ category: 'Investments', merchant }) : places.length > 1 ? undefined : () => open({ category: 'Investments' });
          return (
            <Row
              key={merchant} first={i === 0} title={title} facts={[part]} value={<Money paise={amount} whole />} under={under} onPress={show} chart={<PixelBar ratio={amount / places[0].invested} color={color} />} hint={show && 'Shows these transactions'}
              label={[title, formatINR(amount), part, under].filter(Boolean).join(', ')}
            />
          );
        })}
      </Card>
    </>
  );
}
