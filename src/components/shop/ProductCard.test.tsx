import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import type { Product } from '@/hooks/useProducts';
import ProductCard from './ProductCard';

vi.mock('@/integrations/supabase/client', () => ({ supabase: {} }));
vi.mock('@/store/cartStore', () => ({ blockedByMaintenance: () => false }));
vi.mock('@/lib/adminWhatsAppStore', () => ({ useAdminWhatsAppNumber: (fallback: string) => fallback }));
vi.mock('@/hooks/useCart', () => ({ useCart: () => ({ items: [], subtotal: 0 }) }));
vi.mock('@/context/CurrencyContext', () => ({
  useCurrency: () => ({ convertToVES: (amount: number) => amount, formatMoney: String }),
}));
vi.mock('@/hooks/useResellerPrice', () => ({
  default: () => ({
    isReseller: false,
    getPrice: (_id: string, price: number) => price,
    getPriceWithoutPromo: (_id: string, price: number) => price,
  }),
}));
vi.mock('@/hooks/useProviderStockMap', () => ({ useProviderStockMap: () => new Map() }));
vi.mock('@/hooks/useComboStockMap', () => ({ useComboStockMap: () => [] }));
vi.mock('@/hooks/useComboEmailRequirement', () => ({
  useComboEmailRequirementMap: () => ({}),
  useComboPasswordRequirementMap: () => ({}),
}));
vi.mock('@/hooks/shop/useStockClaim', () => ({ useStockClaim: () => ({ blocked: null }) }));
vi.mock('@/hooks/shop/useBundlePromotions', () => ({ useBundlePromotions: () => [] }));

const combo: Product = {
  id: 'combo-month', name: 'Netflix & Disney+ & Max', description: '', category: 'Combos' as Product['category'],
  image: '/combo.png', image_scale: 100, price: 8, group_name: 'Streaming triple', plan_type: '1 Mes',
  duration_days: 30, plan_badge: null, screen_count: null, quality_label: null, badge: null, orden_prioridad: 0,
  account_type: null, tier_name: null, is_available: true, is_featured: false, is_upcoming: false, requires_email: false,
  requires_password: false, is_renewable: true, color: null, secondary_color: null, promo_regular_price: null,
  promo_ends_at: null, manual_out_of_stock: false,
};

it('refreshes the scaled image of the selected combo plan without resetting the selection', () => {
  const quarter = { ...combo, id: 'combo-quarter', plan_type: '3 Meses', image_scale: 80 };
  const card = (variant: Product) => (
    <MemoryRouter><ProductCard product={combo} variants={[combo, variant]} index={0} /></MemoryRouter>
  );
  const { rerender } = render(card(quarter));
  const logo = screen.getByRole('img', { name: combo.name });
  expect(logo).toHaveStyle({ transform: 'scale(1)' });

  const picker = screen.getByRole('combobox');
  fireEvent.change(picker, { target: { value: quarter.id } });
  expect(logo).toHaveStyle({ transform: 'scale(0.8)' });
  rerender(card({ ...quarter, image_scale: 150 }));
  expect(picker).toHaveValue(quarter.id);
  expect(logo).toHaveStyle({ transform: 'scale(1.5)' });
});
