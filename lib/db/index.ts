import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { SCHEMA } from "./schema";
import { seed } from "./seed";

export type DB = DatabaseSync;

// Fora da pasta do projeto: o dev server vigia arquivos e entraria em loop a cada escrita do SQLite.
const DB_PATH = process.env.ERP_DB_PATH ?? path.join(os.homedir(), ".orbe-erp", "demo.db");

const g = globalThis as unknown as { __erpDb?: DatabaseSync };

function open(file: string): DatabaseSync {
  if (file !== ":memory:") fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
  db.exec(SCHEMA);
  const row = db.prepare("SELECT COUNT(*) AS n FROM company").get() as { n: number };
  if (row.n === 0) seed(db);
  // Bancos criados antes dos orçamentos não têm essa sequência.
  db.exec("INSERT OR IGNORE INTO seq (name, value) VALUES ('orcamento', 300)");
  return db;
}

export function getDb(): DatabaseSync {
  if (!g.__erpDb) g.__erpDb = open(DB_PATH);
  return g.__erpDb;
}

/** Banco isolado em memória (testes). */
export function createMemoryDb(): DatabaseSync {
  return open(":memory:");
}

/** Apaga tudo e semeia de novo — para repetir a demonstração. */
export function resetDb(db: DatabaseSync = getDb()) {
  const tables = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
    .all() as { name: string }[];
  db.exec("PRAGMA foreign_keys = OFF;");
  db.exec("DELETE FROM company"); // libera o gatilho de imutabilidade do razão
  for (const t of tables) db.exec(`DELETE FROM "${t.name}"`);
  db.exec("DELETE FROM sqlite_sequence");
  db.exec("PRAGMA foreign_keys = ON;");
  seed(db);
}

export function tx<T>(db: DatabaseSync, fn: () => T): T {
  db.exec("BEGIN");
  try {
    const r = fn();
    db.exec("COMMIT");
    return r;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
