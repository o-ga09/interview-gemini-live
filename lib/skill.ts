/** 評価基準の重みの合計として正しい値(%)。 */
export const WEIGHT_TOTAL = 100;

export type WeightedCriterion = { weight: number };

/** 評価基準の重み(%)の合計。 */
export function totalWeight(criteria: ReadonlyArray<WeightedCriterion>): number {
  return criteria.reduce((sum, c) => sum + c.weight, 0);
}

/** 重みの合計がちょうど 100% か。 */
export function isWeightTotalValid(total: number): boolean {
  return total === WEIGHT_TOTAL;
}
