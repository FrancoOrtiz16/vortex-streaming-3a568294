import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  rows: [] as Array<{ id: string; name: string; account_type: string | null; terms: string | null }>,
  error: null as { message: string } | null,
  reads: 0,
  comboRows: [] as Array<{ id: string; service_id: string | null }>,
}));

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: (table: string) => ({
      select: () => ({
        in: async (column: 'id' | 'name', values: string[]) => {
          db.reads += 1;
          return {
            data: table === 'combo_subscription_items'
              ? db.comboRows.filter((row) => values.includes(row.id))
              : db.rows.filter((row) => values.includes(row[column])),
            error: db.error,
          };
        },
      }),
    }),
  },
}));

import { fetchCredentialTerms, resolveServiceTerms } from './serviceTerms';
import { renderCredentialMessage } from '@/components/reseller/resellerMessageTemplates';

describe('credential terms resolution', () => {
  beforeEach(() => {
    db.rows = [];
    db.error = null;
    db.reads = 0;
    db.comboRows = [];
  });

  it('uses the linked product instead of another plan sharing its name', async () => {
    db.rows = [
      { id: 'other-plan', name: 'Capcut Pro', account_type: null, terms: 'other-plan-policy' },
      { id: 'purchased-plan', name: 'Capcut Pro', account_type: null, terms: 'purchased-plan-policy' },
    ];
    const terms = await fetchCredentialTerms({ service_id: 'purchased-plan', service_name: 'Capcut Pro' });
    expect(terms).toBe(db.rows[1].terms);
  });

  it('reads the inventory again for each send, including updated terms', async () => {
    const product = { id: 'capcut', name: 'Capcut Pro', account_type: null, terms: 'policy-v1' };
    db.rows = [product];
    const ref = { service_id: product.id, service_name: product.name };
    const first = await fetchCredentialTerms(ref);
    product.terms = 'policy-v2';
    const second = await fetchCredentialTerms(ref);
    expect(second).toBe(product.terms);
    expect(second).not.toBe(first);
    expect(db.reads).toBe(4);
  });

  it('resolves legacy subscriptions and combo items by exact name without an id', async () => {
    const product = { id: 'capcut', name: 'Capcut Pro', account_type: null, terms: 'capcut-policy' };
    db.rows = [product];
    expect(await fetchCredentialTerms({ service_name: product.name })).toBe(product.terms);
  });

  it('uses the terms configured for the combo alone', async () => {
    db.rows = [
      { id: 'combo', name: 'Combo', account_type: null, terms: 'combo-policy' },
      { id: 'capcut', name: 'Capcut Pro', account_type: null, terms: 'capcut-policy' },
      { id: 'canva', name: 'Canva', account_type: null, terms: null },
    ];
    const result = await fetchCredentialTerms(
      { service_id: 'combo', service_name: 'Combo' },
      [{ service_id: 'capcut', service_name: 'Capcut Pro' }, { service_name: 'Canva' }],
    );
    expect(result).toBe('combo-policy');
  });

  it('includes identical conditions only once for a combo without its own terms', async () => {
    db.rows = [
      { id: 'netflix', name: 'Netflix Perfil', account_type: null, terms: 'No compartas la clave.' },
      { id: 'disney', name: 'Disney+ Perfil', account_type: null, terms: 'No compartas  la clave.' },
      { id: 'canva', name: 'Canva', account_type: null, terms: 'Acepta la invitación por correo.' },
    ];
    const result = await fetchCredentialTerms({ service_name: 'Combo' }, [
      { service_id: 'netflix', service_name: 'Netflix Perfil' },
      { service_id: 'disney', service_name: 'Disney+ Perfil' },
      { service_id: 'canva', service_name: 'Canva' },
    ]);
    expect(result).toBe('No compartas la clave.\n\nAcepta la invitación por correo.');
  });

  it('rejects failed reads instead of sending generic terms', async () => {
    db.error = { message: 'read failed' };
    await expect(fetchCredentialTerms({ service_name: 'Capcut Pro' })).rejects.toEqual(db.error);
  });

  it('resolves combo product links even when credential RPCs omit service ids', async () => {
    db.comboRows = [{ id: 'combo-item', service_id: 'purchased-plan' }];
    db.rows = [
      { id: 'other-plan', name: 'Capcut Pro', account_type: null, terms: 'wrong-plan-policy' },
      { id: 'purchased-plan', name: 'Capcut Pro', account_type: null, terms: 'correct-plan-policy' },
    ];
    const result = await fetchCredentialTerms(
      { service_name: 'Combo' },
      [{ id: 'combo-item', service_name: 'Capcut Pro' }],
    );
    expect(result).toContain(db.rows[1].terms);
    expect(result).not.toContain(db.rows[0].terms);
  });

  it('replaces fixed rules in legacy reseller templates with current product conditions', () => {
    const currentTerms = 'current-inventory-policy';
    const obsoleteRule = 'obsolete-device-rule';
    const template = `{{servicio}}\n⚠️ REGLAS DE USO:\n• ${obsoleteRule}\n\u200b🍿`;
    const result = renderCredentialMessage(template, { servicio: 'Capcut Pro', terminos: currentTerms });
    expect(result).toContain(currentTerms);
    expect(result).not.toContain(obsoleteRule);
  });

  it('includes product conditions when a custom reseller template lacks the terms token', () => {
    const terms = 'current-inventory-policy';
    expect(renderCredentialMessage('{{servicio}}', { servicio: 'Capcut Pro', terminos: terms })).toContain(terms);
  });

  it('uses defaults only when the product has no configured terms', async () => {
    const product = { id: 'canva', name: 'Canva', account_type: null, terms: null };
    db.rows = [product];
    expect(await fetchCredentialTerms({ service_name: product.name })).toBe(resolveServiceTerms(product));
  });
});