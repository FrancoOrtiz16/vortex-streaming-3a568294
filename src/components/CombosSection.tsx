import { ShoppingCart } from 'lucide-react';
import { getServiceStyles, logoContrastFilter } from '@/lib/serviceStyles';
import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useServices } from '@/hooks/useServices';
import { useComboStockMap } from '@/hooks/useComboStockMap';
import { useCart } from '@/hooks/useCart';
import { useCurrency } from '@/context/CurrencyContext';
import useResellerPrice from '@/hooks/useResellerPrice';
import { useMyActiveSubscriptions } from '@/hooks/shop/useMyActiveSubscriptions';
import { toast } from 'sonner';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

const normalizeServiceName = (value: string) =>
  value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

const CombosSection = () => {
  const { services } = useServices({ includeUnavailable: true });
  const { addItem } = useCart();
  const { convertToVES, formatMoney } = useCurrency();
  const { isReseller, getPrice } = useResellerPrice();

  const featuredCombo = useMemo(
    () => services.find(
      (service) => service.is_available && !service.is_upcoming && service.is_featured && service.category === 'Combos',
    ),
    [services],
  );

  const comboProduct = useMemo(
    () => featuredCombo ?? services.find(
      (service) => service.is_available && !service.is_upcoming && /prime.*video.*max|max.*prime.*video|prime video \+ max/i.test(service.name),
    ),
    [featuredCombo, services],
  );

  const upcomingCombo = useMemo(
    () => services.find(
      (service) => service.is_upcoming && service.category === 'Combos',
    ),
    [services],
  );

  const [includedServiceIds, setIncludedServiceIds] = useState<string[]>([]);

  useEffect(() => {
    if (!comboProduct) {
      setIncludedServiceIds([]);
      return;
    }
    let cancelled = false;
    supabase
      .from('combo_items')
      .select('included_service_id')
      .eq('combo_service_id', comboProduct.id)
      .order('sort_order')
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) {
          console.error('[CombosSection] Error cargando combo_items:', error);
          setIncludedServiceIds([]);
          return;
        }
        setIncludedServiceIds((data || []).map((row: { included_service_id: string }) => row.included_service_id));
      });
    return () => { cancelled = true; };
  }, [comboProduct]);

  // Mismo stock compartido que las tarjetas de combo del catálogo
  // (useComboStockMap), que ya marca agotado un combo apagado a mano en
  // Admin → Stock o que incluye un servicio apagado. Sin fila para este
  // combo (sin componentes matcheables en stock) se asume disponible en vez
  // de bloquear la compra por falta de datos.
  const comboStockRows = useComboStockMap(Boolean(comboProduct));
  const comboStock = comboProduct ? comboStockRows.find((row) => row.combo_service_id === comboProduct.id) : undefined;
  const isComboOutOfStock = Boolean(comboProduct?.manual_out_of_stock) || (comboStock?.profiles_available ?? 1) <= 0;

  // Los servicios incluidos se resuelven contra `services` (que incluye no
  // disponibles) para que un componente agotado siga aportando su precio de
  // inventario al cálculo de ahorro, en vez de desaparecer del cálculo.
  const includedServices = useMemo(
    () => includedServiceIds
      .map((id) => services.find((s) => s.id === id))
      .filter((s): s is NonNullable<typeof s> => Boolean(s)),
    [includedServiceIds, services],
  );

  const comboEffectivePrice = comboProduct ? getPrice(comboProduct.id, comboProduct.price) : 0;
  const comboPriceUSD = comboEffectivePrice;
  const comboPriceVES = convertToVES(comboPriceUSD);
  const savingsUSD = useMemo(() => {
    if (!comboProduct || includedServices.length === 0) return 0;
    const totalPrice = includedServices.reduce((sum, s) => sum + getPrice(s.id, s.price), 0);
    return Math.max(0, totalPrice - comboEffectivePrice);
  }, [comboEffectivePrice, comboProduct, getPrice, includedServices]);
  const savingsVES = convertToVES(savingsUSD);

  // Si el cliente ya tiene este mismo combo activo, se le avisa antes de
  // dejarlo comprar otro de nuevo (igual que ProductCard hace para
  // productos sueltos vía el modal de "ya tienes esta suscripción").
  const [activeComboSubscription, setActiveComboSubscription] = useState<{ id: string; next_renewal?: string } | null>(null);

  // Antes esta pantalla pedía getUserSubscriptions(user.id) por su cuenta;
  // ahora lee del store compartido (ver useMyActiveSubscriptions.ts) — la
  // home renderiza esta sección junto con StandaloneCatalog, que necesita
  // lo mismo, y antes cada una disparaba su propia consulta idéntica.
  const myActiveSubscriptions = useMyActiveSubscriptions();
  useEffect(() => {
    if (!comboProduct) {
      setActiveComboSubscription(null);
      return;
    }
    const comboKey = normalizeServiceName(comboProduct.name);
    const match = myActiveSubscriptions.find(
      (sub) => (sub.status === 'active' || sub.status === 'confirmed') && normalizeServiceName(sub.service_name || '') === comboKey,
    );
    setActiveComboSubscription(match ? { id: match.id, next_renewal: match.next_renewal } : null);
  }, [comboProduct, myActiveSubscriptions]);

  const [ownershipWarningOpen, setOwnershipWarningOpen] = useState(false);

  // Alguno de los servicios que trae el combo puede exigir el correo del
  // cliente (services.requires_email) — igual que si se comprara suelto.
  // Sin esto, el combo se agregaba directo al carrito sin pedirlo nunca.
  const emailRequiredServices = useMemo(
    () => includedServices.filter((s) => s.requires_email),
    [includedServices],
  );

  const [emailPromptOpen, setEmailPromptOpen] = useState(false);
  const [emailPromptInput, setEmailPromptInput] = useState('');

  const addComboToCart = (email?: string) => {
    if (!comboProduct) return;

    addItem({
      id: comboProduct.id,
      name: comboProduct.name,
      description: comboProduct.description,
      price: comboEffectivePrice,
      category: comboProduct.category,
      image: comboProduct.image_url || '/placeholder.svg',
      badge: comboProduct.badge || undefined,
      duration_days: 30,
      cart_key: `${comboProduct.id}-30`,
      email: email || undefined,
    });

    toast.success(`${comboProduct.name} añadido al carrito`);
  };

  const proceedAfterOwnershipCheck = () => {
    if (emailRequiredServices.length > 0) {
      setEmailPromptInput('');
      setEmailPromptOpen(true);
      return;
    }

    addComboToCart();
  };

  const handleAddCombo = () => {
    if (!comboProduct || isComboOutOfStock) return;

    if (activeComboSubscription) {
      setOwnershipWarningOpen(true);
      return;
    }

    proceedAfterOwnershipCheck();
  };

  const handleConfirmBuyAnyway = () => {
    setOwnershipWarningOpen(false);
    proceedAfterOwnershipCheck();
  };

  const handleConfirmEmailPrompt = () => {
    const email = emailPromptInput.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      toast.error('Ingresa un correo válido');
      return;
    }
    setEmailPromptOpen(false);
    addComboToCart(email);
  };

  if (!comboProduct && !upcomingCombo) {
    return null;
  }

  return (
    <section id="combos" className="py-12 scroll-mt-24">
      <div className="container mx-auto px-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end justify-between mb-7">
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#5aaeff]">Combos</span>
            <h2 className="mt-3 font-display text-3xl md:text-4xl font-bold leading-tight text-white">
              Dos plataformas, un solo pago
            </h2>
          </div>
          <div className="text-sm text-[#98a1b3] max-w-md">
            Más barato que comprarlas por separado, con la misma entrega en 20–30 min. Precios claros en USD y Bs.
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3 items-stretch">
          {comboProduct && (
            <article className="flex flex-col gap-4 rounded-2xl border border-white/10 bg-gradient-to-br from-[#151a24] to-[#0f131b] p-5">
              <div className="flex items-center gap-2.5">
                {includedServices.map((service, i) => {
                  const styles = getServiceStyles(service.group_name || service.name, service.color, service.secondary_color);
                  return (
                    <span key={service.id} className="contents">
                      {i > 0 && <span className="font-display text-lg font-semibold text-[#647086]">+</span>}
                      <span
                        className="grid h-[58px] w-[58px] shrink-0 place-items-center rounded-xl border"
                        style={{
                          background: `radial-gradient(circle at 50% 35%, ${styles.accent}66, #0b0f17 75%)`,
                          borderColor: `${styles.accent}59`,
                        }}
                        title={service.name}
                      >
                        <img src={service.image_url} alt={service.name} className="h-[76%] w-[76%] object-contain" style={{ filter: logoContrastFilter(styles.accent) }} loading="lazy" />
                      </span>
                    </span>
                  );
                })}
                <span className="ml-auto rounded-full border border-[#1a8cff] bg-[#1a8cff] px-[9px] py-1 text-[10px] font-bold uppercase leading-4 tracking-[0.08em] text-white">
                  Combo mensual
                </span>
              </div>

              <div>
                <h3 className="font-display text-lg font-semibold text-white">{comboProduct.name}</h3>
                <p className="mt-0.5 text-[13px] text-[#98a1b3]">{comboProduct.description ?? 'Dos plataformas en una sola compra, con entrega en 20–30 min.'}</p>
              </div>

              {includedServices.length > 0 && !isComboOutOfStock && (
                <span className="self-start rounded-full border border-[rgba(34,197,94,0.3)] bg-[rgba(34,197,94,0.1)] px-2.5 py-1 text-xs font-semibold text-[#4ade80]">
                  Ahorras ${savingsUSD.toFixed(2)} / {formatMoney(savingsVES, 'VES')}
                </span>
              )}
              {isComboOutOfStock && (
                <span className="self-start rounded-full bg-[rgba(244,63,94,0.85)] px-[9px] py-1 text-[10px] font-bold uppercase leading-4 tracking-[0.08em] text-white">
                  Agotado
                </span>
              )}

              <div className="mt-auto flex items-end justify-between gap-2.5 border-t border-white/10 pt-3">
                <div>
                  <span className="block text-[10px] font-bold uppercase leading-4 tracking-[0.14em] text-[#98a1b3]">1 Mes</span>
                  <span className="block font-display text-[22px] font-bold leading-[1.15] text-[#1a8cff] [text-shadow:0_0_18px_rgba(26,140,255,0.45)]">
                    ${comboPriceUSD.toFixed(2)}
                  </span>
                  <span className="block text-xs text-[#98a1b3]">{formatMoney(comboPriceVES, 'VES')}</span>
                  {isReseller && comboEffectivePrice !== comboProduct.price && (
                    <span className="mt-1 block text-[10px] font-bold uppercase tracking-[0.22em] text-[#a78bfa]">
                      PRECIO RESELLER
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={handleAddCombo}
                  disabled={isComboOutOfStock}
                  className="inline-flex h-[42px] items-center gap-1.5 rounded-[11px] border border-[#283042] bg-[#151a24] px-3.5 text-[13px] font-semibold text-white transition-colors hover:border-[#1a8cff] hover:bg-[#1a8cff] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {!isComboOutOfStock && <ShoppingCart className="h-4 w-4" />}
                  {isComboOutOfStock ? 'Agotado' : 'Añadir'}
                </button>
              </div>
            </article>
          )}

          {upcomingCombo && (
            <article className="flex flex-col gap-3 rounded-2xl border border-white/10 bg-[#0b0e15] p-5">
              <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#98a1b3]">Próximamente</span>
              <h3 className="font-display text-lg font-semibold text-white">{upcomingCombo.name}</h3>
              <p className="text-[13px] text-[#98a1b3]">{upcomingCombo.description || 'Combo en inventario pendiente de lanzamiento.'}</p>
              <div className="mt-auto rounded-xl border border-white/10 bg-white/5 p-3 text-[13px] text-[#c3caf8]">
                Este combo está marcado como próximamente en inventario.
              </div>
            </article>
          )}
        </div>
      </div>

      <Dialog open={ownershipWarningOpen} onOpenChange={(open) => { if (!open) setOwnershipWarningOpen(false); }}>
        <DialogContent className="border-0 sm:rounded-2xl max-w-sm p-5" style={{ background: '#0d0d0f', color: '#fff' }}>
          <DialogTitle className="font-display font-bold text-white text-base leading-tight">
            Ya tienes este combo activo
          </DialogTitle>
          <DialogDescription className="text-xs text-white/50 mt-1">
            {comboProduct?.name} ya está activo en tu cuenta
            {activeComboSubscription?.next_renewal ? ` hasta ${new Date(activeComboSubscription.next_renewal).toLocaleDateString('es-VE')}` : ''}.
            Si compras uno nuevo, tendrás dos suscripciones del mismo combo.
          </DialogDescription>

          <div className="mt-4 flex flex-col gap-2">
            <button
              type="button"
              onClick={handleConfirmBuyAnyway}
              className="w-full py-3 rounded-xl font-semibold text-sm text-white transition-opacity hover:opacity-90 bg-[#6ba5fa]"
            >
              Comprar de todas formas
            </button>
            <button
              type="button"
              onClick={() => setOwnershipWarningOpen(false)}
              className="w-full py-3 rounded-xl font-semibold text-sm text-white/70 border border-white/10 hover:bg-white/5"
            >
              Cancelar
            </button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={emailPromptOpen} onOpenChange={(open) => { if (!open) setEmailPromptOpen(false); }}>
        <DialogContent className="border-0 sm:rounded-2xl max-w-sm p-5" style={{ background: '#0d0d0f', color: '#fff' }}>
          <DialogTitle className="font-display font-bold text-white text-base leading-tight">
            ¿Qué correo vas a usar?
          </DialogTitle>
          <DialogDescription className="text-xs text-white/50 mt-1">
            {emailRequiredServices.map((s) => s.name).join(' y ')} necesita tu correo para configurarlo dentro de este combo
            — ya sea porque se registra a tu nombre o porque se envía una invitación a esa dirección.
          </DialogDescription>

          <div className="mt-3">
            <Label htmlFor="combo-account-email-prompt" className="text-xs text-muted-foreground mb-1.5 block">
              Correo electrónico
            </Label>
            <Input
              id="combo-account-email-prompt"
              type="email"
              autoFocus
              value={emailPromptInput}
              onChange={(e) => setEmailPromptInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') handleConfirmEmailPrompt(); }}
              placeholder="tucorreo@ejemplo.com"
            />
          </div>

          <p className="mt-3 text-[11px] text-amber-300/80">
            Verifica bien tu correo: la cuenta se configura directo con esa dirección y no se puede revertir.
          </p>

          <button
            type="button"
            onClick={handleConfirmEmailPrompt}
            className="mt-4 w-full py-3 rounded-xl font-semibold text-sm text-white transition-opacity hover:opacity-90 bg-[#6ba5fa]"
          >
            Confirmar
          </button>
        </DialogContent>
      </Dialog>
    </section>
  );
};

export default CombosSection;
