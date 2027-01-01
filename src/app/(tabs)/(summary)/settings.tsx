import { File, Paths } from 'expo-file-system';
import { router, Stack } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { useState } from 'react';
import { Alert, KeyboardAvoidingView, Modal, Platform, ScrollView, Switch, View } from 'react-native';
import { local, type Look } from '../../../local.ts';
import { accountName, bankName, errorText, useData } from '../../../ui/data.tsx';
import { host, localDate, plural } from '../../../ui/format.ts';
import { tick } from '../../../ui/haptics.ts';
import { Button, Card, Chips, EDGE, Field, Notice, Row, SheetHeader, Stats, Tile } from '../../../ui/kit.tsx';
import { confirm } from '../../../ui/lock.tsx';
import { setLook } from '../../../ui/look.ts';
import { Page } from '../../../ui/page.tsx';
import { setReminder, useReminder } from '../../../ui/reminder';
import { ICONS, useColors } from '../../../ui/theme.ts';
import { WhereItLives } from '../../../ui/where.tsx';

const LOOKS: { value: Look; label: string }[] = [{ value: 'auto', label: 'System' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }];

export default function Settings() {
  const { snapshot, connection, names, last4, error, loading, rename } = useData();
  const reminder = useReminder();
  const remind = () => void reminder.set(!reminder.on);
  const [look, pickLook] = useState(local.look);
  const [erasing, setErasing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const share = async () => {
    setExporting(true);
    setProblem(null);
    let file: File | undefined;
    try {
      file = new File(Paths.cache, `expenses-${localDate()}.json`);
      const data = { exportedOn: localDate(), ...snapshot, onThisPhone: { merchants: local.merchants(), accountNames: local.names(), categoryRules: local.rules(), last4: local.last4() } };
      await file.write(JSON.stringify(data, null, 2));
      await Sharing.shareAsync(file.uri, { mimeType: 'application/json', UTI: 'public.json', dialogTitle: 'Export my data' });
    } catch {
      setProblem('Export failed. Try again.');
    } finally {
      try { if (file?.exists) file.delete(); } catch { /* iOS empties the cache folder itself */ }
      setExporting(false);
    }
  };

  const askName = (id: string) => {
    const save = (name?: string | null) => rename(id, name ?? '');
    if (Platform.OS === 'web') return save(window.prompt('Account name', names[id])); // Alert.prompt is iOS only
    Alert.prompt('Account name', 'Kept on this iPhone.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Save', onPress: save }], 'plain-text', names[id]);
  };

  const counts = (id: string) => plural(snapshot!.txns.filter((t) => t.accountId === id).length, 'transaction');
  return (
    <>
      <Stack.Screen options={{ title: 'Settings' }} />
      <Page>
        {problem && <Notice bad title={problem} />}
        <Card title="Accounts">
          {snapshot?.accounts.map((a, i) => <Row key={a.id} first={i === 0} tile={<Tile icon={ICONS.bank} />} title={accountName(a, { names, last4 })} facts={[names[a.id] && bankName(a), counts(a.id)]} opens hint="Changes the name" onPress={() => askName(a.id)} />)}
          {!snapshot?.accounts.length && <Row first title={snapshot ? 'None' : loading ? 'Loading' : 'Could not load'} facts={[snapshot ? 'Added with your first import' : loading ? undefined : error ?? undefined]} />}
        </Card>
        <Card title="Appearance" style={{ paddingTop: 8 }}>
          <Chips options={LOOKS} selected={look} onPick={(to) => { tick(); pickLook(to); setLook(to); }} />
        </Card>
        <Card title="Data">
          <Row first tile={<Tile icon={ICONS.file} />} title="Imports" value={snapshot ? String(snapshot.imports.length) : undefined} opens onPress={() => router.push('/imports')} />
          <Row
            tile={<Tile icon={{ ios: 'bell.fill', android: 'notifications', web: 'notifications' }} />} title="Month-end reminder" facts={[reminder.denied ? 'Notifications are off in iOS Settings' : 'Last day, 7 pm']}
            label={`Month-end reminder, ${reminder.on ? 'on' : 'off'}`} hint={reminder.on ? 'Turns it off' : 'Turns it on'} onPress={remind} end={<Switch value={reminder.on} onValueChange={remind} />}
          />
          <Row tile={<Tile icon={ICONS.link} />} title="Connect again" facts={[connection ? host(connection.url) : undefined]} opens onPress={() => router.push('/setup')} />
          <Row tile={<Tile icon={ICONS.export} />} title={exporting ? 'Exporting' : 'Export'} facts={['JSON, not encrypted']} opens onPress={snapshot && !exporting ? share : undefined} />
        </Card>
        <WhereItLives />
        <View style={{ marginTop: 32, alignItems: 'flex-start' }}><Button kind="danger" title="Erase everything" onPress={() => setErasing(true)} /></View>
        {erasing && <Erase onClose={() => setErasing(false)} />}
      </Page>
    </>
  );
}

const WORD = 'ERASE';

function Erase({ onClose }: { onClose: () => void }) {
  const c = useColors();
  const { snapshot, eraseAll, forget } = useData();
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const erase = async () => {
    setBusy(true);
    setProblem(null);
    try {
      await eraseAll();
      await setReminder(false);
      router.replace('/setup');
    } catch (e) {
      setProblem(errorText(e));
      setBusy(false);
    }
  };
  return (
    <Modal animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose} allowSwipeDismissal={!busy}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: c.canvas }}>
        <SheetHeader title="Erase everything" note="Server and this iPhone. Cloudflare keeps a recovery copy for 7 days." onClose={onClose} />
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: EDGE, paddingBottom: 32 }}>
          {snapshot && <Stats items={[{ value: String(snapshot.txns.length), label: 'Transactions' }, { value: String(snapshot.accounts.length), label: 'Accounts' }]} />}
          <View style={{ marginTop: 20, marginBottom: 12 }}>
            <Field label={`Type ${WORD} to confirm`} value={typed} onChangeText={setTyped} autoCapitalize="characters" />
          </View>
          <View style={{ alignItems: 'flex-start' }}><Button kind="danger" title="Erase everything" busy={busy} disabled={typed.trim().toUpperCase() !== WORD} onPress={erase} /></View>
          {problem && (
            <Notice bad title="Erase did not finish" action={{
              title: 'Clear only this iPhone',
              onPress: () => confirm('Clear only this iPhone?', 'Your server keeps its data.', 'Clear', async () => { await forget(); await setReminder(false); router.replace('/setup'); }),
            }}>{problem}</Notice>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}
