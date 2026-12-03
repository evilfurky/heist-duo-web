/** Business types unlock by shop level (§1.1). SOURCE: plan §1.1; multipliers PLACEHOLDER. */
export type BusinessTypeId = 'market' | 'bookstore' | 'tech';

export interface BusinessTypeDef {
  id: BusinessTypeId;
  name: string;
  unlockLevel: number;
  incomeMultiplier: number;
  switchCost: number;
  propsModelId: string;
  color: number;
}

export const BUSINESS_TYPES: Record<BusinessTypeId, BusinessTypeDef> = {
  market: { id: 'market', name: 'Market', unlockLevel: 1, incomeMultiplier: 1, switchCost: 0, propsModelId: 'props.market', color: 0x3fbf5f },
  bookstore: { id: 'bookstore', name: 'Bookstore', unlockLevel: 3, incomeMultiplier: 1.15, switchCost: 2500, propsModelId: 'props.bookstore', color: 0xc9843a },
  tech: { id: 'tech', name: 'Tech Store', unlockLevel: 5, incomeMultiplier: 1.3, switchCost: 12000, propsModelId: 'props.tech', color: 0x3a8fd9 },
};

export const BUSINESS_TYPE_ORDER: readonly BusinessTypeId[] = ['market', 'bookstore', 'tech'];
