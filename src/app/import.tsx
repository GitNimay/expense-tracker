import * as Crypto from 'expo-crypto';
import * as DocumentPicker from 'expo-document-picker';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, FlatList, KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatINR } from '../analytics.ts';
import { api } from '../api.ts';
import { ImportRequest, txnId, type Account, type Category, type ImportResult } from '../contract.ts';
import { local } from '../local.ts';
import { discardStatement, readStatement } from '../statement/index.ts';
import type { MerchantRules, ParsedStatement, ParsedTxn } from '../statement/types.ts';
import { accountName, bankName, errorText, isGeneric, useData } from '../ui/data.tsx';
import { dayLong, plural } from '../ui/format.ts';
import { Button, Card, Field, Icon, ListItem, ListTop, Message, Notice, Row, SheetHeader, Stats, T } from '../ui/kit.tsx';
import { confirm } from '../ui/lock.tsx';
import { ICONS, useColors } from '../ui/theme.ts';
import { CategorySheet, TxnRow } from '../ui/txns.tsx';

type File = { uri: string; name: string };
type Step =
  | { at: 'start'; problem?: string }
  | { at: 'reading' }
  | { at: 'password'; wrong: boolean }
  | { at: 'review' }
  | { at: 'account' }
  | { at: 'done'; result: ImportResult; account: string };

const NEW = 'new';
/** Opened by a link, there is nothing to go back to. */
const leave = () => (router.canGoBack() ? router.back() : router.replace('/'));

