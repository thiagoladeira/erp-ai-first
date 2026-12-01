/** CPF e CNPJ: validação dos dígitos verificadores (módulo 11) e formatação. */

const onlyDigits = (s: string) => s.replace(/\D/g, "");

function checkDigit(digits: string, weights: number[]): number {
  const sum = weights.reduce((s, w, i) => s + Number(digits[i]) * w, 0);
  const r = sum % 11;
  return r < 2 ? 0 : 11 - r;
}

export function isValidCpf(value: string): boolean {
  const d = onlyDigits(value);
  if (d.length !== 11 || /^(\d)\1+$/.test(d)) return false;
  const w1 = [10, 9, 8, 7, 6, 5, 4, 3, 2];
  const w2 = [11, 10, 9, 8, 7, 6, 5, 4, 3, 2];
  return checkDigit(d, w1) === Number(d[9]) && checkDigit(d, w2) === Number(d[10]);
}

export function isValidCnpj(value: string): boolean {
  const d = onlyDigits(value);
  if (d.length !== 14 || /^(\d)\1+$/.test(d)) return false;
  const w1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const w2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  return checkDigit(d, w1) === Number(d[12]) && checkDigit(d, w2) === Number(d[13]);
}

export type DocCheck = { ok: true; kind: "CPF" | "CNPJ"; formatted: string } | { ok: false; error: string };

export function validateDoc(value: string): DocCheck {
  const d = onlyDigits(value);
  if (d.length === 11)
    return isValidCpf(d) ? { ok: true, kind: "CPF", formatted: formatDoc(d) } : { ok: false, error: `CPF ${value} é inválido (dígito verificador não confere)` };
  if (d.length === 14)
    return isValidCnpj(d) ? { ok: true, kind: "CNPJ", formatted: formatDoc(d) } : { ok: false, error: `CNPJ ${value} é inválido (dígito verificador não confere)` };
  return { ok: false, error: `"${value}" não é CPF (11 dígitos) nem CNPJ (14 dígitos)` };
}

export function formatDoc(value: string): string {
  const d = onlyDigits(value);
  if (d.length === 11) return d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4");
  if (d.length === 14) return d.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, "$1.$2.$3/$4-$5");
  return value;
}

export const sameDoc = (a: string, b: string) => onlyDigits(a) === onlyDigits(b);
