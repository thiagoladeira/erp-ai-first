import { applyRate, type Cents } from "./money";

export interface TaxLine {
  name: string;
  base: Cents;
  rate_bp: number;
  value: Cents;
  note: string;
}

export interface TaxResult {
  regime: string;
  lines: TaxLine[];
  /** Provisão do DAS (Simples Nacional) que vai para o razão. */
  das_provision: Cents;
}

// Alíquotas de TESTE da Reforma Tributária em 2026 (informativas no documento).
const CBS_TEST_BP = 90; // 0,9%
const IBS_TEST_BP = 10; // 0,1%
const IBPT_PRODUTOS_BP = 1345; // tributos aproximados (Lei 12.741), média ilustrativa

export function computeTaxes(
  kind: "NF-e" | "NFS-e",
  total: Cents,
  opts: { simplesRateBp: number; issRateBp?: number },
): TaxResult {
  const lines: TaxLine[] = [];
  if (kind === "NF-e") {
    lines.push({
      name: "ICMS (CSOSN 102)",
      base: total,
      rate_bp: 0,
      value: 0,
      note: "Simples Nacional: sem destaque de ICMS",
    });
    lines.push({
      name: "Tributos aproximados (IBPT)",
      base: total,
      rate_bp: IBPT_PRODUTOS_BP,
      value: applyRate(total, IBPT_PRODUTOS_BP),
      note: "Lei 12.741/2012, informativo",
    });
  } else {
    const iss = opts.issRateBp ?? 200;
    lines.push({
      name: "ISS",
      base: total,
      rate_bp: iss,
      value: applyRate(total, iss),
      note: "Incluído no DAS (Simples Nacional)",
    });
  }
  lines.push({
    name: "CBS (teste 2026)",
    base: total,
    rate_bp: CBS_TEST_BP,
    value: applyRate(total, CBS_TEST_BP),
    note: "Reforma Tributária: destaque informativo",
  });
  lines.push({
    name: "IBS (teste 2026)",
    base: total,
    rate_bp: IBS_TEST_BP,
    value: applyRate(total, IBS_TEST_BP),
    note: "Reforma Tributária: destaque informativo",
  });
  return {
    regime: "Simples Nacional",
    lines,
    das_provision: applyRate(total, opts.simplesRateBp),
  };
}
