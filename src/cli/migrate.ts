import { withDatabase } from './with-database';

void withDatabase(async (orm) => {
  const applied = await orm.migrator.up();
  console.log(`Applied ${applied.length} migration(s)`);
  return 0;
});
