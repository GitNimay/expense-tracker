import { receiveSetupLink } from '../ui/setup-link.ts';

/** expensetracker://setup?url=&token= is taken out here, so the key is never part of a route. The app stays where it is. */
export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }) {
  try {
    const query = path.indexOf('?');
    if (query < 0 || !/(^|\/)setup\/?$/.test(path.slice(0, query))) return path;
    receiveSetupLink(new URLSearchParams(path.slice(query + 1)));
    return initial ? '/' : null;
  } catch {
    return '/';
  }
}
