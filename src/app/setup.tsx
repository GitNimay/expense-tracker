import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { errorText, useData } from '../ui/data.tsx';
import { host } from '../ui/format.ts';
import { Button, EDGE, Field, Notice, SheetHeader, T, Tile } from '../ui/kit.tsx';
import { confirm } from '../ui/lock.tsx';
import { receiveSetupLink, useSetupLink } from '../ui/setup-link.ts';
import { PHONE, RouteSheet, Scroll, useSheetTop } from '../ui/system';
import { ICONS, useColors } from '../ui/theme.ts';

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

  const leave = () => (router.canGoBack() ? router.back() : router.replace('/'));
  const below = useSheetTop();
  const page = (
    <KeyboardAvoidingView behavior="padding" enabled={Platform.OS !== 'web'} keyboardVerticalOffset={connection ? below : 0} style={{ flex: 1, backgroundColor: c.canvas, paddingTop: connection ? 0 : insets.top }}>
      {connection && <SheetHeader title="Connect again" note={`Now using ${host(connection.url)}`} onClose={leave} />}
      <Scroll keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: EDGE, paddingBottom: insets.bottom + 32 }}>
        {!connection && (
          <View style={{ alignItems: 'center', gap: 6, paddingTop: 56, paddingBottom: 12 }}>
            <View style={{ marginBottom: 12 }}><Tile icon={ICONS.link} size={72} /></View>
            <T v="title" accessibilityRole="header" style={{ textAlign: 'center' }}>Connect your server</T>
            <T v="body" color={c.text3} style={{ textAlign: 'center' }}>Open your pairing link, or type it in.</T>
          </View>
        )}
        <View style={{ marginTop: 20, marginBottom: 20, gap: 12 }}>
          <Field label="Server" placeholder="name.workers.dev" value={url} onChangeText={setUrl} keyboardType="url" autoCapitalize="none" autoComplete="off" />
          <Field label="Access key" value={token} onChangeText={setToken} secureTextEntry autoCapitalize="none" autoComplete="off" textContentType="none" />
          {problem && <Notice bad title={problem} />}
          <View style={{ marginTop: 8 }}><Button kind="main" title={busy ? 'Testing' : 'Connect'} busy={busy} disabled={!url.trim() || !token.trim()} onPress={submit} /></View>
        </View>
        <T v="small" color={c.text3} style={{ textAlign: 'center' }}>Merchants and account numbers never leave this {PHONE}.</T>
      </Scroll>
    </KeyboardAvoidingView>
  );
  return connection ? <RouteSheet onClose={leave}>{page}</RouteSheet> : page;
}
