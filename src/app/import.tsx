import * as Crypto from 'expo-crypto';
import * as DocumentPicker from 'expo-document-picker';
import { router } from 'expo-router';
import { useEffect, useRef, useState, type PropsWithChildren, type ReactNode } from 'react';
import { ActivityIndicator, BackHandler, FlatList, KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import Animated, { FadeIn, useAnimatedProps, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withSpring } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { formatINR } from '../analytics.ts';
import { txnId, type Account, type Category, type ImportResult } from '../contract.ts';
import { local } from '../local.ts';
import { learnKey, others } from '../statement/classify.ts';
import { ImportRequest } from '../schema.ts';
import { discardStatement, readStatement } from '../statement/index.ts';
import type { MerchantRules, ParsedStatement, ParsedTxn, StatementCheck } from '../statement/types.ts';
import { Aura } from '../ui/aura.tsx';
import { accountName, bankName, errorText, useData } from '../ui/data.tsx';
import { day, dayLong, plural } from '../ui/format.ts';
import { success, warning } from '../ui/haptics.ts';
import { Button, Card, EDGE, Field, Icon, IconButton, ListItem, ListTop, Money, Notice, Rolling, Row, SheetHeader, Stats, T, Tile } from '../ui/kit.tsx';
import { confirm, whilePicking } from '../ui/lock.tsx';
import { ICONS, useColors } from '../ui/theme.ts';
import { CategorySheet, TxnRow } from '../ui/txns.tsx';

type File = { uri: string; name: string };
type Step =
  | { at: 'start'; problem?: string }
  | { at: 'reading' }
  | { at: 'password'; wrong: boolean }
  | { at: 'review' }
  | { at: 'account' }
  | { at: 'done'; result: ImportResult & { improved: number }; account: string; added: { in: number; out: number } | null };

const NEW = 'new';
const PHONE = Platform.OS === 'android' ? 'phone' : 'iPhone';
const TYPES = ['application/pdf', 'text/csv', 'text/comma-separated-values', 'text/plain', 'text/tab-separated-values'];
// Android shows files as whoever saved them called them, and a .csv is often one of these. Anything else is refused once it is picked.
if (Platform.OS === 'android') TYPES.push('application/vnd.ms-excel', 'application/octet-stream');
/** Android can hand over a file without its ending, which is what tells the reader what it is. */
const named = (name: string, type?: string) => (/\.\w{3,4}$/.test(name) ? name : type === 'application/pdf' ? `${name}.pdf` : type?.startsWith('text/') ? `${name}.csv` : name);
/** Reading stays on screen this long even when it is instant, so the light has time to rise. */
const READING_MS = 1000;
const sumOf = (txns: Pick<ParsedTxn, 'direction' | 'amountPaise'>[]) => {
  const of = (d: string) => txns.reduce((n, t) => n + (t.direction === d ? t.amountPaise : 0), 0);
  return { in: of('credit'), out: of('debit') };
};
/** What is off, in plain words. */
const issueText = ({ kind, date, amountPaise }: StatementCheck['issues'][number]) => {
  const amount = amountPaise ? formatINR(amountPaise) : null;
  if (kind === 'no-balance') return 'This file prints no balance, so it cannot be checked';
  if (kind === 'totals') return amount ? `The bank's own totals differ by ${amount}` : 'The bank counts a different number of transactions';
  if (kind === 'unread') return `One row ${date ? `near ${day(date)}` : 'at the end'} could not be read${amount ? `, ${amount}` : ''}`;
  return `${amount ?? 'Something'} is missing ${date ? `around ${day(date)}` : 'at the end'}`;
};
/** Nothing is wrong, there is only nothing to compare with. */
const uncheckable = ({ issues }: StatementCheck) => issues.length > 0 && issues.every((i) => i.kind === 'no-balance');
/** Opened by a link, there is nothing to go back to. */
const leave = () => (router.canGoBack() ? router.back() : router.replace('/'));

export default function Import() {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const { snapshot, names, last4, reload, saveImport, undoImport } = useData();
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
      const picked = await whilePicking(() => DocumentPicker.getDocumentAsync({ type: TYPES, copyToCacheDirectory: true, base64: false }));
      if (picked.canceled) return;
      discard();
      file.current = { uri: picked.assets[0].uri, name: named(picked.assets[0].name, picked.assets[0].mimeType) };
      if (!open.current) return discard();
      await read();
    } catch {
      setStep({ at: 'start', problem: `Could not open that file. Download it to this ${PHONE} first.` });
    }
  };

  const read = async (password?: string) => {
    const f = file.current;
    if (!f) return;
    setStep({ at: 'reading' });
    const [result] = await Promise.all([
      readStatement(f, password, local.rules()).catch(() => null),
      new Promise((done) => setTimeout(done, READING_MS)),
    ]);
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
    if (!result.statement.reconciled && !uncheckable(result.statement.check)) warning();
  };

  // Recognised by bank and last four digits, which only this phone knows.
  const known = statement?.last4 ? snapshot?.accounts.find((a) => a.bank === statement.bank && last4[a.id] === statement.last4) : undefined;

  const candidates = (snapshot?.accounts ?? []).filter((a) => a.bank === statement?.bank && (!statement.last4 || !last4[a.id]));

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
      const result = await saveImport(request.data, statement.txns, learned);
      if (name) local.setName(account.id, name);
      if (statement.last4) local.setLast4(account.id, statement.last4);
      if (open.current) {
        // The server only counts what was new. Say the amounts when this phone agrees on which ones those are.
        const had = new Set(snapshot?.txns.map((t) => t.id));
        const added = statement.txns.filter((t) => !had.has(txnId(account.id, t)));
        setStep({ at: 'done', result, added: added.length === result.inserted ? sumOf(added) : null, account: accountName(account, { names: local.names(), last4: local.last4() }) });
        setStatement(null);
        success();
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
    const { differencePaise, issues } = statement!.check;
    if (uncheckable(statement!.check)) return confirm('Totals could not be checked', `${issueText(issues[0])}.`, 'Save anyway', next, false);
    const off = differencePaise ? `Off by ${formatINR(Math.abs(differencePaise))}. ` : issues[0] ? `${issueText(issues[0])}. ` : '';
    confirm('Totals do not match', `${off}Some transactions may be missing or wrong.`, 'Save anyway', next);
  };

  const recategorise = (target: ParsedTxn, category: Category) => {
    if (!statement) return;
    // The same payments that a correction in Activity would reach.
    const rows = statement.txns.map((t) => ({ ...t, id: txnId('', t) }));
    const of = <V,>(value: (t: ParsedTxn) => V | undefined) => Object.fromEntries(rows.flatMap((t) => { const v = value(t); return v ? [[t.id, v]] : []; }));
    const phone = { merchants: of((t) => t.merchant), payees: of((t) => t.payee), chosen: of((t) => t.chosen) };
    const id = txnId('', target);
    const along = new Set(others({ ...target, id }, category, rows, phone).map((t) => t.id));
    setStatement({ ...statement, txns: statement.txns.map((t) => (t === target ? { ...t, category, chosen: true } : along.has(txnId('', t)) ? { ...t, category } : t)) });
    const key = learnKey(target.direction, target.merchant, target.payee);
    if (key) setLearned({ ...learned, [key]: category });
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

  // Android's Back: what Cancel does, except that from the account it goes back to the list. Sheets and questions answer it themselves.
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (step.at === 'account' && !saving) setStep({ at: 'review' });
      else if (!saving) close();
      return true;
    });
    return () => sub.remove();
  });

  const body = (): ReactNode => {
    switch (step.at) {
      case 'start':
        return (
          <Scene
            top={step.problem && <Notice bad title="Not imported">{step.problem}</Notice>} picture={<Tile icon={ICONS.file} size={72} />}
            title="Choose a statement" foot={<Button kind="main" title="Choose file" onPress={pick} />}>
            <T v="body" color={c.text3} style={{ textAlign: 'center' }}>PDF or CSV. Read on this {PHONE}, never uploaded.</T>
          </Scene>
        );
      case 'reading':
        return (
          <Scene>
            <Animated.View entering={FadeIn.duration(400)} accessible accessibilityLiveRegion="polite" accessibilityLabel="Reading your statement" style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <ActivityIndicator size="small" color={c.ink} />
              <T>Reading your statement</T>
            </Animated.View>
          </Scene>
        );
      case 'password':
        return <Password wrong={step.wrong} onSubmit={read} />;
      case 'account':
        return (
          <ChooseAccount
            statement={statement!} saving={saving} problem={problem} onSave={save}
            accounts={candidates}
          />
        );
      case 'done': {
        const { result: { inserted, duplicates, improved, importId }, added, account } = step;
        return (
          <Scene
            top={problem && <Notice bad title="Import not undone">{problem}</Notice>}
            picture={<Tick />}
            title={inserted ? `${plural(inserted, 'transaction')} added` : improved ? `${plural(improved, 'category', 'categories')} improved` : 'Nothing new'}
            foot={<>
              <Button kind="main" title="Done" onPress={leave} />
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, marginTop: 14 }}>
                <Button title="Import another" onPress={() => setStep({ at: 'start' })} />
                {!!importId && <Button title="Undo" label="Undo this import" busy={saving} onPress={() => undo(importId)} />}
              </View>
            </>}>
            {inserted > 0 && added && (
              <View style={{ alignItems: 'center', paddingVertical: 10 }}>
                {added.in > 0 && <RollIn paise={added.in} word="in" color={c.in} />}
                {added.out > 0 && <RollIn paise={added.out} word="out" />}
              </View>
            )}
            <T v="small" num color={c.text3} style={{ textAlign: 'center' }}>{account + (duplicates ? `. ${duplicates.toLocaleString('en-IN')} already there.` : '')}</T>
          </Scene>
        );
      }
      case 'review': {
        const st = statement!;
        const sum = sumOf(st.txns);
        return (
          <Animated.View entering={FadeIn.delay(250).duration(500)} style={{ flex: 1 }}>
            <FlatList
              data={st.txns} keyExtractor={(t) => txnId('', t)} contentContainerStyle={{ paddingHorizontal: EDGE, paddingBottom: 24 }} initialNumToRender={16}
              ListHeaderComponent={
                <>
                  <Stats items={[
                    { label: 'In', say: `In, ${formatINR(sum.in)}`, value: <Money v="heading" paise={sum.in} plus={sum.in > 0} color={sum.in ? c.in : undefined} /> },
                    { label: 'Out', say: `Out, ${formatINR(sum.out)}`, value: <Money v="heading" paise={sum.out} /> },
                  ]} />
                  <Check statement={st} />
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
            <View style={{ paddingHorizontal: EDGE, paddingTop: 12, paddingBottom: insets.bottom + 12, backgroundColor: c.canvas }}>
              <Button kind="main" title={known ? `Save ${plural(st.txns.length, 'transaction')}` : 'Continue'} busy={saving} onPress={submit} />
            </View>
            {editing && <CategorySheet here t={editing} merchant={editing.merchant} payee={editing.payee} selected={editing.category} onPick={(to) => recategorise(editing, to)} onClose={() => setEditing(null)} />}
          </Animated.View>
        );
      }
    }
  };

  const title = { start: '', reading: '', password: 'Locked PDF', review: known ? accountName(known, { names, last4 }) : `${statement?.bank === 'Other' ? 'New account' : statement?.bank}${statement?.last4 ? `\u00a0••••\u00a0${statement.last4}` : ''}`, account: candidates.length ? 'Which account?' : 'New account', done: '' }[step.at];
  const note = { start: undefined, reading: undefined, password: 'The password is used once, never saved.', review: statement ? `${dayLong(statement.periodStart)} to ${dayLong(statement.periodEnd)}` : undefined, account: statement?.last4 ? `Ends in ${statement.last4}. Remembered on this ${PHONE}.` : 'No account number found in this statement.', done: undefined }[step.at];
  return (
    <KeyboardAvoidingView behavior="padding" enabled={Platform.OS !== 'web'} style={{ flex: 1, backgroundColor: c.canvas }}>
      <Aura phase={step.at === 'reading' ? 'rise' : statement ? 'leave' : 'off'} />
      {step.at === 'start' || step.at === 'reading' ? <View style={{ alignItems: 'flex-end', paddingHorizontal: EDGE, paddingTop: 20 }}><IconButton icon={ICONS.close} label="Cancel" onPress={close} size={36} /></View>
        : step.at !== 'done' && <SheetHeader title={title} note={note} onClose={close} />}
      {body()}
    </KeyboardAvoidingView>
  );
}

