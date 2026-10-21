import { describe, expect, it } from 'vitest';
import { INDEXABLE_PATHS, NOINDEX_PATHS, PUBLIC_PATHS } from '../../routes.config.js';

describe('public search visibility', () => {
  it('excludes streaming from search without removing public access', () => {
    expect(NOINDEX_PATHS).toContain('/streaming');
    expect(INDEXABLE_PATHS).not.toContain('/streaming');
    expect(PUBLIC_PATHS).toContain('/streaming');
  });

  it('excludes the reseller streaming storefront from search', () => {
    expect(NOINDEX_PATHS).toContain('/hazte-reseller');
    expect(INDEXABLE_PATHS).not.toContain('/hazte-reseller');
    expect(PUBLIC_PATHS).toContain('/hazte-reseller');
  });

  it('keeps home and gaming indexable', () => {
    expect(INDEXABLE_PATHS).toContain('/');
    expect(INDEXABLE_PATHS).toContain('/gaming');
    expect(NOINDEX_PATHS).not.toContain('/');
    expect(NOINDEX_PATHS).not.toContain('/gaming');
  });
});