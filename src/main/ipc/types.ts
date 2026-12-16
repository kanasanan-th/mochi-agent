import type { SlimeDatabase } from '../repositories/database.repository';

/* What every register function receives. */
export interface IpcDeps {
  db: SlimeDatabase;
}
