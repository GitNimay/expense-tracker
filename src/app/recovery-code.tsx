import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';
import { Share, View } from 'react-native';
import { showCode } from '../account.ts';
import { Door } from '../ui/auth.tsx';
import { useData } from '../ui/data.tsx';
import { Button, Notice, T } from '../ui/kit.tsx';
import { confirm } from '../ui/lock.tsx';

/** Shown after signing up and after a reset, until the person says it is saved: closing the app does not skip it. */
export default function RecoveryCode() {
  const { recoveryCode, codeSaved } = useData();
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  if (!recoveryCode) return null;
  const code = showCode(recoveryCode);
  const copy = () => Clipboard.setStringAsync(code).then(() => setCopied(true), () => setFailed(true));
  const share = () => Share.share({ message: code }).catch(() => setFailed(true));
  const done = () => confirm('Is it saved?', 'It is not shown again.', 'It is saved', () => void codeSaved().catch(() => setFailed(true)), false, 'Not yet');
  return (
    <Door title="Recovery code" line="The only way in if you forget your password. Keep it somewhere safe.">
      <View accessible accessibilityLabel={`Recovery code: ${code.split('-').map((part) => part.split('').join(' ')).join(', ')}`} style={{ marginTop: 44, marginBottom: 28, alignItems: 'center' }}>
        {[code.slice(0, 11), code.slice(12)].map((part) => (
          <T key={part} v="stat" num selectable numberOfLines={1} adjustsFontSizeToFit style={{ lineHeight: 44, letterSpacing: 1 }}>{part}</T>
        ))}
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 8 }}>
        <Button title={copied ? 'Copied' : 'Copy'} label={copied ? 'Copied' : 'Copy the recovery code'} onPress={copy} />
        <Button title="Share" label="Share the recovery code" onPress={share} />
      </View>
      {failed && <Notice bad title="That did not work. Try again." />}
      <View style={{ marginTop: 44 }}><Button kind="main" title="I saved it" onPress={done} /></View>
    </Door>
  );
}
