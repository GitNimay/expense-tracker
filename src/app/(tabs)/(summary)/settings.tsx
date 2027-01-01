import { File, Paths } from 'expo-file-system';
import { router, Stack } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { useState, type PropsWithChildren } from 'react';
import { Alert, KeyboardAvoidingView, Modal, Platform, ScrollView, Switch, View } from 'react-native';
import { ApiError } from '../../../account.ts';
import { local, type Look } from '../../../local.ts';
import { EnvironmentLabel } from '../../../ui/auth.tsx';
import { accountName, errorText, useData } from '../../../ui/data.tsx';
import { localDate, plural } from '../../../ui/format.ts';
import { tick } from '../../../ui/haptics.ts';
import { Button, EDGE, Field, Notice, Row, SheetHeader, Stats, T, Tile } from '../../../ui/kit.tsx';
import { confirm } from '../../../ui/lock.tsx';
import { LookCard } from '../../../ui/look-card.tsx';
import { setLook } from '../../../ui/look.ts';
import { Page } from '../../../ui/page.tsx';
import { PHONE } from '../../../ui/phone.ts';
import { setReminder, useReminder } from '../../../ui/reminder';
import { ICONS, useColors } from '../../../ui/theme.ts';
import { WhereItLives } from '../../../ui/where.tsx';

const LOOKS: { value: Look; label: string }[] = [{ value: 'auto', label: 'System' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }];

export default function Settings() {
  const c = useColors();
  const { snapshot, months, email, names, last4, error, loading, rename, signOut } = useData();
  const reminder = useReminder();
  const remind = () => void reminder.set(!reminder.on);
  const [look, pickLook] = useState(local.look);
  const [erasing, setErasing] = useState(false);
  const [asking, setAsking] = useState<keyof typeof WITH_PASSWORD | null>(null);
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

  const leave = () => confirm(
    'Sign out?', `Your history stays in your account. Merchant names, account names and rules exist only on this ${PHONE} and are deleted.`, 'Sign out',
    () => void signOut().catch(() => setProblem('Could not sign out. Try again.')),
  );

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
          <Row tile={<Tile icon={ICONS.lock} />} title="Privacy" opens hint="Says what is stored where" onPress={() => setPrivacy(true)} />
        </Group>

        <Group title="Account">
          <Row first tile={<Tile icon={ICONS.person} />} title={email ?? ''} label={`Signed in as ${email}`} />
          <Row tile={<Tile icon={{ ios: 'key.fill', android: 'key', web: 'key' }} />} title="New recovery code" opens onPress={() => setAsking('code')} />
          <Row tile={<Tile icon={ICONS.leave} />} title="Sign out" onPress={leave} />
          <Row tile={<Tile icon={ICONS.trash} />} title="Delete account" opens onPress={() => setAsking('delete')} />
        </Group>

        <View style={{ marginTop: 44, marginBottom: 20, alignItems: 'center' }}><Button kind="danger" title="Erase everything" onPress={() => setErasing(true)} /></View>
        <EnvironmentLabel />
        {asking && <WithPassword what={asking} onClose={() => setAsking(null)} />}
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
  const { snapshot, eraseAll } = useData();
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const erase = async () => {
    setBusy(true);
    setProblem(null);
    try {
      await eraseAll();
      await setReminder(false);
      onClose();
    } catch (e) {
      setProblem(errorText(e));
      setBusy(false);
    }
  };
  return (
    <Modal animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose} allowSwipeDismissal={!busy}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: c.canvas }}>
        <SheetHeader title="Erase everything" note={`All history, online and on this ${PHONE}. Your account stays. Cloudflare keeps a recovery copy for 7 days.`} onClose={onClose} />
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: EDGE, paddingBottom: 32 }}>
          {snapshot && <Stats items={[{ value: String(snapshot.txns.length), label: 'Transactions' }, { value: String(snapshot.accounts.length), label: 'Accounts' }]} />}
          <View style={{ marginTop: 20, marginBottom: 12 }}>
            <Field label={`Type ${WORD} to confirm`} value={typed} onChangeText={setTyped} autoCapitalize="characters" />
          </View>
          <View style={{ alignItems: 'center' }}><Button kind="danger" title="Erase everything" busy={busy} disabled={typed.trim().toUpperCase() !== WORD} onPress={erase} /></View>
          {problem && <Notice bad title="Erase did not finish">{problem}</Notice>}
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const WITH_PASSWORD = {
  delete: { title: 'Delete account', note: `and all its history, online and on this ${PHONE}. Cloudflare keeps a recovery copy for 7 days.`, failed: 'Account not deleted' },
  code: { title: 'New recovery code', note: 'The old code stops working.', failed: 'No new code' },
};

/** What needs the password once more. */
function WithPassword({ what, onClose }: { what: keyof typeof WITH_PASSWORD; onClose: () => void }) {
  const c = useColors();
  const { email, deleteAccount, newRecoveryCode } = useData();
  const { title, note, failed } = WITH_PASSWORD[what];
  const deletes = what === 'delete';
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const submit = async () => {
    setBusy(true);
    setWrong(false);
    setProblem(null);
    try {
      if (await (deletes ? deleteAccount : newRecoveryCode)(password)) return; // the app goes to signing in, or to the code
      setWrong(true);
    } catch (e) {
      // Without an answer nobody knows whether it was done.
      const unsure = !deletes && !(e instanceof ApiError && e.status > 0);
      setProblem(unsure ? `${errorText(e)} Your old code may have stopped working.` : errorText(e));
    }
    setBusy(false);
  };
  return (
    <Modal animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose} allowSwipeDismissal={!busy}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: c.canvas }}>
        <SheetHeader title={title} note={deletes ? `${email} ${note}` : note} onClose={onClose} />
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: EDGE, paddingBottom: 32 }}>
          <View style={{ marginTop: 20, marginBottom: 20 }}>
            <Field
              secret label="Password" error={wrong ? 'Wrong password. Try again.' : null} value={password} onChangeText={setPassword} editable={!busy} autoCapitalize="none" spellCheck={false}
              textContentType="password" autoComplete="current-password" returnKeyType="done"
            />
          </View>
          <View style={{ alignItems: deletes ? 'center' : 'stretch' }}><Button kind={deletes ? 'danger' : 'main'} title={title} busy={busy} disabled={!password} onPress={submit} /></View>
          {problem && <Notice bad title={failed}>{problem}</Notice>}
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}
