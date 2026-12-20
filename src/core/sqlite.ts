import fs from 'fs';
import path from 'path';

interface StatementLike {
  run(...params: unknown[]): { changes?: number | bigint };
  get(...params: unknown[]): unknown;
  all(...params: unknown[]): unknown[];
}

interface DatabaseLike {
  exec(sql: string): void;
  prepare(sql: string): StatementLike;
  close(): void;
}

interface BunSqliteModule {
  Database: new (filename: string) => DatabaseLike;
}

interface NodeSqliteModule {
  DatabaseSync: new (filename: string) => DatabaseLike;
}

function openNativeDatabase(filePath: string): DatabaseLike {
  const isBun = typeof (globalThis as { Bun?: unknown }).Bun !== 'undefined';
  if (isBun) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const bunSqlite = require('bun:sqlite') as BunSqliteModule;
    return new bunSqlite.Database(filePath);
  }
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const nodeSqlite = require('node:sqlite') as NodeSqliteModule;
  return new nodeSqlite.DatabaseSync(filePath);
}

export class RexorDatabase {
  private readonly db: DatabaseLike;
  private txDepth = 0;

  constructor(filePath: string) {
    if (filePath !== ':memory:') {
      const dir = path.dirname(filePath);
      fs.mkdirSync(dir, { recursive: true });
    }
    this.db = openNativeDatabase(filePath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.db.exec('PRAGMA busy_timeout = 5000;');
  }

  exec(sql: string): void {
    this.db.exec(sql);
  }

  run(sql: string, params: unknown[] = []): { changes: number } {
    const stmt = this.db.prepare(sql);
    const result = stmt.run(...params);
    return { changes: Number(result?.changes ?? 0) };
  }

  get<T>(sql: string, params: unknown[] = []): T | undefined {
    const stmt = this.db.prepare(sql);
    const row = stmt.get(...params);
    return (row === null ? undefined : row) as T | undefined;
  }

  all<T>(sql: string, params: unknown[] = []): T[] {
    const stmt = this.db.prepare(sql);
    return stmt.all(...params) as T[];
  }

  transaction<T>(fn: () => T): T {
    const isOuter = this.txDepth === 0;
    const savepoint = `rxr_sp_${this.txDepth}`;
    this.txDepth += 1;
    try {
      this.db.exec(isOuter ? 'BEGIN IMMEDIATE;' : `SAVEPOINT ${savepoint};`);
      const value = fn();
      this.db.exec(isOuter ? 'COMMIT;' : `RELEASE SAVEPOINT ${savepoint};`);
      return value;
    } catch (err) {
      try {
        this.db.exec(isOuter ? 'ROLLBACK;' : `ROLLBACK TO SAVEPOINT ${savepoint};`);
      } catch {
        // Ignore rollback errors if the connection already rolled back.
      }
      throw err;
    } finally {
      this.txDepth -= 1;
    }
  }

  close(): void {
    this.db.close();
  }
}
