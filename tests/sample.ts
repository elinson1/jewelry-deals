import { DIAMOND_ID, type DealInput } from '../shared/model.ts';

const ils = (amount: number) => ({ amount, currency: 'ILS' as const });

/** The example from chapter 4 of the spec, with two stone groups. */
export const sampleDeal = (change: Partial<DealInput> = {}): DealInput => ({
  dealDate: '2026-12-16', customerName: 'נועה לוי', notes: '', isPartOfLargerDeal: false,
  price: ils(1_000_000), costMode: 'breakdown', totalCost: null,
  goldCost: ils(200_000), stonesCost: { amount: 100_000, currency: 'USD' }, laborCost: ils(80_000), extraCost: null, extraCostDetails: '',
  usdRate: 33_790, usdRateDate: change.dealDate ?? '2026-12-16', usdRateSource: 'boi',
  jewelryTypeId: 'type-ring', description: 'טבעת אירוסין', goldWeight: 420, goldKarat: 18, goldColor: 'yellow',
  hasCertificate: true, certificateNumber: 'A-1',
  stones: [
    { stoneTypeId: DIAMOND_ID, quantity: 1, weight: 1000, weightFor: 'each', origin: 'natural', shapeId: 'shape-round', color: 'F', clarity: 'VS1', cut: 'Excellent' },
    { stoneTypeId: DIAMOND_ID, quantity: 4, weight: 50, weightFor: 'each', origin: 'lab', shapeId: 'shape-round', color: 'G', clarity: '', cut: '' },
  ],
  ...change,
});
