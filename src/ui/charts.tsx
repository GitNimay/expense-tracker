import { useState, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { formatINR } from '../analytics.ts';
import { Card, T } from './kit.tsx';
import { useColors } from './theme.ts';

/** How much of the whole this is: the quiet track is all spending. The row beside it carries the words. */
export function Share({ ratio }: { ratio: number }) {
  const c = useColors();
  return (
    <View style={{ height: 6, backgroundColor: c.cell }}>
      <View style={{ height: 6, minWidth: 1, width: `${ratio * 100}%`, backgroundColor: c.ink }} />
    </View>
  );
}

/** A quiet column with an ink cap; the one in view is solid. */
function Column({ ratio, height, on }: { ratio: number; height: number; on: boolean }) {
  const c = useColors();
  if (!ratio) return null;
  return <View style={{ height: Math.max(2, ratio * height), width: '100%', maxWidth: 24, backgroundColor: on ? c.ink : c.cell, borderTopWidth: 2, borderTopColor: on ? c.ink : c.text3 }} />;
}

/** Six months of one category inside a list row; the last is the month in view. */
export function MiniColumns({ values }: { values: number[] }) {
  const c = useColors();
  const max = Math.max(...values, 1);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 2, height: 24, width: values.length * 14, borderBottomWidth: 1, borderBottomColor: c.edge }}>
      {values.map((v, i) => <View key={i} style={{ flex: 1 }}><Column ratio={v / max} height={23} on={i === values.length - 1} /></View>)}
    </View>
  );
}

type ColumnsProps = {
  title: string; values: number[]; selected: number; onSelect: (i: number) => void;
  /** Words for the chosen column. */ name: (i: number) => string;
  /** Short words under the axis; null leaves a gap. */ tick: (i: number) => string | null;
};
/** Columns with the chosen one named in the heading. Tap anywhere above a column; VoiceOver swipes up and down through them. */
export function Columns({ title, values, selected, onSelect, name, tick }: ColumnsProps): ReactNode {
  const c = useColors();
  const [width, setWidth] = useState(0);
  const max = Math.max(...values, 1);
  const n = values.length;
  const move = (i: number) => onSelect(Math.min(n - 1, Math.max(0, i)));
  return (
    <Card title={title} note={name(selected)} right={<T num>{formatINR(values[selected])}</T>} style={{ paddingHorizontal: 12, paddingTop: 8, paddingBottom: 10 }}>
      <Pressable
        accessible accessibilityRole="adjustable" accessibilityLabel={title}
        accessibilityValue={{ text: `${name(selected)}, ${formatINR(values[selected])}` }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => move(selected + (e.nativeEvent.actionName === 'increment' ? 1 : -1))}
        onPress={({ nativeEvent: e }) => {
          const x = e.locationX ?? (e as unknown as MouseEvent).offsetX; // browsers report offsetX
          if (width && Number.isFinite(x)) move(Math.floor((x / width) * n));
        }}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
        <View pointerEvents="none">
          <T v="mini" num color={c.text3} style={{ alignSelf: 'flex-end' }}>{formatINR(max, true)}</T>
          <View style={{ height: 96, flexDirection: 'row', alignItems: 'flex-end', borderTopWidth: 1, borderTopColor: c.rule, borderBottomWidth: 1, borderBottomColor: c.edge }}>
            {values.map((v, i) => <View key={i} style={{ flex: 1, alignItems: 'center', paddingHorizontal: 1 }}><Column ratio={v / max} height={94} on={i === selected} /></View>)}
          </View>
          <View style={{ flexDirection: 'row', marginTop: 4, minHeight: 16 }}>
            {values.map((_, i) => {
              const label = tick(i);
              return (
                <View key={i} style={{ flex: 1, alignItems: 'center' }}>
                  {label && <T v="mini" num color={i === selected ? c.ink : c.text3} numberOfLines={1} maxFontSizeMultiplier={1.3} style={{ minWidth: 34, textAlign: 'center' }}>{label}</T>}
                </View>
              );
            })}
          </View>
        </View>
      </Pressable>
    </Card>
  );
}
