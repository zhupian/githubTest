import type { DeductionItem } from '../types/audit';

export interface TieredDeductionRule {
  count: number;
  base: number;
  perExtra?: number;
  cap: number;
  reason: (count: number) => string;
}

export function clampScore(score: number): number {
  return Math.max(0, Math.min(100, Math.round(score)));
}

export function applyTieredDeductions(
  initialScore: number,
  tiers: TieredDeductionRule[],
): { score: number; deductions: DeductionItem[] } {
  let score = initialScore;
  const deductions: DeductionItem[] = [];

  for (const tier of tiers) {
    if (tier.count <= 0) continue;
    const perExtra = tier.perExtra ?? tier.base;
    const rawDrop =
      tier.perExtra === undefined
        ? tier.count * tier.base
        : tier.base + (tier.count - 1) * perExtra;
    const points = Math.min(tier.cap, rawDrop);
    if (points <= 0) continue;
    score -= points;
    deductions.push({
      reason: tier.reason(tier.count),
      points,
    });
  }

  return {
    score: clampScore(score),
    deductions,
  };
}
