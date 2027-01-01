import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { errorText, useData } from '../ui/data.tsx';
import { host } from '../ui/format.ts';
import { Button, Field, Message, Notice, SheetHeader } from '../ui/kit.tsx';
import { confirm } from '../ui/lock.tsx';
import { receiveSetupLink, useSetupLink } from '../ui/setup-link.ts';
import { useColors } from '../ui/theme.ts';
import { WhereItLives } from '../ui/where.tsx';

export default function Setup() {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const { connection, connect } = useData();
  const [url, setUrl] = useState('');
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const fill = (link: { url: string; token: string }) => {
    setUrl(link.url.replace(/^https:\/\//, '').replace(/\/$/, ''));
    setToken(link.token);
    setProblem(link.url && link.token ? null : 'This link is incomplete');
  };
  // A browser puts the key in the address. Swap that route for a clean one, which then takes the link over.
  const params = useLocalSearchParams<{ url?: string; token?: string }>();
  const exposed = !!params.url || !!params.token;
  useSetupLink(fill, !exposed);
  useEffect(() => {
    if (!exposed) return;
    receiveSetupLink(new URLSearchParams({ url: params.url ?? '', token: params.token ?? '' }));
    router.replace('/setup');
  }, [exposed]);

  // Shown and typed as a bare host. Anything but https is refused before the key is sent (src/api.ts).
  const address = /^https?:\/\//.test(url.trim()) ? url.trim() : `https://${url.trim()}`;
  const save = async () => {
    setBusy(true);
    setProblem(null);
    try {
      await connect({ url: address, token: token.trim() });
      setToken('');
      router.replace('/');
    } catch (e) {
      const text = errorText(e);
      setProblem(text.startsWith('Your access key') ? 'Access key not accepted' : text);
      setBusy(false);
    }
  };
  const submit = () => {
    if (!connection) return void save();
    confirm('Replace your connection?', `${host(address)} instead of ${host(connection.url)}. Nothing is deleted.`, 'Replace', save);
  };

  return (
    <KeyboardAvoidingView behavior="padding" enabled={Platform.OS === 'ios'} style={{ flex: 1, backgroundColor: c.canvas, paddingTop: connection ? 0 : insets.top }}>
      {connection && <SheetHeader title="Connect again" note={`Now using ${host(connection.url)}`} onClose={() => (router.canGoBack() ? router.back() : router.replace('/'))} />}
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: insets.bottom + 32 }}>
        {!connection && <Message title="Connect your server">Open your pairing link, or type it in.</Message>}
        <View style={{ marginTop: 20, marginBottom: 20, gap: 12 }}>
          <Field label="Server" placeholder="name.workers.dev" value={url} onChangeText={setUrl} keyboardType="url" autoCapitalize="none" autoComplete="off" />
          <Field label="Access key" value={token} onChangeText={setToken} secureTextEntry autoCapitalize="none" autoComplete="off" textContentType="none" />
          {problem && <Notice bad title={problem} />}
          <View style={{ marginTop: 8 }}><Button kind="main" title={busy ? 'Testing' : 'Connect'} busy={busy} disabled={!url.trim() || !token.trim()} onPress={submit} /></View>
        </View>
        <WhereItLives />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
