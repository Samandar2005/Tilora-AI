/**
 * Smart Cost Router (Section 5.1 & 8.2 #5):
 * Balances Pro traffic across 80% Standard ($0.011/min) and 20% Ultra-Live
 * so the 49 000 so'm Pro Monthly plan sustains >= 67% gross margin.
 */
export type ProRoutingTier = 'standard' | 'ultra_live';

export interface ProRoutingDecision {
  tier: ProRoutingTier;
  estimatedCostPerMinUsd: number;
  reason: string;
}

const STANDARD_COST_PER_MIN_USD = 0.011;
const ULTRA_LIVE_COST_PER_MIN_USD = 0.048;

export function selectProAudioTier(params: {
  monthlyUltraLiveSecUsed: number;
  monthlyStandardSecUsed: number;
  mode: 'FREE_TALK' | 'ROLEPLAY' | 'DTM_CEFR' | 'IELTS' | 'DISPATCH' | 'VISA';
  isPro: boolean;
  /** Optional deterministic selector (0..1) */
  ultraLiveCapRatio?: number;
}): ProRoutingDecision {
  if (!params.isPro) {
    return {
      tier: 'standard',
      estimatedCostPerMinUsd: 0,
      reason: 'free_tier_router',
    };
  }

  const capRatio = params.ultraLiveCapRatio ?? 0.2;
  const totalSec = params.monthlyUltraLiveSecUsed + params.monthlyStandardSecUsed;
  const currentUltraRatio = totalSec > 0 ? params.monthlyUltraLiveSecUsed / totalSec : 0;

  // Prioritize Ultra-Live for high-value interactive interviews while staying <= 20% share
  const highPriorityMode =
    params.mode === 'IELTS' || params.mode === 'VISA' || params.mode === 'DISPATCH';

  if (highPriorityMode && currentUltraRatio < capRatio) {
    return {
      tier: 'ultra_live',
      estimatedCostPerMinUsd: ULTRA_LIVE_COST_PER_MIN_USD,
      reason: 'pro_ultra_live_under_20pct_cap',
    };
  }

  return {
    tier: 'standard',
    estimatedCostPerMinUsd: STANDARD_COST_PER_MIN_USD,
    reason: currentUltraRatio >= capRatio ? 'ultra_live_cap_reached' : 'standard_80pct_tier',
  };
}

export function estimateProMonthlyMarginPct(params: {
  planPriceUzs: number;
  usdToUzsRate?: number;
  standardMinutesUsed: number;
  ultraLiveMinutesUsed: number;
}): number {
  const rate = params.usdToUzsRate ?? 12_800;
  const revenueUsd = params.planPriceUzs / rate;
  if (revenueUsd <= 0) return 0;
  const apiCostUsd =
    params.standardMinutesUsed * STANDARD_COST_PER_MIN_USD +
    params.ultraLiveMinutesUsed * ULTRA_LIVE_COST_PER_MIN_USD;
  return Math.round(((revenueUsd - apiCostUsd) / revenueUsd) * 1000) / 10;
}

/**
 * Decides whether a request may spill over into Row 4 one-time credit buffers
 * (e.g., Tooken Club 10M, Baseten $30, Alibaba Qwen, Scaleway) when Rows 1-3 are exhausted.
 * Background jobs & low-priority requests preserve one-time credits; live user sessions
 * and Pro users always retain overflow protection.
 */
export function selectLlmBufferPolicy(params: {
  isPro: boolean;
  workload: 'live_voice' | 'roleplay' | 'exam' | 'background_batch';
}): 'allow_credit_buffer' | 'free_only' {
  if (params.workload === 'background_batch') {
    return 'free_only';
  }
  if (params.isPro || params.workload === 'live_voice' || params.workload === 'exam') {
    return 'allow_credit_buffer';
  }
  return 'allow_credit_buffer';
}
