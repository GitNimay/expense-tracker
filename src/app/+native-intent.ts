import { receiveSetupLink } from '../ui/setup-link.ts';

/** expensetracker://setup?url=&token= becomes a plain /setup, so the key is never part of a route. */
export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  try {
    const query = path.indexOf('?');
    if (query < 0 || !/(^|\/)setup\/?$/.test(path.slice(0, query))) return path;
    receiveSetupLink(new URLSearchParams(path.slice(query + 1)));
    return '/setup';
  } catch {
    return '/';
  }
}
