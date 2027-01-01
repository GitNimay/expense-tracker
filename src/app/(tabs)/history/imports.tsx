import { Stack } from 'expo-router';
import { useState } from 'react';
import type { ImportRecord } from '../../../contract.ts';
import { accountName, errorText, useData } from '../../../ui/data.tsx';
import { day, dayLong, localDate, plural } from '../../../ui/format.ts';
import { Button, Card, Icon, Message, Notice, T } from '../../../ui/kit.tsx';
import { confirm } from '../../../ui/lock.tsx';
import { DataState, Page, StaleNotice } from '../../../ui/page.tsx';
import { ICONS, useColors } from '../../../ui/theme.ts';
import { View } from 'react-native';

export default function Imports() {
  const c = useColors();
  const { snapshot, names, last4, undoImport } = useData();
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const account = (i: ImportRecord) => accountName(snapshot!.accounts.find((a) => a.id === i.accountId), { names, last4 });

  const imports = [...(snapshot?.imports ?? [])].sort((a, b) => b.importedAt.localeCompare(a.importedAt));

  const undo = (i: ImportRecord) =>
    confirm('Undo this import?', 'Transactions also in another statement stay.', 'Undo', async () => {
      setBusy(i.id);
      setFailed(null);
      try {
        await undoImport(i.id);
      } catch (e) {
        setFailed(errorText(e));
      }
      setBusy(null);
    });

  return (
    <>
      <Stack.Screen options={{ title: 'Imports' }} />
      <Page>
        {!snapshot ? <DataState /> : (
          <>
            <StaleNotice />
            {failed && <Notice bad title="Import not undone">{failed}</Notice>}
            {!imports.length && <Message title="No imports" />}
            {imports.length > 0 && (
              <Card title="Statements" note={String(imports.length)}>
                {imports.map((i, n) => (
                  <View key={i.id} style={[{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, paddingVertical: 10 }, n > 0 && { borderTopWidth: 1, borderTopColor: c.rule }]}>
                    <View style={{ flex: 1, gap: 2 }}>
                      <T>{account(i)}</T>
                      <T v="mini" num color={c.text3}>{`${day(i.periodStart)} to ${dayLong(i.periodEnd)}`}</T>
                      <T v="mini" num color={c.text3}>{`${plural(i.txnCount, 'transaction')}, added ${dayLong(localDate(i.importedAt))}`}</T>
                      {!i.reconciled && (
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                          <Icon name={ICONS.warn} size={12} color={c.warn} />
                          <T v="mini" color={c.warn}>Totals did not match</T>
                        </View>
                      )}
                    </View>
                    <Button title="Undo" label={`Undo import, ${account(i)}, ${day(i.periodStart)} to ${dayLong(i.periodEnd)}`} busy={busy === i.id} disabled={!!busy} onPress={() => undo(i)} />
                  </View>
                ))}
              </Card>
            )}
          </>
        )}
      </Page>
    </>
  );
}
