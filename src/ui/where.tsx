import { Card, Row, Tile } from './kit.tsx';
import { PHONE } from './phone.ts';
import { ICONS } from './theme.ts';

/** What is stored where. Must match src/contract.ts (server), and src/local.ts and src/api.ts (phone). */
export const WhereItLives = () => (
  <Card>
    <Row first tile={<Tile icon={ICONS.cloud} />} title="Server" facts={['Your email address, a scrambled form of your password and recovery code, when you signed up. Dates, amounts, categories, statement periods, banks.']} />
    <Row tile={<Tile icon={ICONS.phone} />} title={`This ${PHONE}`} facts={['A copy of your history, merchants, account names, rules, last 4 digits, your email address and the key that keeps you signed in. Not in backups.']} />
    <Row tile={<Tile icon={ICONS.close} />} title="Never kept" facts={['Your password, statement files and their passwords, account numbers.']} />
  </Card>
);