/** One thing in the middle of an empty screen, and what to do about it within reach of the thumb. */
function Scene({ top, picture, title, children, foot }: PropsWithChildren<{ top?: ReactNode; picture?: ReactNode; title?: string; foot?: ReactNode }>) {
  const insets = useSafeAreaInsets();
  return (
    <ScrollView contentContainerStyle={{ flexGrow: 1, paddingHorizontal: EDGE, paddingBottom: insets.bottom + 12 }}>
      {top}
      <Animated.View entering={FadeIn.duration(300)} style={{ flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 32 }}>
        {picture && <View style={{ marginBottom: 12 }}>{picture}</View>}
        {title && <T v="title" accessibilityRole="header" style={{ textAlign: 'center' }}>{title}</T>}
        {children}
      </Animated.View>
      {foot}
    </ScrollView>
  );
}

/** Whether the rows add up to what the bank printed. A file with nothing to compare is not blamed for it. */
function Check({ statement: { reconciled, check } }: { statement: ParsedStatement }) {
  const c = useColors();
  const more = check.issues.length - 3;
  const color = reconciled ? c.in : uncheckable(check) ? c.text3 : c.warn;
  const lines = reconciled ? ["Matches your bank's balance"] : check.issues.length ? check.issues.slice(0, 3).map(issueText) : ['Totals do not match'];
  return (
    <View accessible accessibilityLabel={[...lines, more > 0 && `and ${more} more`].filter(Boolean).join('. ')} style={{ flexDirection: 'row', gap: 7, marginTop: 14 }}>
      {!uncheckable(check) && <View style={{ paddingTop: 2 }}><Icon name={reconciled ? ICONS.check : ICONS.warn} size={13} color={color} /></View>}
      <View style={{ flex: 1, gap: 2 }}>
        {lines.map((line, i) => <T key={i} v="small" num color={color}>{line}</T>)}
        {more > 0 && <T v="small" color={c.text3}>{`and ${more} more`}</T>}
      </View>
    </View>
  );
}

