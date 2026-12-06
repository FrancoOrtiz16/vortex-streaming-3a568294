import { expect, it, vi } from 'vitest';
import { renderAdminMessage } from './adminMessageTemplates';
import { getComboChangeMessageValues, getEditedComboAccesses, getLatestSavedComboAccesses } from './comboCredentialChanges';

vi.mock('@/integrations/supabase/client', () => ({ supabase: {} }));

const prime = {
  id: 'prime', service_name: 'Prime Video', credential_email: 'old-prime@example.com',
  credential_password: 'prime-pass', profile_name: 'Perfil Prime', profile_pin: '1111',
};
const disney = {
  id: 'disney', service_name: 'Disney+', credential_email: 'disney@example.com',
  credential_password: 'disney-pass', profile_name: 'Perfil Disney', profile_pin: '2222',
};

it('scopes the default message and custom fields to the service whose email was edited', () => {
  const changed = getEditedComboAccesses(
    [{ ...prime, credential_email: 'new-prime@example.com' }, disney], [prime, disney], new Set([prime.id]),
  );
  const values = getComboChangeMessageValues(changed);
  const message = renderAdminMessage('credential_change', undefined, values);
  expect(message).toContain('Prime Video');
  expect(message).toContain('new-prime@example.com');
  expect(message).not.toContain('Disney+');
  expect(message).not.toContain('disney@example.com');
  expect(renderAdminMessage('credential_change', '{{servicio}}\n{{correo}}\n{{contrasena}}\n{{perfil}}\n{{pin}}', values))
    .toBe('Prime Video\nnew-prime@example.com\nprime-pass\nPerfil Prime\n1111');
});

it('excludes automatically filled fields and reverted edits from a draft change', () => {
  expect(getEditedComboAccesses([prime, disney], [prime, { ...disney, credential_email: '' }], new Set([prime.id])))
    .toEqual([]);
});

it('uses only the most recent saved group and returns no accesses without a known change', () => {
  const older = '2026-12-05T18:00:00.123400+00:00';
  const recent = '2026-12-05T18:00:00.123500+00:00';
  expect(getLatestSavedComboAccesses([prime, disney], { prime: recent, disney: older })).toEqual([prime]);
  expect(getLatestSavedComboAccesses([prime, disney], { prime: recent, disney: recent })).toEqual([prime, disney]);
  expect(getLatestSavedComboAccesses([prime, disney], { prime: null })).toEqual([]);
});
