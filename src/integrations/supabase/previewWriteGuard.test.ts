import { describe, expect, it, vi } from 'vitest';
import { wrapSupabaseClientForPreview } from './previewWriteGuard';

vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));

/** Cliente falso mínimo que imita la forma encadenable de supabase-js lo
 * suficiente para probar el wrapper sin pegarle a una red/DB real. */
function makeFakeClient() {
  const insertCalled = vi.fn();
  const selectCalled = vi.fn();
  const rpcCalled = vi.fn();
  const uploadCalled = vi.fn();
  const downloadCalled = vi.fn();
  const invokeCalled = vi.fn();

  const makeSelectChain = () => ({
    eq: () => makeSelectChain(),
    then: (resolve: (v: unknown) => unknown) => {
      selectCalled();
      return Promise.resolve(resolve({ data: [{ ok: true }], error: null }));
    },
  });

  const makeInsertChain = () => ({
    select: (_columns?: string) => makeInsertChain(),
    then: (resolve: (v: unknown) => unknown) => {
      insertCalled();
      return Promise.resolve(resolve({ data: { id: 'real-row' }, error: null }));
    },
  });

  const table = {
    select: (_columns?: string) => makeSelectChain(),
    insert: (_values?: unknown) => makeInsertChain(),
    update: (_values?: unknown) => makeInsertChain(),
    upsert: (_values?: unknown) => makeInsertChain(),
    delete: (_options?: unknown) => makeInsertChain(),
  };

  const bucket = {
    download: (_path?: string) => {
      downloadCalled();
      return Promise.resolve({ data: new Blob(), error: null });
    },
    getPublicUrl: () => ({ data: { publicUrl: 'https://example.com/x.png' } }),
    upload: (_path?: string, _body?: unknown) => {
      uploadCalled();
      return Promise.resolve({ data: { path: 'x' }, error: null });
    },
    remove: (_paths?: string[]) => {
      uploadCalled();
      return Promise.resolve({ data: [], error: null });
    },
  };

  const fakeClient = {
    from: (_table?: string) => table,
    rpc: (fn: string) => {
      rpcCalled(fn);
      return Promise.resolve({ data: 'real-rpc-result', error: null });
    },
    storage: { from: (_bucket?: string) => bucket },
    functions: {
      invoke: (name: string) => {
        invokeCalled(name);
        return Promise.resolve({ data: 'real-fn-result', error: null });
      },
    },
    auth: { getSession: () => Promise.resolve({ data: { session: null }, error: null }) },
  };

  return { fakeClient, insertCalled, selectCalled, rpcCalled, uploadCalled, downloadCalled, invokeCalled };
}

describe('wrapSupabaseClientForPreview', () => {
  it('bloquea insert/update/upsert/delete sin llegar a la implementación real', async () => {
    const { fakeClient, insertCalled } = makeFakeClient();
    const guarded = wrapSupabaseClientForPreview(fakeClient as never);

    const result: never = await (guarded as never as typeof fakeClient).from('orders').insert({ total: 1 }) as never;

    expect(insertCalled).not.toHaveBeenCalled();
    expect((result as { error: { code: string } }).error.code).toBe('PREVIEW_WRITE_BLOCKED');
  });

  it('deja pasar select() normalmente, sin interceptar la lectura', async () => {
    const { fakeClient, selectCalled } = makeFakeClient();
    const guarded = wrapSupabaseClientForPreview(fakeClient as never);

    const result = await ((guarded as never as typeof fakeClient).from('orders').select('*') as unknown as Promise<{ data: unknown }>);

    expect(selectCalled).toHaveBeenCalled();
    expect(result.data).toEqual([{ ok: true }]);
  });

  it('bloquea un RPC que no está en la allowlist de solo lectura (ej. redeem_promo_code)', async () => {
    const { fakeClient, rpcCalled } = makeFakeClient();
    const guarded = wrapSupabaseClientForPreview(fakeClient as never);

    const result = await (guarded as never as typeof fakeClient).rpc('redeem_promo_code' as never);

    expect(rpcCalled).not.toHaveBeenCalled();
    expect((result as { error: { code: string } }).error.code).toBe('PREVIEW_WRITE_BLOCKED');
  });

  it('deja pasar un RPC de solo lectura de la allowlist (ej. has_role)', async () => {
    const { fakeClient, rpcCalled } = makeFakeClient();
    const guarded = wrapSupabaseClientForPreview(fakeClient as never);

    const result = await (guarded as never as typeof fakeClient).rpc('has_role' as never);

    expect(rpcCalled).toHaveBeenCalledWith('has_role');
    expect((result as { data: unknown }).data).toBe('real-rpc-result');
  });

  it('permite revisar el margen de un combo y bloquea guardar el costo', async () => {
    const { fakeClient, rpcCalled } = makeFakeClient();
    const guarded = wrapSupabaseClientForPreview(fakeClient as never);

    await (guarded as never as typeof fakeClient).rpc('admin_review_combo_margin');
    const result = await (guarded as never as typeof fakeClient).rpc('admin_reconcile_streaming_sale');

    expect(rpcCalled.mock.calls).toEqual([['admin_review_combo_margin']]);
    expect(result.error).toMatchObject({ code: 'PREVIEW_WRITE_BLOCKED' });
  });

  it('bloquea upload/remove de storage pero deja pasar download/getPublicUrl', async () => {
    const { fakeClient, uploadCalled, downloadCalled } = makeFakeClient();
    const guarded = wrapSupabaseClientForPreview(fakeClient as never);
    const bucket = (guarded as never as typeof fakeClient).storage.from('receipts');

    const uploadResult = await bucket.upload();
    expect(uploadCalled).not.toHaveBeenCalled();
    expect((uploadResult as { error: { code: string } }).error.code).toBe('PREVIEW_WRITE_BLOCKED');

    await bucket.download();
    expect(downloadCalled).toHaveBeenCalled();
  });

  it('bloquea toda invocación de edge functions', async () => {
    const { fakeClient, invokeCalled } = makeFakeClient();
    const guarded = wrapSupabaseClientForPreview(fakeClient as never);

    const result = await (guarded as never as typeof fakeClient).functions.invoke('send-admin-push');

    expect(invokeCalled).not.toHaveBeenCalled();
    expect((result as { error: { code: string } }).error.code).toBe('PREVIEW_WRITE_BLOCKED');
  });

  it('deja auth.* completamente intacto (sin envolver)', () => {
    const { fakeClient } = makeFakeClient();
    const guarded = wrapSupabaseClientForPreview(fakeClient as never);

    expect((guarded as never as typeof fakeClient).auth).toBe(fakeClient.auth);
  });
});
