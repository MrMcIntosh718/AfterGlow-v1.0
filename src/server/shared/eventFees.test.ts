import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTicketTier, calculateEstimatedFees } from './eventFees';

test('minimum fee is reflected in both the breakdown and total', () => {
  for (const [category, minimum] of [['Concert', 5], ['Sports', 4], ['Theater', 6], ['Comedy', 4]] as const) {
    const fees = calculateEstimatedFees(10, category);
    assert.equal(fees.totalFee, minimum);
    assert.equal(fees.totalFee, fees.serviceFee + fees.facilityFee);
    const tier = buildTicketTier('General Admission', 10, false, category);
    assert.equal(tier.fee, minimum);
    assert.equal(tier.totalPrice, 10 + minimum);
  }
});

test('fees above the minimum retain the venue and service breakdown', () => {
  const fees = calculateEstimatedFees(100, 'Concert', true, 7);
  assert.equal(fees.serviceFee, 12);
  assert.equal(fees.facilityFee, 7);
  assert.equal(fees.totalFee, 19);
});
