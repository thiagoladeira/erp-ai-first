// Valores monetários SEMPRE em centavos (INTEGER). Datas de negócio em 'YYYY-MM-DD'.
export const SCHEMA = /* sql */ `
CREATE TABLE IF NOT EXISTS company (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  trade_name TEXT NOT NULL,
  cnpj TEXT NOT NULL,
  regime TEXT NOT NULL,
  simples_rate_bp INTEGER NOT NULL DEFAULT 600,
  city TEXT NOT NULL,
  uf TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS seq (
  name TEXT PRIMARY KEY,
  value INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS parties (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL CHECK (kind IN ('cliente','fornecedor')),
  name TEXT NOT NULL,
  doc TEXT NOT NULL,
  email TEXT,
  phone TEXT,
  city TEXT
);

CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sku TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('produto','servico')),
  unit TEXT NOT NULL,
  price_cents INTEGER NOT NULL CHECK (price_cents >= 0),
  ncm TEXT,
  service_code TEXT,
  iss_rate_bp INTEGER
);

CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  number INTEGER NOT NULL UNIQUE,
  party_id INTEGER NOT NULL REFERENCES parties(id),
  date TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('aberto','faturado','cancelado')),
  payment_days INTEGER NOT NULL DEFAULT 14,
  notes TEXT
);

CREATE TABLE IF NOT EXISTS order_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id),
  product_id INTEGER NOT NULL REFERENCES products(id),
  qty INTEGER NOT NULL CHECK (qty > 0),
  unit_cents INTEGER NOT NULL CHECK (unit_cents >= 0),
  total_cents INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS quotes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  number INTEGER NOT NULL UNIQUE,
  party_id INTEGER NOT NULL REFERENCES parties(id),
  date TEXT NOT NULL,
  valid_until TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('aberto','aprovado','recusado')),
  payment_days INTEGER NOT NULL DEFAULT 14,
  notes TEXT,
  order_id INTEGER REFERENCES orders(id),
  refusal_reason TEXT,
  sent_at TEXT
);

CREATE TABLE IF NOT EXISTS quote_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  quote_id INTEGER NOT NULL REFERENCES quotes(id),
  product_id INTEGER NOT NULL REFERENCES products(id),
  qty INTEGER NOT NULL CHECK (qty > 0),
  unit_cents INTEGER NOT NULL CHECK (unit_cents >= 0),
  total_cents INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS fiscal_docs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL CHECK (kind IN ('NF-e','NFS-e')),
  number INTEGER NOT NULL,
  series TEXT NOT NULL,
  order_id INTEGER REFERENCES orders(id),
  party_id INTEGER NOT NULL REFERENCES parties(id),
  issued_at TEXT NOT NULL,
  total_cents INTEGER NOT NULL,
  taxes_json TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('autorizada','cancelada')),
  protocol TEXT NOT NULL,
  access_key TEXT NOT NULL,
  simulated INTEGER NOT NULL DEFAULT 1,
  UNIQUE (kind, series, number)
);

CREATE TABLE IF NOT EXISTS titles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type TEXT NOT NULL CHECK (type IN ('receber','pagar')),
  party_id INTEGER NOT NULL REFERENCES parties(id),
  description TEXT NOT NULL,
  category TEXT NOT NULL,
  issue_date TEXT NOT NULL,
  due_date TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  status TEXT NOT NULL CHECK (status IN ('aberto','pago','cancelado')),
  paid_at TEXT,
  document TEXT,
  origin_type TEXT,
  origin_id INTEGER,
  entry_id INTEGER,
  settle_entry_id INTEGER,
  last_reminder_at TEXT
);

-- Razão: lançamentos imutáveis. Correção só por estorno (reversal_of).
CREATE TABLE IF NOT EXISTS journal_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL,
  memo TEXT NOT NULL,
  ref_type TEXT,
  ref_id INTEGER,
  reversal_of INTEGER REFERENCES journal_entries(id),
  reversed_by INTEGER REFERENCES journal_entries(id),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS journal_lines (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entry_id INTEGER NOT NULL REFERENCES journal_entries(id),
  account TEXT NOT NULL,
  debit_cents INTEGER NOT NULL DEFAULT 0 CHECK (debit_cents >= 0),
  credit_cents INTEGER NOT NULL DEFAULT 0 CHECK (credit_cents >= 0)
);

CREATE TRIGGER IF NOT EXISTS journal_lines_no_update BEFORE UPDATE ON journal_lines
BEGIN SELECT RAISE(ABORT, 'Lançamentos são imutáveis: use estorno'); END;
CREATE TRIGGER IF NOT EXISTS journal_lines_no_delete BEFORE DELETE ON journal_lines
WHEN (SELECT COUNT(*) FROM company) > 0
BEGIN SELECT RAISE(ABORT, 'Lançamentos são imutáveis: use estorno'); END;

CREATE TABLE IF NOT EXISTS bank_txns (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL,
  description TEXT NOT NULL,
  amount_cents INTEGER NOT NULL,
  fitid TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL CHECK (status IN ('pendente','conciliado','ignorado')),
  title_id INTEGER REFERENCES titles(id),
  entry_id INTEGER,
  batch TEXT
);

CREATE TABLE IF NOT EXISTS inbox (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,
  agent TEXT NOT NULL,
  title TEXT NOT NULL,
  detail TEXT NOT NULL,
  evidence_json TEXT,
  proposal_json TEXT,
  alternatives_json TEXT,
  status TEXT NOT NULL CHECK (status IN ('pendente','aprovado','rejeitado')),
  created_at TEXT NOT NULL,
  resolved_at TEXT
);

CREATE TABLE IF NOT EXISTS attachments (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS activity (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  actor TEXT NOT NULL,
  channel TEXT NOT NULL,
  action TEXT NOT NULL,
  summary TEXT NOT NULL,
  link TEXT,
  undo_json TEXT,
  undone_at TEXT
);
`;
