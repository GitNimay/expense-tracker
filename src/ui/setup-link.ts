// Carries a pairing link from the system to the setup screen without the key ever entering a route.
import { useEffect, useState } from 'react';
import type { Connection } from '../api.ts';

let waiting: Connection | null = null;
let notify: (() => void) | null = null;

export function receiveSetupLink(params: URLSearchParams) {
  waiting = { url: params.get('url') ?? '', token: params.get('token') ?? '' };
  notify?.();
}
export const setupLinkWaiting = () => waiting !== null;

/** Not inside the hook: React Compiler 1.0 reads `waiting` again where its copy is used, and by then it is empty. */
function take() {
  const link = waiting;
  waiting = null;
  return link;
}

/** Hands the link over once, then forgets it. */
export function useSetupLink(onLink: (c: Connection) => void, ready: boolean) {
  const [n, setN] = useState(0);
  useEffect(() => {
    notify = () => setN((x) => x + 1);
    return () => { notify = null; };
  }, []);
  useEffect(() => {
    const link = ready && take();
    if (link) onLink(link);
  }, [n, ready]);
}
