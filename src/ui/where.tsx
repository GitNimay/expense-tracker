import { Card, Row, Tile } from './kit.tsx';
import { ICONS } from './theme.ts';

/** What is stored where. Must match src/contract.ts (server) and src/local.ts (phone). */
export const WhereItLives = () => (
  <Card title="Storage">
    <Row first tile={<Tile icon={ICONS.cloud} />} title="Your server" facts={['Dates, amounts, categories, statement periods, banks']} />
    <Row tile={<Tile icon={ICONS.phone} />} title="This iPhone" facts={['A copy of the above, merchants, account names, rules, last 4 digits, access key. Not in iCloud backup.']} />
    <Row tile={<Tile icon={ICONS.close} />} title="Never kept" facts={['Statement files, passwords, account numbers']} />
  </Card>
);
