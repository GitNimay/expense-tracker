import { NativeTabs } from 'expo-router/native-tabs';
import { FONT, useColors } from '../../ui/theme.ts';

/** The iPhone's own tab bar: Liquid Glass on iOS 26, and it shrinks out of the way while you scroll.
 *  Sections out of sight are drawn when the phone has nothing better to do, and keep their place without working. */
export default function TabLayout() {
  const c = useColors();
  return (
    <NativeTabs tintColor={c.ink} labelStyle={{ fontFamily: FONT.medium, fontSize: 10 }} minimizeBehavior="onScrollDown" activityEnabled>
      <NativeTabs.Trigger name="(summary)">
        <NativeTabs.Trigger.Label>Home</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="circle.hexagongrid.fill" md="home" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="dashboard">
        <NativeTabs.Trigger.Label>Dashboard</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="square.grid.2x2.fill" md="dashboard" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="spending">
        <NativeTabs.Trigger.Label>Spending</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="chart.bar.fill" md="bar_chart" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="invest">
        <NativeTabs.Trigger.Label>Invest</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="chart.line.uptrend.xyaxis" md="trending_up" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="history">
        <NativeTabs.Trigger.Label>Activity</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="list.bullet" md="list" />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
