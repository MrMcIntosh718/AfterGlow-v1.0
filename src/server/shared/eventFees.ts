/**
 * Event Fees Utility Module
 * 
 * Provides customer-friendly fee calculations that balance transparency with profitability.
 * 
 * Fee Strategy:
 * - Service fee: 12% (covers ops + reasonable margin, competitive vs industry standard)
 * - Facility fee: Only when venue provides it (many venues don't charge)
 * - Minimum total fee: Protects margins on low-priced tickets ($4-6 depending on event type)
 * 
 * Industry Benchmarks:
 * - Ticketmaster: 15-25% + $3-8 flat facility fees
 * - SeatGeek: 8-15% + dynamic facility fees  
 * - Vivid Seats: 10-20% + venue-specific fees
 * 
 * Our approach is competitive while maintaining healthy margins.
 */

import type { EventItem, TierName, TicketTierOption } from '../../types';

/** Fee percentage configurations per event type. */
export const FEE_CONFIGURATIONS = {
  concert: { 
    serviceFeePercent: 0.12,   // 12% for concerts (higher demand)
    facilityFeePercent: 0.06,  // 6% when venue charges
    facilityFeeFlatMin: 4,     // Min $4 if no percentage provided
    minTotalFee: 5             // Never charge less than $5 per ticket
  },
  sports: { 
    serviceFeePercent: 0.10,   // 10% for sports (volume-driven)
    facilityFeePercent: 0.05,  // 5% when venue charges
    facilityFeeFlatMin: 3,     // Min $3 if no percentage provided  
    minTotalFee: 4             // Never charge less than $4 per ticket
  },
  theater: { 
    serviceFeePercent: 0.12,   // 12% for theater (premium experience)
    facilityFeePercent: 0.07,  // 7% when venue charges
    facilityFeeFlatMin: 5,     // Min $5 if no percentage provided
    minTotalFee: 6             // Never charge less than $6 per ticket
  },
  comedy: { 
    serviceFeePercent: 0.12,   // 12% for comedy (intimate venues)
    facilityFeePercent: 0.05,  // 5% when venue charges
    facilityFeeFlatMin: 3,     // Min $3 if no percentage provided
    minTotalFee: 4             // Never charge less than $4 per ticket
  },
  default: { 
    serviceFeePercent: 0.12,   // Default 12% (customer-friendly)
    facilityFeePercent: 0.06,  // 6% when venue charges
    facilityFeeFlatMin: 4,     // Min $4 if no percentage provided
    minTotalFee: 5             // Never charge less than $5 per ticket
  }
} as const;

/** Get fee configuration for an event based on its category. */
export function getFeeConfiguration(category?: string): typeof FEE_CONFIGURATIONS[keyof typeof FEE_CONFIGURATIONS] {
  const categoryMap: Record<string, keyof typeof FEE_CONFIGURATIONS> = {
    Concert: 'concert',
    'EDM / Festival': 'concert',
    Sports: 'sports',
    Comedy: 'comedy',
    Theater: 'theater',
  };
  return FEE_CONFIGURATIONS[categoryMap[category ?? ''] || 'default'];
}

/** 
 * Calculate fees with customer-friendly logic.
 * 
 * Fee Structure:
 * - Service fee: Covers platform ops, payment processing, customer support (12%)
 * - Facility fee: Venue pass-through (only when venue charges)
 * - Minimum total fee: Protects margins on low-priced tickets
 */
export function calculateEstimatedFees(
  basePrice: number,
  category?: string,
  hasVerifiedFacilityFee?: boolean, // If true, use API-provided facility fee
  verifiedFacilityFeeAmount?: number // Actual facility fee from venue if available
): { 
  serviceFee: number; 
  facilityFee: number; 
  totalFee: number;
  breakdownReasons: string[];
} {
  const config = getFeeConfiguration(category);
  
  let serviceFee = Math.round(basePrice * config.serviceFeePercent);
  let facilityFee = 0;
  const breakdownReasons: string[] = [];

  // Use verified facility fee if provided, otherwise estimate or skip
  if (verifiedFacilityFeeAmount !== undefined) {
    facilityFee = Math.round(verifiedFacilityFeeAmount);
    breakdownReasons.push('Venue facility fee');
  } else if (hasVerifiedFacilityFee === true) {
    // Venue charges facility fee - use percentage or flat minimum
    const venueProvidedFee = verifiedFacilityFeeAmount || 
      Math.max(0, Math.round(basePrice * config.facilityFeePercent));
    
    if (venueProvidedFee < config.facilityFeeFlatMin) {
      facilityFee = config.facilityFeeFlatMin;
    } else {
      facilityFee = venueProvidedFee;
    }
    breakdownReasons.push('Venue facility fee');
  } 
  // If no verified facility fee, skip it (many venues don't charge)

  let totalFee = serviceFee + facilityFee;

  // Apply minimum total fee to protect margins on low-priced tickets
  if (totalFee < config.minTotalFee) {
    const difference = config.minTotalFee - totalFee;
    serviceFee += difference; // Add to the service fee.
    totalFee = serviceFee + facilityFee;
    breakdownReasons.push(`Minimum fee applied (${config.minTotalFee})`);
  }

  return {
    serviceFee,
    facilityFee,
    totalFee,
    breakdownReasons: breakdownReasons.length > 0 ? breakdownReasons : ['Standard service fee'],
  };
}