export default function Import() {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const { snapshot, names, last4, reload, undoImport } = useData();
  const [step, setStep] = useState<Step>({ at: 'start' });
  const [statement, setStatement] = useState<ParsedStatement | null>(null);
  const [learned, setLearned] = useState<MerchantRules>({});
  const [editing, setEditing] = useState<ParsedTxn | null>(null);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const file = useRef<File | null>(null);
  const open = useRef(true);

  const discard = () => {
    const f = file.current;
    file.current = null;
    if (f) discardStatement(f.uri);
  };
  // Runs on Cancel, on a swipe away, and when the app locks over this screen.
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
      discard();
    };
  }, []);

  const pick = async () => {
    try {
      const picked = await DocumentPicker.getDocumentAsync({ type: ['application/pdf', 'text/csv', 'text/comma-separated-values', 'text/plain', 'text/tab-separated-values'], copyToCacheDirectory: true, base64: false });
      if (picked.canceled) return;
      discard();
      file.current = { uri: picked.assets[0].uri, name: picked.assets[0].name };
      if (!open.current) return discard();
      await read();
    } catch {
      setStep({ at: 'start', problem: 'Could not open that file. Download it to this iPhone first.' });
    }
  };

  const read = async (password?: string) => {
    const f = file.current;
    if (!f) return;
    setStep({ at: 'reading' });
    const result = await readStatement(f, password, local.rules()).catch(() => null);
    if (!open.current) return;
    if (result?.status === 'needs_password' || result?.status === 'wrong_password') {
      return setStep({ at: 'password', wrong: result.status === 'wrong_password' });
    }
    discard(); // read or refused: either way the file is no longer needed
    if (result?.status !== 'ok') return setStep({ at: 'start', problem: result?.reason ?? 'This statement could not be read.' });
    if (!result.statement.txns.length) return setStep({ at: 'start', problem: 'There are no transactions in this statement.' });
    setStatement(result.statement);
    setLearned({});
    setProblem(null);
    setStep({ at: 'review' });
  };

  // Recognised by bank and last four digits, which only this phone knows.
  const known = statement?.last4 ? snapshot?.accounts.find((a) => a.bank === statement.bank && last4[a.id] === statement.last4) : undefined;

  const save = async (account: Account, name?: string) => {
    if (!statement) return;
    setSaving(true);
    setProblem(null);
    // Built field by field: merchant names, account names and digits must not leave this phone.
    const request = ImportRequest.safeParse({
      account: { id: account.id, bank: account.bank },
      periodStart: statement.periodStart, periodEnd: statement.periodEnd, reconciled: statement.reconciled,
      txns: statement.txns.map(({ date, amountPaise, direction, category, seq }) => ({ date, amountPaise, direction, category, seq })),
    });
    if (!request.success) {
      setSaving(false);
      return setProblem('Something in this statement is not valid. Try the other format, PDF or CSV.');
    }
    try {
      const result = await api.import(request.data);
      local.addMerchants(Object.fromEntries(statement.txns.map((t) => [txnId(account.id, t), t.merchant])));
      for (const [merchant, category] of Object.entries(learned)) local.addRule(merchant, category);
      if (name) local.setName(account.id, name);
      if (statement.last4) local.setLast4(account.id, statement.last4);
      if (open.current) {
        setStep({ at: 'done', result, account: accountName(account, { names: local.names(), last4: local.last4() }) });
        setStatement(null);
        if (Platform.OS === 'ios') void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      }
      void reload();
    } catch (e) {
      setProblem(errorText(e));
    }
    setSaving(false);
  };

  const next = () => (known ? void save(known) : setStep({ at: 'account' }));
  const submit = () => {
    if (statement?.reconciled) return next();
    confirm('Totals do not match', 'Some transactions may be missing or wrong.', 'Save anyway', next);
  };

  const recategorise = (target: ParsedTxn, category: Category) => {
    if (!statement) return;
    const learns = !isGeneric(target.merchant);
    setStatement({ ...statement, txns: statement.txns.map((t) => (t === target || (learns && t.merchant === target.merchant) ? { ...t, category } : t)) });
    if (learns) setLearned({ ...learned, [target.merchant]: category });
  };

  const undo = (importId: string) =>
    confirm('Undo this import?', 'Transactions also in another statement stay.', 'Undo', async () => {
      setSaving(true);
      setProblem(null);
      try {
        await undoImport(importId);
        if (open.current) leave();
      } catch (e) {
        setProblem(errorText(e));
      }
      setSaving(false);
    });

  const close = () => {
    if (step.at !== 'review' && step.at !== 'account') return leave();
    confirm('Discard this import?', 'Nothing has been saved.', 'Discard', () => leave());
  };

  const body = (): ReactNode => {
    switch (step.at) {
      case 'start':
        return (
          <ScrollView contentContainerStyle={{ paddingHorizontal: 16 }}>
            {step.problem && <Notice bad title="Not imported">{step.problem}</Notice>}
            <Message title="Choose a statement" action={{ title: 'Choose file', onPress: pick }}>PDF or CSV. It is read on this iPhone and never uploaded.</Message>
          </ScrollView>
        );
      case 'reading':
        return (
          <View accessible accessibilityLiveRegion="polite" accessibilityLabel="Reading the statement" style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingTop: 24 }}>
            <ActivityIndicator size="small" color={c.ink} />
            <T color={c.text3}>Reading</T>
          </View>
        );
      case 'password':
        return <Password wrong={step.wrong} onSubmit={read} />;
      case 'account':
        return (
          <ChooseAccount
            statement={statement!} saving={saving} problem={problem} onSave={save}
            accounts={(snapshot?.accounts ?? []).filter((a) => a.bank === statement!.bank && (!statement!.last4 || !last4[a.id]))}
          />
        );
      case 'done': {
        const { inserted, duplicates, importId } = step.result;
        return (
          <ScrollView contentContainerStyle={{ paddingHorizontal: 16 }}>
            {problem && <Notice bad title="Import not undone">{problem}</Notice>}
            <Message
              title={inserted ? `${plural(inserted, 'transaction')} added` : 'Nothing new'}
              more={<>
                <Button title="Import another" onPress={() => setStep({ at: 'start' })} />
                {!!importId && <Button title="Undo" label="Undo this import" busy={saving} onPress={() => undo(importId)} />}
              </>}>
              {step.account + (duplicates ? `. ${duplicates.toLocaleString('en-IN')} already there.` : '')}
            </Message>
          </ScrollView>
        );
      }
      case 'review': {
        const st = statement!;
        const sum = (d: string) => st.txns.reduce((n, t) => n + (t.direction === d ? t.amountPaise : 0), 0);
        return (
          <>
            <FlatList
              data={st.txns} keyExtractor={(t) => txnId('', t)} contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24 }} initialNumToRender={16}
              ListHeaderComponent={
                <>
                  <Stats items={[{ value: formatINR(sum('debit')), label: 'Out' }, { value: `+${formatINR(sum('credit'))}`, label: 'In' }]} />
                  {!st.reconciled && <Notice title="Totals do not match">Check for missing or wrong transactions before saving.</Notice>}
                  {problem && <Notice bad title="Not saved">{problem}</Notice>}
                  <ListTop title={plural(st.txns.length, 'transaction')} note="Tap to change category" />
                </>
              }
              renderItem={({ item, index }) => (
                <ListItem first={index === 0} last={index === st.txns.length - 1}>
                  <TxnRow t={item} merchant={item.merchant} first={index === 0} onPress={() => setEditing(item)} />
                </ListItem>
              )}
            />
            <View style={{ paddingHorizontal: 16, paddingTop: 12, paddingBottom: insets.bottom + 12, backgroundColor: c.canvas, borderTopWidth: 1, borderTopColor: c.rule }}>
              <Button kind="main" title={known ? `Save ${plural(st.txns.length, 'transaction')}` : 'Continue'} busy={saving} onPress={submit} />
            </View>
            {editing && <CategorySheet here merchant={editing.merchant} selected={editing.category} onPick={(to) => recategorise(editing, to)} onClose={() => setEditing(null)} />}
          </>
        );
      }
    }
  };

  const title = { start: 'Import', reading: 'Import', password: 'Locked PDF', review: known ? accountName(known, { names, last4 }) : `${statement?.bank === 'Other' ? 'New account' : statement?.bank}${statement?.last4 ? ` •••• ${statement.last4}` : ''}`, account: 'Account', done: 'Import' }[step.at];
  const note = { start: undefined, reading: undefined, password: 'The password is used once, never saved.', review: statement ? `${dayLong(statement.periodStart)} to ${dayLong(statement.periodEnd)}` : undefined, account: statement?.last4 ? `Ends in ${statement.last4}. Remembered on this iPhone.` : 'No account number found in this statement.', done: undefined }[step.at];
  return (
    <KeyboardAvoidingView behavior="padding" enabled={Platform.OS === 'ios'} style={{ flex: 1, backgroundColor: c.canvas }}>
      <SheetHeader title={title} note={note} onClose={close} close={step.at === 'done' ? 'Done' : 'Cancel'} />
      {body()}
    </KeyboardAvoidingView>
  );
}