const STROKE = 40; // longer than the tick
const AnimatedPath = Animated.createAnimatedComponent(Path);
/** The disc springs up, then the tick is drawn on it. */
function Tick() {
  const c = useColors();
  const disc = useSharedValue(0.4);
  const drawn = useSharedValue(0);
  useEffect(() => {
    disc.value = withSpring(1, { duration: 600, dampingRatio: 0.55 });
    drawn.value = withDelay(180, withSpring(1, { duration: 520, dampingRatio: 1 }));
  }, [disc, drawn]);
  const grow = useAnimatedStyle(() => ({ transform: [{ scale: disc.value }], opacity: Math.min(1, (disc.value - 0.4) * 4) }));
  const draw = useAnimatedProps(() => ({ strokeDashoffset: STROKE * (1 - drawn.value) }));
  return (
    <Animated.View style={[{ width: 76, height: 76, borderRadius: 38, alignItems: 'center', justifyContent: 'center', backgroundColor: c.ink }, grow]}>
      <Svg width={36} height={36} viewBox="0 0 36 36">
        <AnimatedPath d="M8 19.5l7 7L28.5 11" fill="none" stroke={c.onInk} strokeWidth={3.6} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={STROKE} animatedProps={draw} />
      </Svg>
    </Animated.View>
  );
}