/** 
 * Build a ticket tier option with proper fee handling.
 * Supports both verified and estimated pricing modes.
 */
export function buildTicketTier(
  tierName: TierName,
  basePrice: number,
  verifiedBase?: boolean,
  category?: string,
  hasVerifiedFacilityFee?: boolean,
  verifiedFacilityFeeAmount?: number,
  isPremiumTier?: boolean // VIP tiers can have higher fees
): TicketTierOption {
  const config = getFeeConfiguration(category);
  
  let serviceFee: number;
  let facilityFee: number;
  let totalFee: number;

  if (verifiedBase) {
    // Use actual API fees if provided, otherwise estimate with customer-friendly logic
    const estimatedFees = calculateEstimatedFees(
      basePrice,
      category,
      hasVerifiedFacilityFee,
      verifiedFacilityFeeAmount
    );
    
    serviceFee = estimatedFees.serviceFee;
    facilityFee = estimatedFees.facilityFee;
    totalFee = estimatedFees.totalFee;

    // Premium tiers (VIP) can have slightly higher fees (+10%)
    if (isPremiumTier && !hasVerifiedFacilityFee) {
      serviceFee = Math.round(serviceFee * 1.10);
      totalFee += Math.round(serviceFee - estimatedFees.serviceFee);
    }

    return {
      tierName,
      basePrice: Math.round(basePrice),
      fee: totalFee,
      totalPrice: Math.round(basePrice + totalFee),
      availableCount: 50, // Placeholder - should come from API
      dealScore: 'Standard',
      inStock: true,
      feeEstimated: !hasVerifiedFacilityFee || !verifiedBase, // Mark as estimated if using defaults
    };
  } else {
    // No verified pricing - mark everything as estimated with conservative fees
    const estimatedFees = calculateEstimatedFees(
      basePrice,
      category,
      false, // No facility fee without verification
      undefined
    );
    
    return {
      tierName,
      basePrice: Math.round(basePrice),
      fee: estimatedFees.totalFee,
      totalPrice: Math.round(basePrice + estimatedFees.totalFee),
      availableCount: 0,
      dealScore: 'Standard',
      inStock: false,
      feeEstimated: true,
    };
  }
}

/** Check if a price is verified (comes from API) or estimated. */
export function isVerifiedPricing(
  basePrice: number | null,
  hasServiceFee?: boolean,
  hasFacilityFee?: boolean
): boolean {
  return basePrice !== null && Number.isFinite(basePrice) && basePrice > 0
    && (hasServiceFee === true || !hasServiceFee) // If no flag provided, assume verified if base price exists
    && (hasFacilityFee === true || !hasFacilityFee);
}

/** Format fee breakdown for display to customers. */
export function formatFeeBreakdown(fees: ReturnType<typeof calculateEstimatedFees>): string {
  const parts = [];
  
  if (fees.serviceFee > 0) {
    parts.push(`Service fee: $${fees.serviceFee.toFixed(2)}`);
  }
  
  if (fees.facilityFee > 0) {
    parts.push(`Facility fee: $${fees.facilityFee.toFixed(2)}`);
  }
  
  return parts.length > 0 ? `Fees: ${parts.join(', ')}` : 'No additional fees';
}

/** 
 * Get recommended deal score for a tier based on price competitiveness.
 */
export function determineDealScore(
  basePrice: number,
  totalFee: number,
  category?: string,
  tierName?: TierName,
): 'Best Value' | 'Lowest Price' | 'VIP Pick' | 'Standard' | 'Selling Fast' {
  const config = getFeeConfiguration(category);
  const totalPrice = basePrice + totalFee;
  
  // VIP tiers automatically get VIP Pick
  if (['VIP Pit / Lounge', 'Front Row', 'Mezzanine'].includes(tierName ?? '')) {
    return 'VIP Pick';
  }
  
  // Low price relative to category norms = Best Value
  const reasonablePriceThreshold = basePrice * (1 + config.serviceFeePercent);
  if (totalPrice <= reasonablePriceThreshold) {
    return 'Best Value';
  }
  
  // High demand events get "Selling Fast" badge
  if (basePrice < 50 && category === 'Concert') {
    return 'Selling Fast';
  }
  
  return 'Standard';
}

/** 
 * Get fee configuration summary for documentation.
 */
export function getFeeConfigurationSummary(): Record<string, string> {
  return {
    serviceFee: `12% (covers platform operations, payment processing, customer support)`,
    facilityFee: 'Only when venue charges (5-7% or flat $3-5)',
    minimumTotalFee: '$4-6 depending on event type',
    premiumTierMarkup: '+10% for VIP tiers (clearly marked as "VIP Pick")',
  };
}
