import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { motion } from 'framer-motion';
import { Trash2, Copy, CheckCircle2, Search, MoreVertical, X, ListChecks, KeyRound } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import type { Tables } from '@/integrations/supabase/types';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { useRealtimeRefresh } from '@/hooks/admin/useRealtimeRefresh';

type Profile = Tables<'profiles'>;

// Filtros de la lista. "all" son clientes y resellers (sin administradores),
// así el número coincide con la cifra "Registrados".
type UserFilter = 'all' | 'clients' | 'resellers' | 'noService' | 'noWhatsapp' | 'banned' | 'admins';

const supportAuditTables: Record<string, string> = {
  orders: 'Pedido',
  payment_history: 'Pago',
  subscriptions: 'Suscripción',
  combo_subscription_items: 'Servicio del combo',
  gaming_topup_orders: 'Recarga',
};

function SupportAuditDialog({ profile, close }: { profile: Profile; close: () => void }) {
  const pageSize = 30;
  const [page, setPage] = useState(0);
  const [since] = useState(() => new Date(Date.now() - 7 * 86400000).toISOString());
  const { data, isPending, error } = useQuery({
    queryKey: ['support-audit', profile.user_id, since, page],
    gcTime: 0,
    queryFn: async () => {
      const { data, error } = await supabase.from('support_operation_audit')
        .select('id, table_name, record_id, previous_status, new_status, action, created_at')
        .eq('operator_id', profile.user_id).gte('created_at', since)
        .order('created_at', { ascending: false }).order('id').range(page * pageSize, (page + 1) * pageSize - 1);
      if (error) throw error;
      return data;
    },
  });
  return (
    <Dialog open onOpenChange={(open) => { if (!open) close(); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Actividad de Soporte</DialogTitle>
          <DialogDescription>{profile.display_name || profile.email || 'Usuario'} · Últimos 7 días</DialogDescription>
        </DialogHeader>
        {isPending && <p role="status">Cargando actividad…</p>}
        {error && <p role="alert" className="text-destructive">No se pudo consultar la actividad.</p>}
        {data?.length === 0 && <p className="text-sm text-muted-foreground">No hay acciones registradas en este período.</p>}
        {data && data.length > 0 && (
          <ul className="max-h-[55dvh] space-y-2 overflow-auto text-sm">
            {data.map((event) => (
              <li key={event.id} className="rounded-lg border p-2">
                <p>{supportAuditTables[event.table_name] ?? event.table_name} · {event.action === 'credentials_updated' ? 'Accesos actualizados' : event.previous_status + ' → ' + event.new_status}</p>
                <p className="text-xs text-muted-foreground">{new Date(event.created_at).toLocaleString('es-VE', { timeZone: 'America/Caracas' })}</p>
                <p className="break-all font-mono text-xs text-muted-foreground">{event.record_id}</p>
              </li>
            ))}
          </ul>
        )}
        <DialogFooter className="gap-2">
          {page > 0 && <button className="admin-btn" type="button" onClick={() => setPage(page - 1)}>Anterior</button>}
          {data?.length === pageSize && <button className="admin-btn" type="button" onClick={() => setPage(page + 1)}>Siguiente</button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function UsersSection() {
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [activeSubscriptionUserIds, setActiveSubscriptionUserIds] = useState<Set<string>>(new Set());
  const [resellerUserIds, setResellerUserIds] = useState<Set<string>>(new Set());
  const [auditUser, setAuditUser] = useState<Profile | null>(null);
  const [supportUserIds, setSupportUserIds] = useState<Set<string> | null>(null);
  const [changingSupportId, setChangingSupportId] = useState<string | null>(null);
  const [adminUserIds, setAdminUserIds] = useState<Set<string>>(new Set());
  const [allResellerUserIds, setAllResellerUserIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [userFilter, setUserFilter] = useState<UserFilter>('all');
  const navigate = useNavigate();
  const [currentPage, setCurrentPage] = useState(1);
  const channelsRef = useRef<RealtimeChannel[]>([]);
  const scrollKey = 'usersSectionScrollY';
  const rowsPerPage = 20;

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

  const fetchSupportRoles = async () => {
    const { data, error } = await supabase.from('user_roles').select('user_id').eq('role', 'support');
    if (!error) setSupportUserIds(new Set(data.map((row) => row.user_id)));
  };

  const toggleSupportRole = async (profile: Profile) => {
    if (!supportUserIds || changingSupportId) return;
    const enabled = !supportUserIds.has(profile.user_id);
    setChangingSupportId(profile.user_id);
    try {
      const { error } = await supabase.rpc('admin_set_support_role', { p_user_id: profile.user_id, p_enabled: enabled });
      if (error) {
        toast.error(error.message);
        return;
      }
      setSupportUserIds((previous) => {
        const next = new Set(previous);
        if (enabled) next.add(profile.user_id);
        else next.delete(profile.user_id);
        return next;
      });
      toast.success(enabled ? 'Rol de Soporte asignado' : 'Rol de Soporte revocado');
    } finally {
      setChangingSupportId(null);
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
    void fetchSupportRoles();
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
    void fetchSupportRoles();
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

  const resellerProfiles = useMemo(
    () => nonAdminProfiles.filter((p) => allResellerUserIds.has(p.user_id)),
    [nonAdminProfiles, allResellerUserIds],
  );
  const clientProfiles = useMemo(
    () => nonAdminProfiles.filter((p) => !allResellerUserIds.has(p.user_id)),
    [nonAdminProfiles, allResellerUserIds],
  );
  const bannedProfiles = useMemo(() => nonAdminProfiles.filter((p) => !p.is_active), [nonAdminProfiles]);
  const adminProfiles = useMemo(() => profiles.filter((p) => adminUserIds.has(p.user_id)), [profiles, adminUserIds]);

  const filteredProfiles = useMemo(() => {
    const base =
      userFilter === 'clients' ? clientProfiles
      : userFilter === 'resellers' ? resellerProfiles
      : userFilter === 'noService' ? noServiceProfiles
      : userFilter === 'noWhatsapp' ? nonAdminProfiles.filter((p) => !p.phone || !p.phone.trim())
      : userFilter === 'banned' ? bannedProfiles
      : userFilter === 'admins' ? adminProfiles
      : nonAdminProfiles;
    const query = searchQuery.trim().toLowerCase();
    if (!query) return base;
    return base.filter((profile) => {
      const name = profile.display_name?.toLowerCase() || '';
      const email = profile.email?.toLowerCase() || '';
      const phone = profile.phone?.toLowerCase() || '';
      return name.includes(query) || email.includes(query) || phone.includes(query);
    });
  }, [userFilter, clientProfiles, resellerProfiles, noServiceProfiles, nonAdminProfiles, bannedProfiles, adminProfiles, searchQuery]);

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

  const handleUserFilterChange = (value: UserFilter) => {
    setUserFilter(value);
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

  const roleChip = (userId: string) =>
    hasAdminRole(userId) ? (
      <span className="whitespace-nowrap rounded-full bg-amber-400/[0.12] px-2.5 py-0.5 text-[11px] font-semibold text-amber-300">Admin</span>
    ) : supportUserIds?.has(userId) ? (
      <span className="whitespace-nowrap rounded-full bg-sky-400/[0.12] px-2.5 py-0.5 text-[11px] font-semibold text-sky-300">Soporte</span>
    ) : hasResellerRole(userId) ? (
      <span className="whitespace-nowrap rounded-full bg-violet-400/[0.14] px-2.5 py-0.5 text-[11px] font-semibold text-violet-300">Reseller</span>
    ) : (
      <span className="whitespace-nowrap rounded-full bg-white/[0.06] px-2.5 py-0.5 text-[11px] font-semibold text-[#98a1b3]">Cliente</span>
    );
  const serviceChip = (userId: string) =>
    activeSubscriptionUserIds.has(userId) ? (
      <span className="whitespace-nowrap rounded-full bg-emerald-400/[0.12] px-2.5 py-0.5 text-[11px] font-semibold text-emerald-400">Con servicio</span>
    ) : (
      <span className="whitespace-nowrap rounded-full bg-white/[0.06] px-2.5 py-0.5 text-[11px] font-semibold text-[#647086]">Sin servicio</span>
    );
  const whatsappChip = (p: Profile) =>
    p.phone && p.phone.trim() ? (
      <span className="whitespace-nowrap rounded-full bg-emerald-400/[0.12] px-2.5 py-0.5 text-[11px] font-semibold text-emerald-400">WhatsApp ✓</span>
    ) : (
      <span className="whitespace-nowrap rounded-full bg-amber-400/[0.12] px-2.5 py-0.5 text-[11px] font-semibold text-amber-300">Falta WhatsApp</span>
    );
  const accountChip = (p: Profile) =>
    p.is_active ? (
      <span className="whitespace-nowrap rounded-full bg-emerald-400/[0.12] px-2.5 py-0.5 text-[11px] font-semibold text-emerald-400">Cuenta activa</span>
    ) : (
      <span className="whitespace-nowrap rounded-full bg-rose-400/[0.12] px-2.5 py-0.5 text-[11px] font-semibold text-rose-400">Baneado</span>
    );
  const formatJoined = (iso: string) =>
    new Date(iso).toLocaleDateString('es-VE', { day: 'numeric', month: 'short', year: 'numeric' }).replace('.', '');

  const openPasswordModal = (p: Profile) => {
    setPwdModalUser(p);
    setPwdModalOpen(true);
    setNewPassword('');
    setConfirmPassword('');
    setPasswordError('');
  };

  const userIdentity = (p: Profile) => (
    <div className="flex min-w-0 items-center gap-2.5">
      <div
        className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-[12px] font-bold text-white"
        style={{ background: getAvatarColor(p.user_id || p.display_name || p.email || '') }}
      >
        {getInitials(p.display_name || p.email || '')}
      </div>
      <div className="min-w-0">
        <div className="truncate text-[13px] font-semibold text-white">{p.display_name || '—'}</div>
        <div className="flex min-w-0 items-center gap-1.5 text-xs text-[#647086]">
          <span className="truncate">{p.email || '—'}</span>
          {p.email && (
            <button
              type="button"
              onClick={() => handleCopyEmail(p.id, p.email)}
              className="shrink-0 transition hover:text-white"
              title="Copiar correo"
              aria-label={`Copiar correo ${p.email}`}
            >
              {copiedEmailId === p.id ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
            </button>
          )}
        </div>
      </div>
    </div>
  );

  // Acciones siempre visibles (antes solo aparecían al pasar el cursor).
  const userActions = (p: Profile, wide = false) => (
    <div className={`flex items-center gap-1.5 ${wide ? '' : 'justify-end'}`}>
      <button
        type="button"
        onClick={() => navigate(`/admin-access/subscriptions?q=${encodeURIComponent(p.email || p.display_name || '')}`)}
        className={`inline-flex h-8 items-center justify-center gap-1.5 whitespace-nowrap rounded-[9px] border border-[#283042] bg-white/[0.03] px-3 text-xs font-semibold text-white transition hover:bg-white/[0.08] ${wide ? 'flex-1' : ''}`}
        title="Ver sus suscripciones"
      >
        <ListChecks className="h-3.5 w-3.5" /> Ver servicios
      </button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className="grid h-8 w-8 shrink-0 place-items-center rounded-[9px] border border-[#283042] bg-white/[0.03] text-slate-300 transition hover:bg-white/[0.08] hover:text-white"
            aria-label="Más acciones"
            title="Más acciones"
          >
            <MoreVertical className="h-4 w-4" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => openPasswordModal(p)}>🔐 Cambiar contraseña</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => toggleResellerRole(p)}>
            {hasResellerRole(p.user_id) ? 'Quitar reseller' : 'Hacer reseller'}
          </DropdownMenuItem>
          {(!hasAdminRole(p.user_id) || supportUserIds?.has(p.user_id)) && (
            <DropdownMenuItem disabled={!supportUserIds || changingSupportId !== null} onSelect={() => void toggleSupportRole(p)}>
              {supportUserIds?.has(p.user_id) ? 'Revocar rol de Soporte' : 'Asignar rol de Soporte'}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onSelect={() => setAuditUser(p)}>Ver actividad de Soporte</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => toggleActive(p)}>
            {p.is_active ? '🚫 Banear usuario' : '✅ Desbanear usuario'}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <button
        type="button"
        onClick={() => deleteUserFromWeb(p)}
        disabled={deletingUserId === p.id}
        className="grid h-8 w-8 shrink-0 place-items-center rounded-[9px] border border-[#283042] text-[#647086] transition hover:border-rose-400/45 hover:text-rose-400 disabled:opacity-50"
        aria-label="Eliminar usuario de la web"
        title="Eliminar usuario"
      >
        <Trash2 className="h-4 w-4" />
      </button>
    </div>
  );

  const kpiTiles: Array<{ label: string; value: number; hint: string; target: UserFilter; tone?: string }> = [
    { label: 'Registrados', value: nonAdminProfiles.length, hint: 'Clientes y resellers', target: 'all' },
    { label: 'Resellers', value: resellerProfiles.length, hint: 'Con precio especial', target: 'resellers', tone: 'text-violet-300' },
    {
      label: 'Con servicio activo',
      value: activeServiceUserCount,
      hint: nonAdminProfiles.length > 0 ? `${Math.round((activeServiceUserCount / nonAdminProfiles.length) * 100)}% de la base` : '—',
      target: 'all',
      tone: 'text-emerald-400',
    },
    {
      label: 'Sin WhatsApp',
      value: usersWithoutWhatsapp,
      hint: usersWithoutWhatsapp > 0 ? 'No se les puede entregar' : 'Todos tienen número',
      target: 'noWhatsapp',
      tone: usersWithoutWhatsapp > 0 ? 'text-amber-400' : undefined,
    },
  ];

  const chips: Array<{ value: UserFilter; label: string; count: number }> = [
    { value: 'all', label: 'Todos', count: nonAdminProfiles.length },
    { value: 'clients', label: 'Clientes', count: clientProfiles.length },
    { value: 'resellers', label: 'Resellers', count: resellerProfiles.length },
    { value: 'noService', label: 'Sin servicio', count: noServiceProfiles.length },
    { value: 'noWhatsapp', label: 'Sin WhatsApp', count: usersWithoutWhatsapp },
    { value: 'banned', label: 'Baneados', count: bannedProfiles.length },
    ...(adminProfiles.length > 0 ? [{ value: 'admins' as UserFilter, label: 'Administradores', count: adminProfiles.length }] : []),
  ];

  const firstShown = totalResults === 0 ? 0 : (currentPage - 1) * rowsPerPage + 1;
  const lastShown = Math.min(currentPage * rowsPerPage, totalResults);

  return (
    <div className="space-y-4 text-white">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-display font-bold text-xl">Usuarios</h2>
          <p>Clientes y resellers registrados, su estado y sus servicios.</p>
        </div>
        <button
          type="button"
          onClick={handleCopyNoServiceList}
          disabled={noServiceProfiles.length === 0}
          className="admin-btn w-full disabled:cursor-not-allowed disabled:opacity-40 sm:w-auto"
          title="Copia nombre y WhatsApp de todos los clientes sin servicio activo"
        >
          <Copy className="h-3.5 w-3.5" />
          Copiar clientes sin servicio
        </button>
      </div>

      {/* Cifras: tocar una aplica su filtro. */}
      <div className="grid grid-cols-[repeat(2,minmax(0,1fr))] gap-2.5 lg:grid-cols-4">
        {kpiTiles.map((t, i) => {
          const active = userFilter === t.target && (t.target !== 'all' || i === 0);
          return (
            <button
              key={t.label}
              type="button"
              onClick={() => handleUserFilterChange(t.target)}
              className={`rounded-2xl border bg-gradient-to-b from-[#0f131b] to-[#080b12] px-4 py-3 text-left transition hover:border-[#1a8cff]/50 ${
                t.target === 'noWhatsapp' && t.value > 0 ? 'border-amber-400/35' : 'border-[#283042]'
              } ${active ? 'ring-1 ring-inset ring-[#1a8cff]' : ''}`}
            >
              <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#647086]">{t.label}</p>
              <p className={`mt-0.5 font-display text-[22px] font-bold leading-tight ${t.tone ?? 'text-white'}`}>{t.value}</p>
              <p className="truncate text-[11px] text-[#98a1b3]">{t.hint}</p>
            </button>
          );
        })}
      </div>

      <div className="space-y-2.5">
        <label className="relative block">
          <span className="sr-only">Buscar usuario</span>
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#647086]" />
          <input
            type="search"
            placeholder="Buscar por nombre, correo o teléfono…"
            value={searchQuery}
            onChange={(e) => handleSearchChange(e.target.value)}
            className="h-[38px] w-full rounded-full border border-[#283042] bg-white/[0.04] pl-10 pr-4 text-[13px] text-white outline-none placeholder:text-[#647086] focus:border-[#1a8cff]"
          />
        </label>
        <div className="-mx-[13px] flex gap-1.5 overflow-x-auto px-[13px] [scrollbar-width:none] md:mx-0 md:px-0 [&::-webkit-scrollbar]:hidden">
          {chips.map((chip) => {
            const active = userFilter === chip.value;
            return (
              <button
                key={chip.value}
                type="button"
                onClick={() => handleUserFilterChange(chip.value)}
                className={`inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 text-[13px] font-semibold transition ${
                  active ? 'border-[#2563eb] bg-[#2563eb] text-white' : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                }`}
              >
                {chip.label}
                <span className={`text-[11px] ${active ? 'text-white/80' : 'text-[#647086]'}`}>{chip.count}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-[#283042] bg-gradient-to-b from-[#0f131b] to-[#080b12]">
        {/* Celular: una tarjeta por usuario */}
        <div className="md:hidden">
          {currentProfiles.map((p) => (
            <div key={p.id} className="border-t border-[#1c2230] px-3.5 py-3 first:border-t-0">
              {userIdentity(p)}
              <div className="my-2.5 flex flex-wrap gap-1.5">
                {roleChip(p.user_id)}
                {serviceChip(p.user_id)}
                {whatsappChip(p)}
                {accountChip(p)}
                <span className="whitespace-nowrap rounded-full bg-white/[0.06] px-2.5 py-0.5 text-[11px] font-semibold text-[#647086]">{formatJoined(p.created_at)}</span>
              </div>
              {userActions(p, true)}
            </div>
          ))}
          {currentProfiles.length === 0 && (
            <div className="px-4 py-8 text-center text-sm text-[#98a1b3]">No hay usuarios con este filtro.</div>
          )}
        </div>

        {/* Computadora: tabla */}
        <div className="hidden min-w-0 overflow-x-auto md:block">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-[#0b0e15] text-left text-[11px] uppercase tracking-[0.12em] text-[#647086]">
                <th className="px-4 py-2.5 font-semibold">Usuario</th>
                <th className="px-4 py-2.5 font-semibold">Rol</th>
                <th className="px-4 py-2.5 font-semibold">Registro</th>
                <th className="px-4 py-2.5 font-semibold">Servicio</th>
                <th className="px-4 py-2.5 font-semibold">WhatsApp</th>
                <th className="px-4 py-2.5 font-semibold">Estado</th>
                <th className="px-4 py-2.5 text-right font-semibold">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {currentProfiles.map((p, i) => (
                <motion.tr
                  key={p.id}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ delay: i * 0.02 }}
                  className="border-t border-[#1c2230]"
                >
                  <td className="max-w-[260px] px-4 py-2.5">{userIdentity(p)}</td>
                  <td className="px-4 py-2.5">{roleChip(p.user_id)}</td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-xs text-[#98a1b3]">{formatJoined(p.created_at)}</td>
                  <td className="px-4 py-2.5">{serviceChip(p.user_id)}</td>
                  <td className="px-4 py-2.5">{whatsappChip(p)}</td>
                  <td className="px-4 py-2.5">{accountChip(p)}</td>
                  <td className="px-4 py-2.5">{userActions(p)}</td>
                </motion.tr>
              ))}
              {currentProfiles.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-sm text-[#98a1b3]">No hay usuarios con este filtro.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#1c2230] px-4 py-2.5 text-xs text-[#647086]">
          <span>{totalResults === 0 ? 'Sin resultados' : `Mostrando ${firstShown}–${lastShown} de ${totalResults}`}</span>
          <div className="flex gap-1.5">
            <button
              type="button"
              disabled={currentPage === 1}
              onClick={() => setCurrentPage((prev) => Math.max(1, prev - 1))}
              className="admin-btn disabled:opacity-40"
            >
              ‹ Anterior
            </button>
            <button
              type="button"
              disabled={currentPage === totalPages}
              onClick={() => setCurrentPage((prev) => Math.min(totalPages, prev + 1))}
              className="admin-btn disabled:opacity-40"
            >
              Siguiente ›
            </button>
          </div>
        </div>
      </div>

      {auditUser && <SupportAuditDialog profile={auditUser} close={() => setAuditUser(null)} />}
      <Dialog open={pwdModalOpen} onOpenChange={(open) => {
        setPwdModalOpen(open);
        if (!open) {
          setPwdModalUser(null);
          setNewPassword('');
          setConfirmPassword('');
          setPasswordError('');
        }
      }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader className="flex-row items-center gap-3 space-y-0">
            <div className="grid h-10 w-10 shrink-0 place-items-center rounded-[12px] bg-[#1a8cff]/[0.12] text-[#5aaeff]">
              <KeyRound className="h-5 w-5" />
            </div>
            <div className="min-w-0 space-y-0.5">
              <DialogTitle>Cambiar contraseña</DialogTitle>
              <DialogDescription className="truncate">{pwdModalUser?.email ?? ''}</DialogDescription>
            </div>
          </DialogHeader>

          <div className="min-w-0 space-y-3.5">
            <div className="space-y-1.5">
              <label htmlFor="dlg-pwd-new" className="block text-[11.5px] font-medium text-[#98a1b3]">Nueva contraseña</label>
              <input
                id="dlg-pwd-new"
                type="password"
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="h-11 w-full rounded-[12px] border border-[#283042] bg-white/[0.03] px-3.5 text-[14px] text-white placeholder:text-[#647086] focus:border-[#1a8cff] focus:outline-none focus:ring-[3px] focus:ring-[#1a8cff]/15"
                placeholder="Mínimo 8 caracteres"
                aria-label="Nueva contraseña"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="dlg-pwd-confirm" className="block text-[11.5px] font-medium text-[#98a1b3]">Confirmar contraseña</label>
              <input
                id="dlg-pwd-confirm"
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="h-11 w-full rounded-[12px] border border-[#283042] bg-white/[0.03] px-3.5 text-[14px] text-white placeholder:text-[#647086] focus:border-[#1a8cff] focus:outline-none focus:ring-[3px] focus:ring-[#1a8cff]/15"
                placeholder="Repite la contraseña"
                aria-label="Confirmar contraseña"
              />
            </div>

            {passwordError && (
              <p className="rounded-[12px] border border-red-500/25 bg-red-500/[0.08] px-3.5 py-2.5 text-[13px] text-red-300">
                {passwordError}
              </p>
            )}
          </div>

          <DialogFooter className="pt-1">
            <button
              type="button"
              onClick={() => {
                setPwdModalOpen(false);
              }}
              className="inline-flex h-11 w-full items-center justify-center rounded-[12px] border border-[#283042] bg-white/[0.03] px-5 text-[14px] font-semibold text-white transition hover:bg-white/[0.07] disabled:cursor-not-allowed disabled:opacity-40 sm:w-auto sm:min-w-[120px]"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleSavePassword}
              disabled={savingPassword}
              className="inline-flex h-11 w-full items-center justify-center rounded-[12px] bg-[#2563eb] px-5 text-[14px] font-semibold text-white transition hover:bg-[#1d4ed8] disabled:cursor-not-allowed disabled:opacity-40 sm:w-auto sm:min-w-[120px]"
            >
              Guardar
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
