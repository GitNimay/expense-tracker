// Carries a pairing link from the system to the app without the key ever entering a route.
import { useEffect, useState } from 'react';
import type { OldKey } from '../account.ts';

let waiting: OldKey | null = null;
let notify: (() => void) | null = null;

export function receiveSetupLink(params: URLSearchParams) {
  waiting = { url: params.get('url') ?? '', token: params.get('token') ?? '' };
  notify?.();
}

/** Not inside the hook: React Compiler 1.0 reads `waiting` again where its copy is used, and by then it is empty. */
function take() {
  const link = waiting;
  waiting = null;
  return link;
}

/** Hands the link over once, then forgets it. One that came while the app was locked waits until `ready`. */
export function useSetupLink(onLink: (link: OldKey) => void, ready: boolean) {
  const [n, setN] = useState(0);
  useEffect(() => {
    notify = () => setN((x) => x + 1);
    return () => { notify = null; };
  }, []);
  useEffect(() => {
    const link = ready && take();
    if (link) onLink(link);
  }, [n, ready]); // eslint-disable-line react-hooks/exhaustive-deps -- once for each link
}
