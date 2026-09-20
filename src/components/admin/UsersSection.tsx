import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { motion } from 'framer-motion';
import { CheckCircle, XCircle, Shield, Trash2, Copy, CheckCircle2, Search, MoreVertical, X } from 'lucide-react';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import type { Tables } from '@/integrations/supabase/types';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { MetricTile } from './MetricTile';
import { FilterChip } from './FilterChip';
import { useRealtimeRefresh } from '@/hooks/admin/useRealtimeRefresh';

type Profile = Tables<'profiles'>;

function getServiceStatus(activeSubscriptionUserIds: Set<string>, userId: string): { label: string; className: string } {
  if (activeSubscriptionUserIds.has(userId)) {
    return { label: 'Activo', className: 'status-chip success' };
  }

  return { label: 'Sin servicio', className: 'status-chip neutral' };
}

export function UsersSection() {
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [activeSubscriptionUserIds, setActiveSubscriptionUserIds] = useState<Set<string>>(new Set());
  const [resellerUserIds, setResellerUserIds] = useState<Set<string>>(new Set());
  const [adminUserIds, setAdminUserIds] = useState<Set<string>>(new Set());
  const [allResellerUserIds, setAllResellerUserIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [serviceFilter, setServiceFilter] = useState<'all' | 'noService'>('all');
  const [currentPage, setCurrentPage] = useState(1);
  const channelsRef = useRef<RealtimeChannel[]>([]);
  const scrollKey = 'usersSectionScrollY';
  const rowsPerPage = 15;

  const AVATAR_COLORS = ['#2F6FED', '#8B5CF6', '#EF4444', '#F59E0B', '#22C55E'];
  const getAvatarColor = (seed: string) => {
    let hash = 0;
    for (let i = 0; i < seed.length; i++) hash = seed.charCodeAt(i) + ((hash << 5) - hash);
    return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
  };
  const getInitials = (name: string) => {
    const trimmed = (name || '').trim();
    if (!trimmed) return '??';
    const parts = trimmed.split(/\s+/);
    return parts.length === 1 ? parts[0].slice(0, 2).toUpperCase() : (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  };

  const fetchData = async () => {
    try {
      const profilesRes = await supabase.from('profiles').select('*').order('created_at', { ascending: false });

      if (profilesRes.error) {
        throw new Error('Error cargando usuarios');
      }

      setProfiles((profilesRes.data as Profile[]) ?? []);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Error desconocido';
      toast.error(message);
    } finally {
      setLoading(false);
    }
  };

  const fetchActiveSubscriptionsForVisibleUsers = async (userIds: string[]) => {
    if (userIds.length === 0) {
      setActiveSubscriptionUserIds(new Set());
      return;
    }

    try {
      const { data, error } = await supabase
        .from('subscriptions')
        .select('user_id')
        .eq('status', 'active')
        .in('user_id', userIds);

      if (error) {
        throw new Error('Error cargando estados de servicio');
      }

      const activeIds = new Set<string>((data as Array<{ user_id: string }> | []).map((row) => row.user_id));
      setActiveSubscriptionUserIds(activeIds);
    } catch (error: unknown) {
      console.warn('[UsersSection] active subscription fetch failed:', error);
      setActiveSubscriptionUserIds(new Set());
    }
  };

  const fetchResellerRolesForVisibleUsers = async (userIds: string[]) => {
    if (userIds.length === 0) {
      setResellerUserIds(new Set());
      return;
    }

    try {
      const { data, error } = await supabase
        .from('user_roles')
        .select('user_id')
        .in('user_id', userIds)
        .eq('role', 'reseller' as any);

      if (error) {
        throw new Error('Error cargando roles de reseller');
      }

      const resellerIds = new Set<string>(((data || []) as Array<{ user_id: string }>).map((row) => row.user_id));
      setResellerUserIds(resellerIds);
    } catch (error: unknown) {
      console.warn('[UsersSection] reseller roles fetch failed:', error);
      setResellerUserIds(new Set());
    }
  };

  // Se trae el set completo (no solo la página visible) porque también se usa
  // para excluir admins de los KPIs agregados de "Usuarios registrados".
  const fetchAllAdminUserIds = async () => {
    try {
      const { data, error } = await supabase
        .from('user_roles')
        .select('user_id')
        .eq('role', 'admin' as any);

      if (error) {
        throw new Error('Error cargando roles de admin');
      }

      const adminIds = new Set<string>(((data || []) as Array<{ user_id: string }>).map((row) => row.user_id));
      setAdminUserIds(adminIds);
    } catch (error: unknown) {
      console.warn('[UsersSection] admin roles fetch failed:', error);
      setAdminUserIds(new Set());
    }
  };

  // Igual que fetchAllAdminUserIds pero para resellers: se necesita el set
  // completo (no solo la página visible) para que "Sin servicio activo"
  // pueda excluirlos sobre la lista entera de clientes, no solo la página
  // actual.
  const fetchAllResellerUserIds = async () => {
    try {
      const { data, error } = await supabase
        .from('user_roles')
        .select('user_id')
        .eq('role', 'reseller' as any);

      if (error) {
        throw new Error('Error cargando roles de reseller');
      }

      const resellerIds = new Set<string>(((data || []) as Array<{ user_id: string }>).map((row) => row.user_id));
      setAllResellerUserIds(resellerIds);
    } catch (error: unknown) {
      console.warn('[UsersSection] all reseller roles fetch failed:', error);
      setAllResellerUserIds(new Set());
    }
  };

  const toggleResellerRole = async (profile: Profile) => {
    try {
      const isReseller = resellerUserIds.has(profile.user_id);

      if (isReseller) {
        const { error } = await supabase
          .from('user_roles')
          .delete()
          .eq('user_id', profile.user_id)
          .eq('role', 'reseller' as any);

        if (error) {
          throw new Error(error.message);
        }

        setResellerUserIds((prev) => {
          const next = new Set(prev);
          next.delete(profile.user_id);
          return next;
        });
        toast.success('Reseller eliminado');
        return;
      }

      const { error } = await supabase.from('user_roles').insert([
        {
          user_id: profile.user_id,
          role: 'reseller' as any,
        },
      ]);

      if (error) {
        throw new Error(error.message);
      }

      setResellerUserIds((prev) => {
        const next = new Set(prev);
        next.add(profile.user_id);
        return next;
      });

      // Aplica los precios globales de resellers (definidos en "Precios de Revendedores")
      // para que el nuevo reseller quede con las mismas condiciones que el resto.
      try {
        const { data: defaults, error: defaultsError } = await supabase
          .from('reseller_price_defaults' as any)
          .select('service_id, custom_price, discount_percent');

        if (!defaultsError && defaults && defaults.length > 0) {
          await supabase.from('reseller_prices').insert(
            (defaults as unknown as Array<{ service_id: string; custom_price: number | null; discount_percent: number | null }>).map(
              (d) => ({
                reseller_id: profile.user_id,
                service_id: d.service_id,
                custom_price: d.custom_price,
                discount_percent: d.discount_percent,
              }),
            ),
          );
        }
      } catch (defaultsCopyError: unknown) {
        console.warn('[UsersSection] Failed to copy reseller price defaults:', defaultsCopyError);
      }

      toast.success('Reseller agregado');
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : 'Error desconocido');
    }
  };

  useEffect(() => {
    let isMounted = true;

    void fetchData();
    void fetchAllAdminUserIds();
    void fetchAllResellerUserIds();

    // Restore scroll position if admin reloaded page
    try {
      const stored = sessionStorage.getItem(scrollKey);
      if (stored && isMounted) {
        const y = parseInt(stored, 10);
        setTimeout(() => window.scrollTo(0, y), 0);
      }
    } catch (e) {
      console.warn('[UsersSection] scroll restore failed', e);
    }

    return () => {
      isMounted = false;
      channelsRef.current.forEach(channel => supabase.removeChannel(channel));
      channelsRef.current = [];
      try { sessionStorage.setItem(scrollKey, String(window.scrollY)); } catch (e) { console.warn('[UsersSection] save scroll failed', e); }
    };
  }, []);

  useEffect(() => {
    if (profiles.length === 0) return;

    const profilesChannel = supabase
      .channel('profiles-changes')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, (payload) => {
        if (payload.eventType === 'UPDATE') {
          // Antes se ocultaba de la lista cualquier perfil que quedara con
          // is_active=false + is_verified=false + verificado=false — pero
          // toggleActive (banear) solo toca is_active, así que un cliente
          // real que nunca verificó su teléfono caía en esta combinación
          // exacta y desaparecía de "Usuarios" al banearlo, sin forma de
          // verlo para desbanearlo. fetchData (la carga inicial) nunca
          // filtró por estos campos, así que ocultarlo solo acá era
          // además inconsistente con un simple refresco de la página.
          const updatedProfile = payload.new as Profile;
          setProfiles(prev => prev.map(p => p.id === updatedProfile.id ? updatedProfile : p));
        } else if (payload.eventType === 'INSERT') {
          setProfiles(prev => [(payload.new as Profile), ...prev]);
        } else if (payload.eventType === 'DELETE') {
          setProfiles(prev => prev.filter(p => p.id !== (payload.old as Profile).id));
        }
      })
      .subscribe();

    channelsRef.current = [profilesChannel];
    return () => {
      supabase.removeChannel(profilesChannel);
    };
  }, [profiles.length]);

  // 'profiles' no está acá: el canal manual de arriba ('profiles-changes')
  // ya lo cubre parcheando el state en memoria — tenerlo en las dos partes
  // duplicaba el trabajo en cada cambio (patch inmediato + refetch completo
  // de la tabla entera 400ms después) sin ningún beneficio real.
  useRealtimeRefresh('admin-users', ['user_roles', 'subscriptions'], () => {
    void fetchData();
    void fetchAllAdminUserIds();
    void fetchAllResellerUserIds();
  });


  const [resellerActiveCount, setResellerActiveCount] = useState(0);
  const [activeServiceUserIds, setActiveServiceUserIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    const fetchGlobalCounts = async () => {
      try {
        const { count } = await supabase
          .from('user_roles')
          .select('user_id', { count: 'exact', head: true })
          .eq('role', 'reseller' as any);
        setResellerActiveCount(count ?? 0);
      } catch (e) {
        console.warn('[UsersSection] reseller count fetch failed:', e);
      }

      try {
        const { data } = await supabase.from('subscriptions').select('user_id').eq('status', 'active');
        setActiveServiceUserIds(new Set((data ?? []).map((row) => row.user_id)));
      } catch (e) {
        console.warn('[UsersSection] active service count fetch failed:', e);
      }
    };
    void fetchGlobalCounts();
  }, [profiles.length]);

  // El admin puede tener su propio perfil/servicio de prueba, pero nunca debe
  // contar como un usuario/cliente normal en estos KPIs.
  const nonAdminProfiles = useMemo(
    () => profiles.filter((p) => !adminUserIds.has(p.user_id)),
    [profiles, adminUserIds],
  );

  const activeServiceUserCount = useMemo(
    () => Array.from(activeServiceUserIds).filter((id) => !adminUserIds.has(id)).length,
    [activeServiceUserIds, adminUserIds],
  );

  const usersWithoutWhatsapp = useMemo(
    () => nonAdminProfiles.filter((p) => !p.phone || !p.phone.trim()).length,
    [nonAdminProfiles],
  );

  const [deletingUserId, setDeletingUserId] = useState<string | null>(null);
  const [copiedEmailId, setCopiedEmailId] = useState<string | null>(null);
  const [pwdModalOpen, setPwdModalOpen] = useState(false);
  const [pwdModalUser, setPwdModalUser] = useState<Profile | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);

  // "Sin servicio activo" es solo para clientes particulares: excluye
  // admins (no tienen suscripción propia) y también resellers (compran
  // para revender, no son el público de este seguimiento comercial).
  const noServiceProfiles = useMemo(
    () => nonAdminProfiles
      .filter((p) => !allResellerUserIds.has(p.user_id))
      .filter((p) => !activeServiceUserIds.has(p.user_id)),
    [nonAdminProfiles, allResellerUserIds, activeServiceUserIds],
  );

  const filteredProfiles = useMemo(() => {
    const base = serviceFilter === 'noService' ? noServiceProfiles : profiles;
    const query = searchQuery.trim().toLowerCase();
    if (!query) return base;
    return base.filter((profile) => {
      const name = profile.display_name?.toLowerCase() || '';
      const email = profile.email?.toLowerCase() || '';
      return name.includes(query) || email.includes(query);
    });
  }, [profiles, noServiceProfiles, serviceFilter, searchQuery]);

  const currentProfiles = useMemo(
    () => filteredProfiles.slice((currentPage - 1) * rowsPerPage, currentPage * rowsPerPage),
    [filteredProfiles, currentPage],
  );

  const totalResults = filteredProfiles.length;
  const totalPages = Math.max(1, Math.ceil(totalResults / rowsPerPage));

  const visibleUserIds = useMemo(
    () => currentProfiles.map((profile) => profile.user_id).filter(Boolean),
    [currentProfiles],
  );

  const hasResellerRole = useCallback((userId: string) => resellerUserIds.has(userId), [resellerUserIds]);
  const hasAdminRole = useCallback((userId: string) => adminUserIds.has(userId), [adminUserIds]);

  useEffect(() => {
    void fetchActiveSubscriptionsForVisibleUsers(visibleUserIds);
    void fetchResellerRolesForVisibleUsers(visibleUserIds);
  }, [visibleUserIds]);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  const handleSearchChange = (value: string) => {
    setSearchQuery(value);
    setCurrentPage(1);
  };

  const handleServiceFilterChange = (value: 'all' | 'noService') => {
    setServiceFilter(value);
    setCurrentPage(1);
  };

  const handleCopyNoServiceList = async () => {
    if (noServiceProfiles.length === 0) {
      toast.error('No hay clientes sin servicio activo para copiar');
      return;
    }
    const text = noServiceProfiles
      .map((p) => `${p.display_name || p.email || 'Sin nombre'} — ${p.phone?.trim() || 'Sin WhatsApp'}`)
      .join('\n');
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`${noServiceProfiles.length} contactos copiados al portapapeles`);
    } catch (e) {
      toast.error('No se pudo copiar la lista');
    }
  };

  const handleCopyEmail = async (id: string, email: string) => {
    try {
      await navigator.clipboard.writeText(email);
      setCopiedEmailId(id);
      // small feedback
      setTimeout(() => setCopiedEmailId(null), 2000);
      toast.success('Email copiado al portapapeles');
    } catch (e) {
      toast.error('No se pudo copiar el email');
    }
  };

  const deleteUserFromWeb = async (profile: Profile) => {
    try {
      setDeletingUserId(profile.id);

      const confirmed = window.confirm(
        `¿Eliminar definitivamente a ${profile.display_name || profile.email || profile.id}? 
Esta acción no se puede deshacer y el usuario podrá re-registrarse.`
      );
      if (!confirmed) {
        setDeletingUserId(null);
        return;
      }

      // promo_code_redemptions/promo_codes referencian auth.users(id) SIN
      // on delete cascade (ver supabase/promo_codes_setup.sql) — si el
      // usuario canjeó un código o es dueño de uno, el RPC de borrado de
      // Auth del Paso 3 fallaba por la FK, pero profiles ya estaba borrado
      // (Paso 2), dejando una cuenta de Auth huérfana y logueable sin
      // ningún perfil. Se limpian acá, antes de tocar profiles/Auth.
      const { data: ownedCodes } = await supabase
        .from('promo_codes' as any)
        .select('id')
        .eq('owner_user_id', profile.user_id) as { data: Array<{ id: string }> | null };
      const ownedCodeIds = (ownedCodes ?? []).map((c) => c.id);

      // Step 1: Delete related records first to avoid FK violations. Si
      // cualquiera de estos falla, cortar acá en vez de seguir borrando el
      // perfil/la cuenta de Auth — antes se ignoraban los errores y podían
      // quedar subscriptions/orders/payment_history huérfanas con un
      // user_id que ya no tiene perfil ni cuenta.
      const cascadeDeletes: Array<{ table: string; result: { error: { message: string } | null } }> = [
        {
          table: 'promo_code_redemptions (como cliente)',
          result: await supabase.from('promo_code_redemptions' as any).delete().eq('customer_user_id', profile.user_id),
        },
        ...(ownedCodeIds.length > 0
          ? [{
              table: 'promo_code_redemptions (de sus códigos)',
              result: await supabase.from('promo_code_redemptions' as any).delete().in('promo_code_id', ownedCodeIds),
            }]
          : []),
        { table: 'promo_codes', result: await supabase.from('promo_codes' as any).delete().eq('owner_user_id', profile.user_id) },
        { table: 'gaming_topup_orders', result: await supabase.from('gaming_topup_orders').delete().eq('user_id', profile.user_id) },
        { table: 'service_reviews', result: await supabase.from('service_reviews').delete().eq('user_id', profile.user_id) },
        { table: 'push_subscriptions', result: await supabase.from('push_subscriptions').delete().eq('user_id', profile.user_id) },
        { table: 'reseller_prices', result: await supabase.from('reseller_prices').delete().eq('reseller_id', profile.user_id) },
        { table: 'gaming_reseller_prices', result: await supabase.from('gaming_reseller_prices').delete().eq('reseller_id', profile.user_id) },
        { table: 'cart_snapshots', result: await supabase.from('cart_snapshots').delete().eq('user_id', profile.user_id) },
        { table: 'page_events', result: await supabase.from('page_events').delete().eq('user_id', profile.user_id) },
        { table: 'subscriptions', result: await supabase.from('subscriptions').delete().eq('user_id', profile.user_id) },
        { table: 'orders', result: await supabase.from('orders').delete().eq('user_id', profile.user_id) },
        { table: 'payment_history', result: await supabase.from('payment_history').delete().eq('user_id', profile.user_id) },
        { table: 'user_roles', result: await supabase.from('user_roles').delete().eq('user_id', profile.user_id) },
      ];

      const failedDelete = cascadeDeletes.find((d) => d.result.error);
      if (failedDelete) {
        throw new Error(`Error eliminando ${failedDelete.table}: ${failedDelete.result.error!.message}`);
      }

      // Step 2: Delete from profiles table
      const { error: profileError } = await supabase
        .from('profiles')
        .delete()
        .eq('id', profile.id);

      if (profileError) {
        throw new Error('Error eliminando perfil: ' + profileError.message);
      }

      // Step 3: Delete from Supabase Auth via edge function (verifica rol admin
      // en el servidor y usa service role; los RPC directos quedaron revocados
      // para que ningún usuario logueado pueda borrar cuentas ajenas).
      const { data: authResult, error: authError } = await supabase.functions.invoke('admin-delete-user', {
        body: { user_id: profile.user_id },
      });

      if (authError || (authResult && (authResult as any).error)) {
        const message = (authResult as any)?.error || authError?.message || 'Error desconocido';
        toast.warning('Perfil eliminado, pero no se pudo eliminar el acceso de Auth: ' + message);
      } else {
        toast.success('Usuario eliminado definitivamente. Puede re-registrarse.');
      }


      // Remove from local state
      setProfiles(prev => prev.filter(p => p.id !== profile.id));

    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : 'Error desconocido');
    } finally {
      setDeletingUserId(null);
    }
  };

  const toggleActive = async (profile: Profile) => {
    try {
      const nextActive = profile.is_active !== false ? false : true;
      const { data, error } = await supabase
        .from('profiles')
        .update({ is_active: nextActive })
        .eq('id', profile.id)
        .select('*')
        .single();

      if (error || !data) {
        throw new Error('Error actualizando');
      }

      setProfiles((prev) =>
        prev.map((p) => (p.id === profile.id ? (data as Profile) : p)),
      );

      toast.success(nextActive ? 'Usuario activado' : 'Usuario desactivado (baneado)');
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : 'Error desconocido');
    }
  };

  const handleSavePassword = async () => {
    setPasswordError('');
    if (!pwdModalUser) return;
    if (newPassword.length < 8) {
      setPasswordError('La contraseña debe tener al menos 8 caracteres');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('Las contraseñas no coinciden');
      return;
    }

    try {
      setSavingPassword(true);

      const { data, error } = await supabase.functions.invoke('admin-reset-password', {
        body: { user_id: pwdModalUser.user_id, new_password: newPassword },
      });

      const remoteError = (data as any)?.error;
      if (error || remoteError) throw new Error(remoteError || error!.message);


      toast.success('✅ Contraseña actualizada correctamente');
      setPwdModalOpen(false);
      setPwdModalUser(null);
      setNewPassword('');
      setConfirmPassword('');
      setPasswordError('');
    } catch (err: unknown) {
      toast.error('❌ Error: ' + (err instanceof Error ? err.message : 'Error desconocido'));
    } finally {
      setSavingPassword(false);
    }
  };

  if (loading) return <div className="text-muted-foreground text-sm">Cargando usuarios...</div>;

  return (
    <div>
      <div className="flex items-center gap-3 mb-6">
        <Shield className="w-5 h-5 text-primary" />
        <h2 className="font-display font-bold text-xl">User Control Center</h2>
      </div>

      <div className="kpis">
        <MetricTile label="Usuarios registrados" value={nonAdminProfiles.length} />
        <MetricTile label="Revendedores activos" value={resellerActiveCount} color="var(--admin-purple)" />
        <MetricTile
          label="Con servicio activo"
          value={activeServiceUserCount}
          color="var(--admin-green)"
          hint={nonAdminProfiles.length > 0 ? `${Math.round((activeServiceUserCount / nonAdminProfiles.length) * 100)}% de la base` : undefined}
        />
        <MetricTile label="Sin WhatsApp" value={usersWithoutWhatsapp} color="var(--admin-amber)" critical={usersWithoutWhatsapp > 0} hint="No se les puede entregar" />
      </div>

      <div className="glass rounded-xl overflow-hidden">
        <div className="admin-table-card">
          <div className="card-header">
            <div>
              <p className="font-medium text-white">Usuarios</p>
              <p className="text-xs text-muted-foreground">Gestiona usuarios, estado y servicios.</p>
            </div>
            <div className="flex items-center gap-2 flex-wrap justify-end">
              <FilterChip active={serviceFilter === 'all'} onClick={() => handleServiceFilterChange('all')}>
                Todos ({profiles.length})
              </FilterChip>
              <FilterChip active={serviceFilter === 'noService'} onClick={() => handleServiceFilterChange('noService')}>
                Sin servicio activo ({noServiceProfiles.length})
              </FilterChip>
              <button
                type="button"
                onClick={handleCopyNoServiceList}
                disabled={noServiceProfiles.length === 0}
                className="admin-btn disabled:opacity-40 disabled:cursor-not-allowed"
                title="Copia nombre y WhatsApp de todos los clientes sin servicio activo"
              >
                <Copy className="w-3.5 h-3.5 inline-block mr-1.5" />
                Copiar sin servicio
              </button>
              <div className="relative w-full max-w-sm">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
                <input
                  type="text"
                  placeholder="Buscar por usuario o email..."
                  value={searchQuery}
                  onChange={(e) => handleSearchChange(e.target.value)}
                  className="w-full pl-10 pr-4 py-2 rounded-xl bg-secondary/60 border border-border text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary transition-colors"
                />
              </div>
            </div>
          </div>

          <div className="search-row flex items-center justify-between gap-2 flex-wrap">
            <span className="text-xs sm:text-sm">Mostrando {currentProfiles.length} de {totalResults} usuarios</span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={currentPage === 1}
                onClick={() => setCurrentPage(prev => Math.max(1, prev - 1))}
                className="admin-btn"
              >‹ Anterior</button>
              <button
                type="button"
                disabled={currentPage === totalPages}
                onClick={() => setCurrentPage(prev => Math.min(totalPages, prev + 1))}
                className="admin-btn"
              >Siguiente ›</button>
            </div>
          </div>

          <div className="md:hidden">
            <Accordion type="multiple" className="space-y-2">
              {currentProfiles.map((p) => {
                const svcStatus = getServiceStatus(activeSubscriptionUserIds, p.user_id);
                const hasPhone = Boolean(p.phone && p.phone.trim());
                return (
                  <AccordionItem key={p.id} value={p.id}>
                    <AccordionTrigger className="w-full rounded-xl border border-white/10 bg-[#0d0d14] px-3">
                      <div className="flex items-center gap-3 flex-1 min-w-0 text-left">
                        <div
                          className="w-7 h-7 rounded-full flex items-center justify-center text-white text-[11px] font-semibold shrink-0"
                          style={{ background: getAvatarColor(p.user_id || p.display_name || p.email || '') }}
                        >
                          {getInitials(p.display_name || p.email || '')}
                        </div>
                        <div className="min-w-0 flex-1 text-left">
                          <div className="font-medium text-sm truncate text-left">{p.display_name || '—'}</div>
                          <div className="text-xs text-muted-foreground truncate text-left">{p.email || '—'}</div>
                        </div>
                        <span className={`w-2 h-2 rounded-full shrink-0 ${p.is_active ? 'bg-emerald-400' : 'bg-red-400'}`} />
                      </div>
                    </AccordionTrigger>
                    <AccordionContent>
                      <div className="space-y-3 rounded-xl border border-white/10 bg-[#07070f] p-3">
                        <div className="grid gap-3">
                          <div>
                                            <div className="text-[10px] uppercase tracking-[0.24em] text-muted-foreground">Email</div>
                            <div className="mt-1 flex flex-wrap items-center gap-2">
                              <span className="text-sm truncate max-w-[120px] block">{p.email || '—'}</span>
                            </div>
                          </div>
                          <div>
                            <div className="text-[10px] uppercase tracking-[0.24em] text-muted-foreground">Rol</div>
                            <div className="mt-1">
                              {hasAdminRole(p.user_id) ? (
                                <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-amber-200">
                                  ADMIN
                                </span>
                              ) : hasResellerRole(p.user_id) ? (
                                <span className="rounded-full bg-violet-500/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-violet-200">
                                  RESELLER
                                </span>
                              ) : (
                                <span className="text-muted-foreground">Cliente</span>
                              )}
                            </div>
                          </div>
                          <div>
                            <div className="text-[10px] uppercase tracking-[0.24em] text-muted-foreground">Servicio</div>
                            <div className="mt-1">
                              <span className={svcStatus.className}>{svcStatus.label}</span>
                            </div>
                          </div>
                          <div>
                            <div className="text-[10px] uppercase tracking-[0.24em] text-muted-foreground">Estado</div>
                            <div className="mt-1">
                              <span className={`status-chip ${p.is_active ? 'success' : 'danger'}`}>
                                {p.is_active ? 'Activo' : 'Baneado'}
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 border-t border-white/10 pt-3">
                          <button
                            type="button"
                            onClick={() => {
                              setPwdModalUser(p);
                              setPwdModalOpen(true);
                              setNewPassword('');
                              setConfirmPassword('');
                              setPasswordError('');
                            }}
                            className="inline-flex items-center justify-center rounded-md border border-white/10 bg-white/5 px-3 py-2 text-xs font-medium text-white hover:bg-white/10 transition"
                          >
                            Cambiar contraseña
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleResellerRole(p)}
                            className="inline-flex items-center justify-center rounded-md border border-white/10 bg-white/5 px-3 py-2 text-xs font-medium text-white hover:bg-white/10 transition"
                          >
                            {hasResellerRole(p.user_id) ? 'Quitar reseller' : 'Hacer reseller'}
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleActive(p)}
                            className={`inline-flex items-center justify-center rounded-md border px-3 py-2 text-xs font-medium transition ${
                              p.is_active ? 'border-white/10 bg-white/5 text-white hover:bg-white/10' : 'border-emerald-400/30 bg-emerald-500/10 text-emerald-200 hover:bg-emerald-500/20'
                            }`}
                          >
                            {p.is_active ? 'Banear' : 'Desbanear'}
                          </button>
                          <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-medium ${hasPhone ? 'bg-emerald-500/10 text-emerald-200 border border-emerald-400/15' : 'bg-red-500/10 text-red-200 border border-red-400/15'}`}>
                            <span className={`h-2 w-2 rounded-full ${hasPhone ? 'bg-emerald-400' : 'bg-red-400'}`} />
                            WhatsApp
                            <span className="ml-1">{hasPhone ? 'Activo' : 'Sin número'}</span>
                          </span>
                        </div>

                        <div className="flex items-center gap-2">
                          {p.email && (
                            <button
                              type="button"
                              onClick={() => handleCopyEmail(p.id, p.email)}
                              className="inline-flex items-center justify-center rounded-md border border-white/10 bg-transparent px-3 py-2 text-sm text-muted-foreground hover:bg-white/5 transition"
                              title="Copiar correo"
                              aria-label={`Copiar correo ${p.email}`}
                            >
                              {copiedEmailId === p.id ? (
                                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                              ) : (
                                <Copy className="w-4 h-4" />
                              )}
                              <span className="ml-2">Copiar email</span>
                            </button>
                          )}
                          <button
                            onClick={() => deleteUserFromWeb(p)}
                            disabled={deletingUserId === p.id}
                            className="icon-btn danger"
                            aria-label="Eliminar usuario de la web"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    </AccordionContent>
                  </AccordionItem>
                );
              })}
            </Accordion>
            {currentProfiles.length === 0 && (
              <div className="px-4 py-8 text-center text-muted-foreground">No hay usuarios registrados</div>
            )}
          </div>

          <div className="hidden md:block overflow-x-auto min-w-0">
            <table className="w-full min-w-full text-sm table-auto">
              <thead>
                <tr>
                  <th className="text-left">Usuario</th>
                  <th className="text-left">Rol</th>
                  <th className="hidden md:table-cell text-left">Registro</th>
                  <th className="text-center">Servicio</th>
                  <th className="text-center">Estado</th>
                  <th className="hidden md:table-cell text-center">WA</th>
                  <th className="text-center">Acciones</th>
                </tr>
              </thead>
              <tbody>
                {currentProfiles.map((p, i) => {
                  const svcStatus = getServiceStatus(activeSubscriptionUserIds, p.user_id);
                  return (
                    <motion.tr
                      key={p.id}
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      transition={{ delay: i * 0.03 }}
                    >
                      <td data-l="Usuario" className="tname">
                        <div className="flex items-center gap-2.5">
                          <div
                            className="w-7 h-7 rounded-full flex items-center justify-center text-white text-[11px] font-semibold shrink-0"
                            style={{ background: getAvatarColor(p.user_id || p.display_name || p.email || '') }}
                          >
                            {getInitials(p.display_name || p.email || '')}
                          </div>
                          <div className="min-w-0">
                            <div className="truncate">{p.display_name || '—'}</div>
                            <div className="flex items-center gap-1.5 text-[10.5px] text-muted-foreground">
                              <span className="truncate max-w-[140px]">{p.email || '—'}</span>
                              {p.email && (
                                <button
                                  type="button"
                                  onClick={() => handleCopyEmail(p.id, p.email)}
                                  className="inline-flex items-center justify-center hover:text-white transition"
                                  title="Copiar correo"
                                  aria-label={`Copiar correo ${p.email}`}
                                >
                                  {copiedEmailId === p.id ? (
                                    <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                                  ) : (
                                    <Copy className="w-3 h-3" />
                                  )}
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td data-l="Rol" className="text-left">
                        {hasAdminRole(p.user_id) ? (
                          <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-amber-200">
                            ADMIN
                          </span>
                        ) : hasResellerRole(p.user_id) ? (
                          <span className="rounded-full bg-violet-500/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-violet-200">
                            RESELLER
                          </span>
                        ) : (
                          <span className="text-muted-foreground">Cliente</span>
                        )}
                      </td>
                      <td data-l="Registro" className="hidden md:table-cell text-muted-foreground">{new Date(p.created_at).toLocaleDateString()}</td>
                      <td data-l="Servicio" className="text-center">
                        <span className={svcStatus.className}>{svcStatus.label}</span>
                      </td>
                      <td data-l="Estado" className="text-center">
                        <span className={`status-chip ${p.is_active ? 'success' : 'danger'}`}>
                          {p.is_active ? 'Activo' : 'Baneado'}
                        </span>
                      </td>
                      <td data-l="WhatsApp" className="hidden md:table-cell text-center">
                        {p.phone ? (
                          <CheckCircle className="w-5 h-5" style={{ color: '#4ade80' }} />
                        ) : (
                          <XCircle className="w-5 h-5" style={{ color: 'rgba(255,255,255,0.25)' }} />
                        )}
                      </td>
                      <td data-l="" className="text-center">
                        <div className="acts inline-flex items-center justify-center gap-2">
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <button
                                type="button"
                                className="icon-btn"
                                aria-label="Abrir acciones de usuario"
                              >
                                <MoreVertical className="w-4 h-4" />
                              </button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem
                                onSelect={() => {
                                  setPwdModalUser(p);
                                  setPwdModalOpen(true);
                                  setNewPassword('');
                                  setConfirmPassword('');
                                  setPasswordError('');
                                }}
                              >
                                🔐 Cambiar contraseña
                              </DropdownMenuItem>
                              <DropdownMenuItem onSelect={() => toggleResellerRole(p)}>
                                {hasResellerRole(p.user_id) ? 'Quitar Reseller' : 'Hacer Reseller'}
                              </DropdownMenuItem>
                              <DropdownMenuItem onSelect={() => toggleActive(p)}>
                                {p.is_active ? '🚫 Banear usuario' : '✅ Desbanear usuario'}
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                          <button
                            onClick={() => deleteUserFromWeb(p)}
                            disabled={deletingUserId === p.id}
                            className="icon-btn danger"
                            aria-label="Eliminar usuario de la web"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </motion.tr>
                  );
                })}
                {currentProfiles.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-muted-foreground">No hay usuarios registrados</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <Dialog open={pwdModalOpen} onOpenChange={(open) => {
        setPwdModalOpen(open);
        if (!open) {
          setPwdModalUser(null);
          setNewPassword('');
          setConfirmPassword('');
          setPasswordError('');
        }
      }}>
        <DialogContent className="glass border-border sm:rounded-2xl max-w-md">
          <DialogHeader>
            <DialogTitle className="font-display text-lg">Cambiar contraseña</DialogTitle>
            <DialogDescription className="text-sm text-muted-foreground">{pwdModalUser?.email ?? ''}</DialogDescription>
          </DialogHeader>

          <div className="space-y-4 mt-4">
            <div>
              <label className="text-[11px] uppercase tracking-[0.18em] text-muted-foreground">Nueva contraseña</label>
              <input
                type="password"
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="mt-2 w-full rounded-xl bg-secondary/60 border border-border px-3 py-2 text-sm"
                placeholder="Nueva contraseña"
                aria-label="Nueva contraseña"
              />
            </div>

            <div>
              <label className="text-[11px] uppercase tracking-[0.18em] text-muted-foreground">Confirmar contraseña</label>
              <input
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="mt-2 w-full rounded-xl bg-secondary/60 border border-border px-3 py-2 text-sm"
                placeholder="Confirmar contraseña"
                aria-label="Confirmar contraseña"
              />
            </div>

            {passwordError && <p className="text-sm text-red-400">{passwordError}</p>}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setPwdModalOpen(false);
                }}
                className="admin-btn bg-transparent"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleSavePassword}
                disabled={savingPassword}
                className="admin-btn"
              >
                Guardar
              </button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
