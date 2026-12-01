/** Dinheiro é sempre inteiro em centavos. Nunca float. */
export type Cents = number;

const fmt = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

export function brl(cents: Cents): string {
  return fmt.format(cents / 100);
}

/** Aceita "1.234,56", "1234.56", "R$ 1.234,56", 1234.56 → centavos. */
export function toCents(value: string | number): Cents {
  if (typeof value === "number") return Math.round(value * 100);
  let s = value.replace(/[R$\s]/g, "");
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  const n = Number(s);
  if (!Number.isFinite(n)) throw new Error(`Valor inválido: ${value}`);
  return Math.round(n * 100);
}

/** Aplica alíquota em pontos-base (600 = 6%) com arredondamento meio-para-cima. */
export function applyRate(cents: Cents, bp: number): Cents {
  return Math.round((cents * bp) / 10000);
}

export function assertCents(c: number, label = "valor") {
  if (!Number.isInteger(c)) throw new Error(`${label} deve ser inteiro em centavos`);
}
