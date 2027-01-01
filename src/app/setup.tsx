import { router, useLocalSearchParams } from 'expo-router';
import { useEffect } from 'react';
import { receiveSetupLink } from '../ui/setup-link.ts';

/** A browser has no +native-intent.ts and puts the pairing key in the address. This takes it over and leaves. */
export default function Setup() {
  const { url = '', token = '' } = useLocalSearchParams<{ url?: string; token?: string }>();
  useEffect(() => {
    if (url || token) receiveSetupLink(new URLSearchParams({ url, token }));
    router.replace('/');
  }, [url, token]);
  return null;
}
