import { MikroORM } from '@mikro-orm/postgresql';
import { databaseOptions } from '../config/database';

/** Runs one job against DATABASE_URL, then disconnects. The job returns the exit code. */
export async function withDatabase(job: (orm: MikroORM) => Promise<number>): Promise<void> {
  const url = process.env['DATABASE_URL'];
  if (!url) throw new Error('DATABASE_URL is required');

  const orm = await MikroORM.init(databaseOptions(url, 1));
  try {
    process.exitCode = await job(orm);
  } finally {
    await orm.close();
  }
}
