import { DIAMOND_ID, type DealInput, type StoneInput } from '../shared/model.ts';

const ils = (amount: number) => ({ amount, currency: 'ILS' as const });
const usd = (amount: number) => ({ amount, currency: 'USD' as const });
const noCertificate = { hasCertificate: false, certificateTypeId: '', certificateNumber: '' };

export const sampleStone = (change: Partial<StoneInput> = {}): StoneInput => ({
  stoneTypeId: DIAMOND_ID, quantity: 1, weight: 1000, weightFor: 'each', origin: 'natural', shapeId: 'shape-round', color: 'F', clarity: 'VS1', cut: 'Excellent',
  cost: usd(80_000), costBasis: 'total', ...noCertificate, ...change,
});

/** The example from chapter 4 of the spec: gold 2,000 ₪, stones $1,000 in two groups ($800 and $200), extra 800 ₪, rate 3.379. */
export const sampleDeal = (change: Partial<DealInput> = {}): DealInput => ({
  dealDate: '2026-12-16', customerName: 'נועה לוי', notes: '', isPartOfLargerDeal: false,
  price: ils(1_000_000), costMode: 'breakdown', totalCost: null,
  goldCost: ils(200_000), goldCostBasis: 'total', extraCost: ils(80_000), extraCostDetails: 'תעודה ואריזה',
  referralBasis: 'amount', referralCost: null, referralPercent: null, referrerName: '',
  usdRate: 33_790, usdRateDate: change.dealDate ?? '2026-12-16', usdRateSource: 'boi',
  jewelryTypeId: 'type-ring', description: 'טבעת אירוסין', goldWeight: 420, goldKarat: 18, goldColor: 'yellow',
  hasCertificate: true, certificateTypeId: 'cert-gia', certificateNumber: 'A-1',
  stones: [
    sampleStone({ hasCertificate: true, certificateTypeId: 'cert-gia', certificateNumber: '2141' }),
    sampleStone({ quantity: 4, weight: 50, origin: 'lab', color: 'G', clarity: '', cut: '', cost: usd(20_000) }),
  ],
  ...change,
});
