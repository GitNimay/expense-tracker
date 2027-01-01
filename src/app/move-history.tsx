import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { local } from '../local.ts';
import { Door } from '../ui/auth.tsx';
import { errorText, useData } from '../ui/data.tsx';
import { Button, T } from '../ui/kit.tsx';
import { confirm } from '../ui/lock.tsx';
import { PHONE } from '../ui/phone.ts';
import { Spinner } from '../ui/system';
import { useColors } from '../ui/theme.ts';

/** Signed in, and this phone still holds the key from before there were accounts. Nothing of the app is shown until that is settled. */
export default function MoveHistory() {
  const c = useColors();
  const { email, moveHistory, leaveHistory, changeAccount } = useData();
  const [state, setState] = useState<'moving' | 'taken' | 'wrong' | { failed: string }>('moving');
  const ask = useCallback(() => moveHistory().then((answer) => { if (answer !== 'moved') setState(answer); }, (e) => setState({ failed: errorText(e) })), [moveHistory]);
  useEffect(() => { void ask(); }, [ask]);
  const again = () => { setState('moving'); void ask(); };
  const fail = (e: unknown) => setState({ failed: errorText(e) });
  const other = () => void changeAccount().catch(fail);
  const without = () => {
    const names = local.owner() !== email && local.precious() ? ` The merchant names, account names and rules on this ${PHONE} belong to it and are deleted.` : '';
    confirm('Go on without it?', `The earlier history stays on the server.${names}`, 'Go on without it', () => void leaveHistory().catch(fail), !!names);
  };

  if (state === 'moving') {
    return (
      <Door title="Your history">
        <View accessible accessibilityLabel="Moving your history" accessibilityState={{ busy: true }} style={{ paddingTop: 72, alignItems: 'center', gap: 14 }}>
          <Spinner color={c.text3} />
          <T v="body" color={c.text3}>Moving it to your account</T>
        </View>
      </Door>
    );
  }
  const line = state === 'taken' ? 'It already belongs to another account. Sign in with that one.'
    : state === 'wrong' ? `The key on this ${PHONE} no longer opens it. Open a new pairing link, then try again.`
      : `Not moved yet. ${state.failed}`;
  return (
    <Door title="Your history" line={line}>
      <View accessibilityLiveRegion="polite" style={{ marginTop: 36 }}>
        {state === 'taken' ? <Button kind="main" title="Use another account" onPress={other} /> : <Button kind="main" title="Try again" onPress={again} />}
      </View>
      <View style={{ marginTop: 20, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8 }}>
        {state !== 'taken' && <Button title="Use another account" onPress={other} />}
        {typeof state === 'string' && <Button title="Go on without it" onPress={without} />}
      </View>
      {typeof state === 'string' && <T v="small" color={c.text3} style={{ marginTop: 28, textAlign: 'center' }}>{`Nothing is lost, on the server or on this ${PHONE}.`}</T>}
    </Door>
  );
}
