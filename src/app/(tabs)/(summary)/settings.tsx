import { File, Paths } from 'expo-file-system';
import { router, Stack } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { useState, type PropsWithChildren } from 'react';
import { Alert, KeyboardAvoidingView, Modal, Platform, ScrollView, Switch, View } from 'react-native';
import { local, type Look } from '../../../local.ts';
import { accountName, errorText, useData } from '../../../ui/data.tsx';
import { host, localDate, plural } from '../../../ui/format.ts';
import { tick } from '../../../ui/haptics.ts';
import { Button, EDGE, Field, Notice, Row, SheetHeader, Stats, T, Tile } from '../../../ui/kit.tsx';
import { confirm } from '../../../ui/lock.tsx';
import { LookCard } from '../../../ui/look-card.tsx';
import { setLook } from '../../../ui/look.ts';
import { Page } from '../../../ui/page.tsx';
import { setReminder, useReminder } from '../../../ui/reminder';
import { ICONS, useColors } from '../../../ui/theme.ts';
import { WhereItLives } from '../../../ui/where.tsx';

const LOOKS: { value: Look; label: string }[] = [{ value: 'auto', label: 'System' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }];

export default function Settings() {
  const c = useColors();
  const { snapshot, months, connection, names, last4, error, loading, rename } = useData();
  const reminder = useReminder();
  const remind = () => void reminder.set(!reminder.on);
  const [look, pickLook] = useState(local.look);
  const [erasing, setErasing] = useState(false);
  const [privacy, setPrivacy] = useState(false);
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
      // On Android the other app reads it only after this: clearPickedFiles() deletes it at the next start or import.
      try { if (Platform.OS !== 'android' && file?.exists) file.delete(); } catch { /* iOS empties the cache folder itself */ }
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
        {snapshot && (
          <Stats items={[
            { value: String(snapshot.txns.length), label: 'Transactions' }, { value: String(months.length), label: months.length === 1 ? 'Month' : 'Months' },
            { value: String(snapshot.imports.length), label: snapshot.imports.length === 1 ? 'Statement' : 'Statements' },
          ]} />
        )}

        <Group title="Appearance">
          <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', justifyContent: 'space-evenly', paddingTop: 10 }}>
            {LOOKS.map(({ value, label }) => <LookCard key={value} look={value} label={label} on={look === value} onPick={() => { if (look !== value) tick(); pickLook(value); setLook(value); }} />)}
          </View>
        </Group>

        <Group title="Accounts">
          {snapshot?.accounts.map((a, i) => <Row key={a.id} first={i === 0} tile={<Tile icon={ICONS.bank} />} title={accountName(a, { names, last4 })} facts={[counts(a.id)]} opens hint="Changes the name" onPress={() => askName(a.id)} />)}
          {!snapshot?.accounts.length && <Row first title={snapshot ? 'None' : loading ? 'Loading' : 'Could not load'} facts={[snapshot ? 'Added with your first import' : loading ? undefined : error ?? undefined]} />}
        </Group>

        <Group title="Reminder">
          <Row
            first tile={<Tile icon={{ ios: 'bell.fill', android: 'notifications', web: 'notifications' }} />} title="Month end" facts={[reminder.denied ? 'Notifications are off in iOS Settings' : 'Last day, 7 pm']}
            label={`Month-end reminder, ${reminder.on ? 'on' : 'off'}`} hint={reminder.on ? 'Turns it off' : 'Turns it on'} onPress={remind} end={<Switch value={reminder.on} onValueChange={remind} />}
          />
        </Group>

        <Group title="Data">
          <Row first tile={<Tile icon={ICONS.file} />} title="Imports" opens onPress={() => router.push('/imports')} />
          <Row tile={<Tile icon={ICONS.export} />} title={exporting ? 'Exporting' : 'Export'} facts={['Not encrypted']} opens onPress={snapshot && !exporting ? share : undefined} />
          <Row tile={<Tile icon={ICONS.link} />} title="Server" value={<T color={c.text3}>{connection ? 'Connected' : ''}</T>} label={`Server, ${connection ? host(connection.url) : 'not connected'}`} hint="Connects again" opens onPress={() => router.push('/setup')} />
          <Row tile={<Tile icon={ICONS.lock} />} title="Privacy" opens hint="Says what is stored where" onPress={() => setPrivacy(true)} />
        </Group>

        <View style={{ marginTop: 44, alignItems: 'center' }}><Button kind="danger" title="Erase everything" onPress={() => setErasing(true)} /></View>
        {erasing && <Erase onClose={() => setErasing(false)} />}
        {privacy && (
          <Modal animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setPrivacy(false)} allowSwipeDismissal>
            <View style={{ flex: 1, backgroundColor: c.canvas }}>
              <SheetHeader title="Privacy" note="What is stored where" close="Done" onClose={() => setPrivacy(false)} />
              <ScrollView contentContainerStyle={{ paddingHorizontal: EDGE, paddingBottom: 32 }}><WhereItLives /></ScrollView>
            </View>
          </Modal>
        )}
      </Page>
    </>
  );
}

/** Quieter than a heading: in Settings the rows speak for themselves. */
function Group({ title, children }: PropsWithChildren<{ title: string }>) {
  const c = useColors();
  return (
    <View style={{ marginTop: 36 }}>
      <T v="small" color={c.text3} accessibilityRole="header" style={{ marginBottom: 4 }}>{title}</T>
      {children}
    </View>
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
          <View style={{ alignItems: 'center' }}><Button kind="danger" title="Erase everything" busy={busy} disabled={typed.trim().toUpperCase() !== WORD} onPress={erase} /></View>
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
