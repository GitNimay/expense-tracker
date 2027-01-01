import { Card, Row } from './kit.tsx';

/** What is stored where. Must match src/contract.ts (server) and src/local.ts (phone). */
export const WhereItLives = () => (
  <Card title="Storage">
    <Row first title="Your server" facts={['Dates, amounts, categories, statement periods, banks']} />
    <Row title="This iPhone" facts={['Merchants, account names, rules, last 4 digits, access key. Not in iCloud backup.']} />
    <Row title="Never kept" facts={['Statement files, passwords, account numbers']} />
  </Card>
);
