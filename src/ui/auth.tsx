import { router } from 'expo-router';
import { useRef, useState, type PropsWithChildren } from 'react';
import { AccessibilityInfo, KeyboardAvoidingView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ApiError, authProblem, cleanCode, cleanEmail, passwordProblem, type AuthRoute } from '../account.ts';
import { LABEL } from '../environment.ts';
import { local } from '../local.ts';
import { wouldLose } from '../session.ts';
import { useData } from './data.tsx';
import { Button, EDGE, Field, IconButton, Notice, T, type Input } from './kit.tsx';
import { confirm } from './lock.tsx';
import { TopBar } from './page.tsx';
import { PHONE } from './phone.ts';
import { Scroll, useClockRoom } from './system';
import { ICONS, useColors } from './theme.ts';

/** Development or Staging, said quietly; nothing in production. */
export function EnvironmentLabel() {
  const c = useColors();
  return LABEL && <T v="small" color={c.text3} style={{ textAlign: 'center' }}>{LABEL}</T>;
}

/** What all screens before the app share: a title on the centre line, one line under it, then the rest. */
export function Door({ title, line, back, children }: PropsWithChildren<{ title: string; line?: string; back?: boolean }>) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const room = insets.top - useClockRoom(); // TopBar leaves the rest
  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: c.canvas }}>
      <Scroll keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: EDGE, paddingTop: room + 36, paddingBottom: insets.bottom + 32 }}>
        <TopBar title={title} left={back && <IconButton icon={ICONS.back} label="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/sign-in'))} />} />
        <View style={{ alignItems: 'center', gap: 4, marginTop: 6 }}>
          <EnvironmentLabel />
          {line && <T v="body" color={c.text3} style={{ textAlign: 'center', maxWidth: 300 }}>{line}</T>}
        </View>
        {children}
      </Scroll>
    </KeyboardAvoidingView>
  );
}

const FORMS = {
  signin: { title: 'Sign in', button: 'Sign in', busy: 'Signing in' },
  signup: { title: 'Create account', button: 'Create account', busy: 'Creating your account' },
  reset: { title: 'New password', button: 'Set password', busy: 'Setting your password' },
} satisfies Record<AuthRoute, unknown>;

/** Sign in, create an account, or set a new password with the recovery code. Signing up with an address that has an account
 *  turns into signing in, with everything typed still there: the first answer may just have got lost. */
export function AuthForm({ route: start }: { route: AuthRoute }) {
  const c = useColors();
  const { movable, authenticate } = useData();
  const [route, setRoute] = useState(start);
  const exists = route !== start;
  const [email, setEmail] = useState(() => (route === 'signup' ? '' : (local.owner() ?? '')));
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState<{ email?: string | null; code?: string | null; password?: string | null }>({});
  const [problem, setProblem] = useState<{ title: string; next?: string } | null>(null);
  const codeField = useRef<Input>(null);
  const passwordField = useRef<Input>(null);
  const words = FORMS[route];
  const fresh = route !== 'signin'; // the password is a new one

  const submit = () => {
    if (busy) return;
    const address = cleanEmail(email);
    const recovery = route === 'reset' ? cleanCode(code) : undefined;
    const found = { email: address ? null : 'Check the email address', code: recovery === null ? 'A recovery code has 20 letters and digits' : null, password: fresh ? passwordProblem(password) : null };
    setWrong(found);
    setProblem(null);
    const first = found.email ?? found.code ?? found.password;
    if (first) AccessibilityInfo.announceForAccessibility(first);
    if (!address || recovery === null || first) return;
    const failed = (e: unknown) => {
      const text = authProblem(route, e);
      const taken = route === 'signup' && e instanceof ApiError && e.status === 409;
      const next = taken ? 'Sign in to it. Settings can make a new recovery code.' : undefined;
      if (taken) setRoute('signin');
      setProblem({ title: text, next });
      AccessibilityInfo.announceForAccessibility(next ? `${text}. ${next}` : text);
      setBusy(false);
    };
    const go = () => {
      setBusy(true);
      authenticate(route, address, password, recovery).catch(failed); // on success this screen gives way to the next
    };
    wouldLose(address).then((loses) => {
      if (!loses) return go();
      confirm('Use another account?', `Merchant names, account names and rules on this ${PHONE} belong to ${local.owner() ?? 'another account'}. They exist only here and will be deleted.`, 'Delete and go on', go);
    }).catch(failed);
  };

  const line = movable ? 'Your history will move to your account.'
    : route === 'reset' ? 'With your recovery code. You get a new one after this.'
      : route === 'signin' && local.owner() ? 'Sign in again to go on.' : undefined;
  return (
    <Door title={words.title} line={line} back={start !== 'signin'}>
      <View style={{ marginTop: 32, gap: 14 }}>
        <Field
          label="Email" error={wrong.email} value={email} onChangeText={setEmail} editable={!busy} keyboardType="email-address" autoCapitalize="none" spellCheck={false}
          textContentType="username" autoComplete="username" returnKeyType="next" submitBehavior="submit" onSubmitEditing={() => (route === 'reset' ? codeField : passwordField).current?.focus()}
        />
        {route === 'reset' && (
          <Field
            ref={codeField} label="Recovery code" placeholder="XXXXX-XXXXX-XXXXX-XXXXX" error={wrong.code} value={code} onChangeText={setCode} editable={!busy} autoCapitalize="characters" spellCheck={false}
            textContentType="none" autoComplete="off" returnKeyType="next" submitBehavior="submit" onSubmitEditing={() => passwordField.current?.focus()}
          />
        )}
        <Field
          ref={passwordField} secret label={route === 'reset' ? 'New password' : 'Password'} placeholder={fresh ? '10 characters or more' : undefined} error={wrong.password} value={password} onChangeText={setPassword} editable={!busy} autoCapitalize="none" spellCheck={false}
          textContentType={fresh ? 'newPassword' : 'password'} autoComplete={fresh ? 'new-password' : 'current-password'} passwordRules={fresh ? 'minlength: 10; maxlength: 128;' : undefined}
          returnKeyType="go" onSubmitEditing={submit}
        />
        {problem && <Notice bad title={problem.title}>{problem.next}</Notice>}
        <View style={{ marginTop: 10 }}><Button kind="main" title={busy ? words.busy : words.button} busy={busy} disabled={!email.trim() || !password || (route === 'reset' && !code.trim())} onPress={submit} /></View>
      </View>
      {route === 'signin' && (
        <View style={{ marginTop: 20, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8 }}>
          {!exists && <Button title="Create account" disabled={busy} onPress={() => router.push('/create-account')} />}
          <Button title="Forgot password" disabled={busy} onPress={() => router.push('/new-password')} />
        </View>
      )}
      <T v="small" color={c.text3} style={{ marginTop: 28, textAlign: 'center' }}>{`Your password, merchants and account numbers never leave this ${PHONE}.`}</T>
    </Door>
  );
}