/** The password lives only in this component, and is dropped as it is handed to the reader. */
function Password({ wrong, onSubmit }: { wrong: boolean; onSubmit: (password: string) => void }) {
  const [password, setPassword] = useState('');
  const submit = () => {
    if (!password) return;
    const once = password;
    setPassword('');
    onSubmit(once);
  };
  return (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 12, gap: 20 }}>
      <Field
        label="Statement password" error={wrong && !password ? 'Wrong password. Try again.' : null} value={password} onChangeText={setPassword} secureTextEntry autoFocus
        autoCapitalize="none" autoComplete="off" textContentType="none" returnKeyType="go" onSubmitEditing={submit}
      />
      <Button kind="main" title="Open" disabled={!password} onPress={submit} />
    </ScrollView>
  );
}

function ChooseAccount({ statement, accounts, saving, problem, onSave }: {
  statement: ParsedStatement; accounts: Account[]; saving: boolean; problem: string | null; onSave: (a: Account, name?: string) => void;
}) {
  const { bank } = statement;
  const { snapshot, names } = useData();
  const [id] = useState(() => Crypto.randomUUID()); // kept across retries, so a retry cannot create a second account
  const [choice, setChoice] = useState(accounts.length ? '' : NEW);
  const [name, setName] = useState(bank === 'Other' ? '' : `${bank} account`);
  const unnamed = choice === NEW || (!!choice && !names[choice]); // names do not survive a restored phone
  const save = () => {
    onSave(accounts.find((a) => a.id === choice) ?? { id, bank }, unnamed ? name.trim() : undefined);
  };
  return (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 32 }}>
      {accounts.length > 0 && (
        <Card title="Which account?">
          {[...accounts.map((a) => ({ value: a.id, label: names[a.id] ?? bankName(a), fact: plural(snapshot!.txns.filter((t) => t.accountId === a.id).length, 'transaction') })), { value: NEW, label: 'New account', fact: undefined }].map((o, i) => (
            <Row key={o.value} first={i === 0} title={o.label} facts={[o.fact]} on={choice === o.value} end={choice === o.value && <Icon name={ICONS.check} size={14} />} onPress={() => setChoice(o.value)} />
          ))}
        </Card>
      )}
      {unnamed && (
        <View style={{ marginTop: 12 }}>
          <Field label="Name" placeholder="Savings" maxLength={30} value={name} onChangeText={setName} returnKeyType="done" />
        </View>
      )}
      {problem && <Notice bad title="Not saved">{problem}</Notice>}
      <View style={{ marginTop: 20 }}><Button kind="main" title={`Save ${plural(statement.txns.length, 'transaction')}`} busy={saving} disabled={!choice} onPress={save} /></View>
    </ScrollView>
  );
}
