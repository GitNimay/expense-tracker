// Which server this build belongs to (docs/accounts.md). Built in: nobody types an address.
import environments from '../environments.json' with { type: 'json' };

const name = process.env.EXPO_PUBLIC_ENVIRONMENT || 'production';
if (!Object.hasOwn(environments, name)) throw new Error(`There is no environment called ${name}`);

export const SERVER = environments[name as keyof typeof environments].url;
/** Development, Staging, or nothing in production. */
export const LABEL = name === 'production' ? null : name[0].toUpperCase() + name.slice(1);
