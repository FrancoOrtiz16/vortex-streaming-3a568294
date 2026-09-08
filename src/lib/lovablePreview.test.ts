import { describe, expect, it } from 'vitest';
import { isLovablePreviewHost } from './lovablePreview';

describe('isLovablePreviewHost', () => {
  it('reconoce la URL de preview real vista en producción (id-preview--<uuid>.lovable.app)', () => {
    expect(isLovablePreviewHost('id-preview--e40dd367-37ae-4ad6-b19b-114017ecff15.lovable.app')).toBe(true);
  });

  it('reconoce variantes "id-preview-<algo>--<uuid>" y "project--<uuid>"', () => {
    expect(isLovablePreviewHost('id-preview-abc123--e40dd367-37ae-4ad6-b19b-114017ecff15.lovable.app')).toBe(true);
    expect(isLovablePreviewHost('project--e40dd367-37ae-4ad6-b19b-114017ecff15.lovableproject.com')).toBe(true);
    expect(isLovablePreviewHost('e40dd367-37ae-4ad6-b19b-114017ecff15.lovableproject-dev.com')).toBe(true);
  });

  it('NO marca el sitio publicado real (vortex-streaming.lovable.app) como preview', () => {
    expect(isLovablePreviewHost('vortex-streaming.lovable.app')).toBe(false);
  });

  it('NO marca un dominio propio ni localhost como preview', () => {
    expect(isLovablePreviewHost('www.vortex-streaming.com')).toBe(false);
    expect(isLovablePreviewHost('localhost')).toBe(false);
    expect(isLovablePreviewHost('127.0.0.1')).toBe(false);
  });

  it('NO marca un host que solo casualmente termina en una de las zonas', () => {
    expect(isLovablePreviewHost('notlovable.app.evil.com')).toBe(false);
  });
});
