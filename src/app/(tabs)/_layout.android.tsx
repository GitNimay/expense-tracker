import { Tabs } from 'expo-router/js-tabs';
import { BlurTarget, TabBar } from '../../ui/android/tab-bar.tsx';

/** Android's own tab bar is another thing altogether, so here the iPhone's is drawn. */
export default function TabLayout() {
  return (
    <Tabs screenOptions={{ headerShown: false }} screenLayout={({ route, children }) => <BlurTarget name={route.name}>{children}</BlurTarget>} tabBar={(props) => <TabBar {...props} />}>
      <Tabs.Screen name="(summary)" />
      <Tabs.Screen name="dashboard" />
      <Tabs.Screen name="spending" />
      <Tabs.Screen name="invest" />
      <Tabs.Screen name="history" />
    </Tabs>
  );
}
