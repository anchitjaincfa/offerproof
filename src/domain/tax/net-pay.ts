import type { Money } from "@/contracts/money";
import { ZERO, add, sub, toUnits } from "@/domain/money/money";
import { type FederalEstimate, type FicaEstimate, federalIncomeTax, ficaTax } from "./federal";
import { type StateEstimate, stateIncomeTax } from "./state";
import { TAX_ESTIMATE_DISCLAIMER, type FilingStatus, type Supported } from "./types";

export interface NetPayEstimate {
  readonly gross: Money;
  readonly federal: FederalEstimate;
  readonly fica: FicaEstimate;
  readonly state: Supported<StateEstimate>;
  readonly totalTax: Money;
  readonly net: Money;
  readonly effectiveRate: number;
  readonly disclaimer: string;
  /** True when the state was unsupported and its tax is therefore missing, not zero. */
  readonly stateTaxOmitted: boolean;
}

/**
 * Federal + FICA + state, combined.
 *
 * When a state is unsupported its tax is OMITTED and the omission is flagged.
 * It is never silently treated as zero, which would make a high-tax state look
 * like Texas.
 */
export function estimateNetPay(args: {
  grossWages: Money;
  filingStatus: FilingStatus;
  stateCode: string;
  preTaxDeductions?: Money;
}): NetPayEstimate {
  const federal = federalIncomeTax({
    grossWages: args.grossWages,
    filingStatus: args.filingStatus,
    preTaxDeductions: args.preTaxDeductions,
  });
  const fica = ficaTax({ grossWages: args.grossWages, filingStatus: args.filingStatus });
  const state = stateIncomeTax({ grossWages: args.grossWages, stateCode: args.stateCode });

  const stateTax: Money = state.supported ? state.tax : ZERO;
  const totalTax = add(add(federal.tax, fica.total), stateTax);

  return {
    gross: args.grossWages,
    federal,
    fica,
    state,
    totalTax,
    net: sub(args.grossWages, totalTax),
    effectiveRate: args.grossWages.micros === 0n ? 0 : toUnits(totalTax) / toUnits(args.grossWages),
    disclaimer: TAX_ESTIMATE_DISCLAIMER,
    stateTaxOmitted: !state.supported,
  };
}