/** An amount that arrives: every digit but the first turns from nought to where it belongs. */
function RollIn({ paise, word, color }: { paise: number; word: string; color?: string }) {
  const still = useReducedMotion();
  const [shown, setShown] = useState(still ? paise : 10 ** (String(Math.trunc(paise / 100)).length + 1));
  useEffect(() => {
    const timer = setTimeout(() => setShown(paise), 80);
    return () => clearTimeout(timer);
  }, [paise]);
  return (
    <View accessible accessibilityLabel={`${formatINR(paise)} ${word}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <Rolling paise={shown} color={color} size={34} />
      <T color={color}>{word}</T>
    </View>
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
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: EDGE, paddingTop: 12, gap: 20 }}>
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
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: EDGE, paddingBottom: 32 }}>
      {accounts.length > 0 && (
        <Card>
          {[...accounts.map((a) => ({ value: a.id, label: names[a.id] ?? bankName(a), fact: plural(snapshot!.txns.filter((t) => t.accountId === a.id).length, 'transaction') })), { value: NEW, label: 'New account', fact: undefined }].map((o, i) => (
            <Row key={o.value} first={i === 0} tile={<Tile icon={o.value === NEW ? ICONS.add : ICONS.bank} />} title={o.label} facts={[o.fact]} on={choice === o.value} end={choice === o.value && <Icon name={ICONS.check} size={14} />} onPress={() => setChoice(o.value)} />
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
