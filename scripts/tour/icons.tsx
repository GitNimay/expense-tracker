// Every symbol of the app, large, black on white: an app of its own, to see the drawings for Android next to the iPhone's own.
import { registerRootComponent } from 'expo';
import { StatusBar, View } from 'react-native';
import { CATEGORIES } from '../../src/contract.ts';
import { Symbol } from '../../src/ui/system';
import { categoryIcon, ICONS } from '../../src/ui/theme.ts';

const ALL = [...new Map([...Object.values(ICONS), ...CATEGORIES.map(categoryIcon)].map((i) => [i.ios, i])).values()];

registerRootComponent(() => (
  <View style={{ flex: 1, backgroundColor: '#ffffff', paddingTop: 6, flexDirection: 'row', flexWrap: 'wrap', alignContent: 'flex-start' }}>
    <StatusBar hidden />
    {ALL.map((name) => <View key={name.ios as string} style={{ width: 67, height: 84, alignItems: 'center', justifyContent: 'center' }}><Symbol name={name} size={48} color="#000000" /></View>)}
  </View>
));
