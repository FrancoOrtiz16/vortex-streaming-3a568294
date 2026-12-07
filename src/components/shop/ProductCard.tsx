import { useState, type ChangeEvent, type FC } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ShoppingCart,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  AlertTriangle,
  AlertCircle,
  CircleCheck,
  Users,
  ShieldCheck,
  Monitor,
  KeyRound,
  Wifi,
  Clock,
  ArrowRight,
  Eye,
  EyeOff,
  Pencil,
  Check,
  Gift,
  Lock,
  RefreshCw,
} from 'lucide-react';
import { Product } from '@/hooks/useProducts';
import useResellerPrice from '@/hooks/useResellerPrice';
import { useCart } from '@/hooks/useCart';
import { useCurrency } from '@/context/CurrencyContext';
import { useResponsive } from '@/hooks/useResponsive';
import { useOptimizedMotion, useWillChange } from '@/hooks/useOptimizedMotion';
import { toast } from 'sonner';
import { blockedByMaintenance } from '@/store/cartStore';
import { isMaintenanceActive } from '@/lib/maintenanceStore';
import { getDurationDaysFromLabel } from '@/lib/durationVariants';
import { catalogCardBackground, getServiceStyles, priceGlowStyle } from '@/lib/serviceStyles';
import ServiceLogo from './ServiceLogo';
import { formatUsdPrice as formatPrice } from '@/lib/priceFormat';
import { supabase } from '@/integrations/supabase/client';
import { useComboEmailRequirementMap, useComboPasswordRequirementMap } from '@/hooks/useComboEmailRequirement';
import { useProviderStockMap } from '@/hooks/useProviderStockMap';
import { useComboStockMap } from '@/hooks/useComboStockMap';
import { useStockClaim } from '@/hooks/shop/useStockClaim';
import { useBundlePromotions } from '@/hooks/shop/useBundlePromotions';
import { applyBundleDiscount, getBundleDiscountPercentage, formatOfferHeadline, type BundlePromotion } from '@/lib/bundlePromotions';
import { ImmediateStockLimitModal } from '@/components/shop/ImmediateStockLimitModal';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { formatPromoEndShort, isPromoSaving, promoDiscountPercent } from '@/lib/servicePricePromotions';
import PromoCountdownBadge from '@/components/shop/PromoCountdownBadge';
import { getServicesSnapshot } from '@/lib/shop/servicesStore';

export interface ActiveSubscriptionMatch {
  id: string;
  service_id: string | null;
  service_name: string;
  next_renewal?: string;
}

interface ProductCardProps {
  product: Product;
  variants?: Product[];
  index: number;
  activeSubsByServiceName?: Map<string, ActiveSubscriptionMatch>;
  immediateServiceIds?: ReadonlySet<string>;
}

type PlanModalStep = 'types' | 'variants' | 'added';

/** Fila del catálogo usada para ofrecer el producto en promoción. */
interface BundleOfferService {
  id: string;
  name: string;
  description: string | null;
  price: number;
  category: string;
  image_url: string | null;
  badge: string | null;
  plan_type: string | null;
  duration_days: number | null;
  requires_email: boolean | null;
  requires_password: boolean | null;
  is_available: boolean | null;
}

type FeatureBadge = { icon: typeof Users; label: string };

/* Estilos comunes de las ventanas flotantes de esta tarjeta (el marco lo da
 * DialogContent; esto es solo el contenido). */
const DLG_BTN_BASE =
  'inline-flex h-11 w-full items-center justify-center gap-1.5 rounded-[12px] px-4 text-[14px] font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1a8cff] disabled:cursor-not-allowed disabled:opacity-40 sm:flex-1';
const DLG_BTN_PRIMARY = `${DLG_BTN_BASE} bg-[#2563eb] text-white hover:bg-[#1d4ed8] disabled:hover:bg-[#2563eb]`;
const DLG_BTN_ACCENT = `${DLG_BTN_BASE} text-white hover:brightness-110 disabled:hover:brightness-100`;
const DLG_BTN_SECONDARY = `${DLG_BTN_BASE} border border-[#283042] bg-white/[0.03] text-white hover:bg-white/[0.07]`;
const DLG_ICON_TILE = 'grid h-10 w-10 shrink-0 place-items-center rounded-[12px]';
const DLG_LOGO_TILE = 'flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-[12px] border p-1.5';
const DLG_CARD = 'rounded-[14px] border border-[#283042] bg-white/[0.02] px-3.5 py-3';
const DLG_WARN =
  'flex items-start gap-2 rounded-[12px] border border-amber-400/30 bg-amber-400/[0.07] px-3 py-2.5 text-[13px] leading-snug text-amber-200';
const DLG_LABEL = 'mb-1.5 block text-[12.5px] font-medium text-[#98a1b3]';
const DLG_INPUT =
  'h-11 rounded-[12px] border border-[#283042] bg-white/[0.03] px-3.5 text-[14px] text-white placeholder:text-[#647086] focus:border-[#1a8cff] focus:outline-none focus:ring-[3px] focus:ring-[#1a8cff]/15 focus-visible:ring-[3px] focus-visible:ring-[#1a8cff]/15 focus-visible:ring-offset-0 md:text-[14px]';
const DLG_SMALL_PRINT = 'flex items-center justify-center gap-1.5 text-xs text-[#647086]';
const DLG_CHIP =
  'inline-flex items-center gap-1 rounded-full border border-[#283042] bg-white/[0.03] px-2 py-0.5 text-[10.5px] text-[#98a1b3]';
const DLG_SOLD_OUT_CHIP =
  'rounded-full border border-[#283042] bg-white/[0.05] px-2 py-0.5 text-[9.5px] font-bold uppercase tracking-wide text-[#98a1b3]';

const normalizeText = (value: string) =>
  value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

const isProfileAccountType = (type: string) => {
  const key = normalizeText(type);
  return key.includes('pantalla') || key.includes('perfil');
};

const getAccountTypeInfo = (type: string, fallbackDescription: string) => {
  const key = normalizeText(type);
  if (key.includes('completa')) {
    return {
      description: 'Recibes correo y contraseña. Administras los perfiles tú mismo.',
      badges: [
        { icon: Users, label: 'Hasta 5 perfiles' },
        { icon: ShieldCheck, label: 'Acceso total' },
      ] as FeatureBadge[],
    };
  }
  if (key.includes('pantalla') || key.includes('perfil')) {
    return {
      description: 'Un perfil con PIN dentro de una cuenta compartida.',
      badges: [
        { icon: Monitor, label: '1 pantalla' },
        { icon: KeyRound, label: 'Perfil con PIN' },
      ] as FeatureBadge[],
    };
  }
  return { description: fallbackDescription, badges: [] as FeatureBadge[] };
};

const getPlanDisplayInfo = (variant: Product) => ({
  description: variant.description || '',
  screens: variant.screen_count ?? 0,
  quality: variant.quality_label?.trim() || '',
});

const formatVariantSummary = (label: string, info: { screens: number; quality: string }) => {
  const parts = [label];
  if (info.screens) parts.push(`${info.screens} pantalla${info.screens > 1 ? 's' : ''}`);
  if (info.quality) parts.push(info.quality);
  return parts.join(' · ');
};

const ProductCard: FC<ProductCardProps> = ({ product, variants, index, activeSubsByServiceName, immediateServiceIds }) => {
  const navigate = useNavigate();
  const { addItem, items, subtotal } = useCart();
  const { convertToVES, formatMoney } = useCurrency();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [tutorialOpen, setTutorialOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = variants?.find((variant) => variant.id === selectedId) ?? product;
  // Mapa de service_name (normalizado) -> profiles_available, para toda la
  // familia de variantes de la tarjeta. Antes había un solo isOutOfStock
  // calculado sólo para "selected", y se aplicaba a TODOS los tipos de
  // cuenta (Perfil, Perfil Extra, Cuenta Completa...) por igual: si
  // "selected" no tenía stock, todos los tipos se mostraban agotados aunque
  // alguno tuviera cupo propio, y viceversa. Cada nombre de servicio debe
  // resolverse contra su propio stock.
  const stockMap = useProviderStockMap();
  const { blocked: blockedStock, claimAndAdd, closeModal: closeStockLimitModal } = useStockClaim();
  const isComboCard = (selected.category as string) === 'Combos';
  const comboStockRows = useComboStockMap(isComboCard);
  // Sin fila para este combo (sin combo_items, o ningún componente matcheó
  // stock) se asume disponible en vez de bloquear la compra por falta de datos.
  const matchedComboStock = isComboCard ? comboStockRows.find((row) => row.combo_service_id === selected.id) : undefined;
  const comboProfilesAvailable = matchedComboStock ? (matchedComboStock.profiles_available ?? 1) : null;
  const hasVariants = !!variants && variants.length > 1;

  // Si esta tarjeta es (o tiene variantes que son) un combo, resuelve por
  // cada variante qué servicios incluidos (combo_items) exigen el correo del
  // cliente — un combo puede empaquetar un servicio que, comprado suelto, ya
  // pide ese correo (services.requires_email). Se indexa por id de variante
  // (no por "selected") porque ensureAccountEmail se evalúa con la variante
  // recién elegida, antes de que "selected" llegue a actualizarse a ella.
  const comboVariantIds = [product, ...(variants ?? [])]
    .filter((v) => (v.category as string) === 'Combos')
    .map((v) => v.id);
  const comboEmailRequirementsByVariantId = useComboEmailRequirementMap(comboVariantIds);
  const comboPasswordRequirementsByVariantId = useComboPasswordRequirementMap(comboVariantIds);

  const [ownershipModalOpen, setOwnershipModalOpen] = useState(false);
  const [pendingVariant, setPendingVariant] = useState<{ variant: Product; source: 'single' | 'modal' } | null>(null);
  const [renewLoading, setRenewLoading] = useState(false);

  const [planModalOpen, setPlanModalOpen] = useState(false);
  const [planModalStep, setPlanModalStep] = useState<PlanModalStep>('types');
  const [activeAccountType, setActiveAccountType] = useState<string | null>(null);
  const [justAdded, setJustAdded] = useState<{ accountType: string; variantLabel: string; price: number } | null>(null);

  // Promociones de complemento ("si lleva X, puede añadir Y con % off"),
  // configuradas desde Admin → Promociones. Se ofrecen apenas el cliente
  // agrega el producto que las dispara.
  const bundlePromotions = useBundlePromotions();
  const [bundleOffer, setBundleOffer] = useState<{ promo: BundlePromotion; service: BundleOfferService } | null>(null);
  const [bundleAdding, setBundleAdding] = useState(false);


  // Cuenta Completa se registra con el correo del propio cliente (no sale
  // del cupo compartido de perfiles), así que antes de agregarla al
  // carrito hay que pedírselo. pendingRequestedEmail viaja hasta el
  // próximo addVariantToCart y se limpia ahí.
  const [pendingRequestedEmail, setPendingRequestedEmail] = useState<string | null>(null);
  const [emailPromptVariant, setEmailPromptVariant] = useState<Product | null>(null);
  const [emailPromptInput, setEmailPromptInput] = useState('');
  const [emailPromptResume, setEmailPromptResume] = useState<((email?: string, password?: string) => void) | null>(null);
  // Igual que pendingRequestedEmail pero para requires_password (contraseña
  // que el cliente escribe para configurar el producto con sus propias
  // credenciales). Ambos viajan juntos por el mismo prompt/paso de confirmación.
  const [pendingRequestedPassword, setPendingRequestedPassword] = useState<string | null>(null);
  const [passwordPromptInput, setPasswordPromptInput] = useState('');
  const [passwordPromptVisible, setPasswordPromptVisible] = useState(false);
  // 'input': el cliente todavía está escribiendo correo/contraseña.
  // 'confirm': ya los escribió, se le muestran de vuelta en solo lectura
  // para que confirme antes de que se agregue el producto al carrito — sin
  // este paso, un typo en la contraseña quedaba fijado en la cuenta sin
  // que el cliente lo revisara antes de pagar.
  const [emailPromptStep, setEmailPromptStep] = useState<'input' | 'confirm'>('input');

  // Un producto "no renovable" (services.is_renewable = false) exige que el
  // cliente consienta explícitamente antes de comprarlo, ya que no habrá
  // forma de renovarlo cuando venza.
  const [renewalConsentVariant, setRenewalConsentVariant] = useState<Product | null>(null);
  const [renewalConsentChecked, setRenewalConsentChecked] = useState(false);
  const [renewalConsentResume, setRenewalConsentResume] = useState<(() => void) | null>(null);
  // Evita volver a mostrar el modal para el mismo producto dentro del mismo
  // flujo de compra (ej. cuando además hay que confirmar una duración corta).
  const [renewalConsentGivenForId, setRenewalConsentGivenForId] = useState<string | null>(null);

  const normalizeStockName = (name: string) => name.trim().toLowerCase();
  const isNameOutOfStock = (name: string) => {
    if (!stockMap) return false;
    const key = normalizeStockName(name);
    if (!stockMap.has(key)) return false;
    return (stockMap.get(key) ?? 0) <= 0;
  };
  // Apagado a mano en Admin → Stock (services.manual_out_of_stock): agotado
  // sin importar el cupo calculado ni el tipo de cuenta.
  const isOutOfStock = selected.manual_out_of_stock || ((selected.category as string) === 'Combos'
    ? comboProfilesAvailable !== null && comboProfilesAvailable <= 0
    : isNameOutOfStock(selected.name));
  // Una opción del modal de planes: apagada a mano, o de perfil sin cupo
  // (el cupo de perfiles no limita a "Cuenta Completa").
  const isPickOutOfStock = (v: Product) =>
    v.manual_out_of_stock || Boolean(v.account_type && isProfileAccountType(v.account_type) && isNameOutOfStock(v.name));

  const allHaveAccountType = hasVariants && variants!.every(v => !!v.account_type);
  const accountTypes = allHaveAccountType
    ? Array.from(new Set(variants!.map(v => v.account_type as string)))
    : [];
  // Cada tipo de cuenta puede ser un servicio (services.name) distinto con su
  // propio stock (ej. "Netflix Perfil" y "Perfil Extra" son cuentas
  // independientes aunque compartan group_name "Netflix").
  const isTypeOutOfStock = (type: string) => {
    const variantsOfType = (variants ?? []).filter(v => v.account_type === type);
    return variantsOfType.length > 0 && variantsOfType.every(isPickOutOfStock);
  };
  // El stock de perfiles (get_public_stock) solo limita las cuentas compartidas
  // por perfil. Si el servicio también ofrece "Cuenta Completa", esa opción no
  // depende de ese cupo de perfiles y debe seguir comprable aunque estén agotados.
  const hasNonProfileAccountType = allHaveAccountType && accountTypes.some((t) => !isProfileAccountType(t) && !isTypeOutOfStock(t));
  const allProfileTypesOutOfStock = allHaveAccountType
    ? accountTypes.filter(isProfileAccountType).every((type) => isTypeOutOfStock(type))
    : isOutOfStock;
  const cardFullyOutOfStock = allProfileTypesOutOfStock && !hasNonProfileAccountType;
  const variantsForActiveType = activeAccountType
    ? variants!.filter(v => v.account_type === activeAccountType)
    : [];
  const useTierAxis = variantsForActiveType.length > 1 && variantsForActiveType.every(v => !!v.tier_name);

  const { isReseller, getPrice, getPriceWithoutPromo } = useResellerPrice();
  const purchasableVariants = allHaveAccountType
    ? variants!.filter(v => !isPickOutOfStock(v))
    : [];
  const cheapestPrice = allHaveAccountType
    ? Math.min(...(purchasableVariants.length > 0 ? purchasableVariants : variants!).map(v => getPrice(v.id, v.price)))
    : null;

  const bsPrice = (usd: number) => formatMoney(convertToVES(usd), 'VES');

  // Variante de mayor duración entre los hermanos de "selected" (p.ej. "1 Mes"),
  // usada en el tutorial de cambio de duración para mostrar su precio real
  // en vez de repetir el precio de la variante corta seleccionada.
  const monthlyVariant = hasVariants
    ? [...variants!].sort(
        (a, b) => (getDurationDaysFromLabel(b.plan_type) ?? 0) - (getDurationDaysFromLabel(a.plan_type) ?? 0)
      )[0]
    : null;

  const sortedByPriceForActiveType = [...variantsForActiveType].sort((a, b) => getPrice(a.id, a.price) - getPrice(b.id, b.price));
  const recommendedVariantForActiveType = sortedByPriceForActiveType.length >= 3
    ? sortedByPriceForActiveType[Math.floor(sortedByPriceForActiveType.length / 2)]
    : sortedByPriceForActiveType.length === 2
      ? sortedByPriceForActiveType[1]
      : null;

  const displayPrice = getPrice(selected.id, selected.price);
  const priceText = formatPrice(displayPrice);
  // Promoción de precio por tiempo limitado: se muestra el regular tachado
  // solo si quien mira está pagando el precio promo (un reseller cuyo precio
  // normal ya es menor ve su "PRECIO RESELLER" de siempre).
  // Rebaja por tiempo limitado: el tachado y el "-X%" se calculan contra lo
  // que ESTA persona pagaría sin la rebaja (cliente: regular público;
  // reseller: su precio normal). Contra el regular público, un reseller veía
  // un % que no era su ahorro real.
  const priceBeforePromo = getPriceWithoutPromo(selected.id, selected.price, selected.promo_regular_price ?? null);
  const showPromoPrice = selected.promo_regular_price != null && isPromoSaving(priceBeforePromo, displayPrice);
  // Distintivo con reloj: en tarjetas de un plan, el plan seleccionado; en
  // tarjetas "Desde" (varios planes), cualquier plan en rebaja — se muestra
  // el mayor % y el fin más cercano.
  const promoBadge = (() => {
    const candidates = allHaveAccountType ? variants! : [selected];
    const onPromo = candidates.flatMap((v) => {
      if (v.promo_regular_price == null) return [];
      const now = getPrice(v.id, v.price, v.promo_regular_price);
      const before = getPriceWithoutPromo(v.id, v.price, v.promo_regular_price);
      return isPromoSaving(before, now) ? [{ v, pct: promoDiscountPercent(before, now) }] : [];
    });
    if (onPromo.length === 0) return null;
    const pct = Math.max(...onPromo.map((o) => o.pct));
    const ends = onPromo.map((o) => o.v.promo_ends_at).filter((e): e is string => Boolean(e)).sort();
    return { pct, endsAt: ends[0] ?? null };
  })();
  const serviceName = selected.group_name || selected.name;
  const serviceStyles = getServiceStyles(serviceName, selected.color, selected.secondary_color);
  const matchedSubscription = activeSubsByServiceName?.get(normalizeText(serviceName));

  const emailPromptAccent = emailPromptVariant
    ? getServiceStyles(
        emailPromptVariant.group_name || emailPromptVariant.name,
        emailPromptVariant.color,
        emailPromptVariant.secondary_color,
      ).accent
    : serviceStyles.accent;

  // Devuelve si la unidad efectivamente se agregó (false si el reclamo de
  // stock la bloqueó) — los llamadores que encadenan un paso más (ej. el
  // paso "added" del modal de planes) esperan esto para no avanzar como si
  // hubiera salido bien.
  const addVariantToCart = (
    variant: Product,
    { silent = false, email, password }: { silent?: boolean; email?: string; password?: string } = {},
  ): Promise<boolean> => {
    const durationDays = getDurationDaysFromLabel(variant.plan_type);
    // `email`/`password` viajan explícitos desde el resume del prompt (ver
    // ensureAccountEmail más abajo): leer pendingRequestedEmail/Password acá
    // en vez de recibirlos por parámetro devolvía null, porque resume() se
    // llama en el mismo tick que el setState que los actualiza, y este
    // closure quedó fijado en el render anterior (antes de que el cliente
    // escribiera sus datos) — perdíamos el dato en cualquier plan de 1 mes o más.
    const requestedEmail = email ?? pendingRequestedEmail;
    const requestedPassword = password ?? pendingRequestedPassword;
    const cartKey = `${variant.id}-${durationDays}`;

    const commitAdd = () => {
      addItem({
        id: variant.id,
        name: variant.name,
        description: variant.description,
        price: getPrice(variant.id, variant.price),
        category: variant.category,
        image: variant.image,
        badge: variant.badge || undefined,
        duration_days: durationDays,
        cart_key: cartKey,
        email: requestedEmail || undefined,
        password: requestedPassword || undefined,
      });
      if (requestedEmail) setPendingRequestedEmail(null);
      if (requestedPassword) setPendingRequestedPassword(null);
      setRenewalConsentGivenForId(null);
      if (!silent) {
        toast.success(`${variant.name} añadido al carrito`);
      }
    };

    // El stock de perfiles (get_public_stock) no cubre combos — el usuario ya
    // confirmó que un combo depende del stock de sus servicios individuales,
    // así que solo se reclama acá para variantes que no son combo.
    const added = (variant.category as string) === 'Combos'
      ? (commitAdd(), Promise.resolve(true))
      : claimAndAdd(
          variant.name,
          items.find((i) => i.product.cart_key === cartKey || i.product.id === variant.id)?.quantity ?? 0,
          commitAdd,
        );

    return added.then((ok) => {
      if (ok) void maybeOfferBundlePromo(variant.id);
      return ok;
    });
  };

  /** Si el producto recién agregado dispara una promoción activa, abre la
   * oferta del producto complementario con su descuento. Una sola vez por
   * compra. Los revendedores tienen su propio porcentaje configurable, que
   * se aplica sobre SU precio; si está vacío o en 0, no se les ofrece. */
  const maybeOfferBundlePromo = async (serviceId: string) => {
    const promo = bundlePromotions.find((p) => p.trigger_service_id === serviceId);
    if (!promo) return;
    if (getBundleDiscountPercentage(promo, isReseller) <= 0) return;
    if (items.some((i) => i.product.bundle_promo_id === promo.id)) return;

    const { data } = await supabase
      .from('services')
      .select('id, name, description, price, category, image_url, badge, plan_type, duration_days, requires_email, requires_password, is_available')
      .eq('id', promo.reward_service_id)
      .maybeSingle();

    const service = data as BundleOfferService | null;
    // Apagado a mano en Admin → Stock (lo trae el store compartido de services).
    if (getServicesSnapshot('full').rows?.find((row) => row.id === promo.reward_service_id)?.manual_out_of_stock
      || getServicesSnapshot('public').rows?.find((row) => row.id === promo.reward_service_id)?.manual_out_of_stock) return;
    // Un producto que pide el correo/contraseña del cliente necesita su
    // propio flujo de datos, así que no se ofrece como complemento rápido.
    if (!service || service.is_available === false || service.requires_email || service.requires_password) return;
    if (isNameOutOfStock(service.name)) return;

    setBundleOffer({ promo, service });
  };

  /** Precio base del producto en oferta según quién compra (los resellers
   * parten de su propio precio, no del precio de lista). */
  const bundleBasePrice = (service: BundleOfferService) =>
    getPrice(service.id, Number(service.price));

  const handleAcceptBundleOffer = () => {
    if (!bundleOffer) return;
    const { promo, service } = bundleOffer;
    const pct = getBundleDiscountPercentage(promo, isReseller);
    const basePrice = bundleBasePrice(service);
    const durationDays = service.duration_days ?? getDurationDaysFromLabel(service.plan_type || '');

    setBundleAdding(true);
    const commitAdd = () => {
      addItem({
        id: service.id,
        name: service.name,
        description: service.description || '',
        price: applyBundleDiscount(basePrice, pct),
        category: service.category,
        image: service.image_url || '',
        badge: service.badge || undefined,
        duration_days: durationDays,
        cart_key: `promo-${promo.id}`,
        bundle_promo_id: promo.id,
        bundle_promo_percentage: pct,
        bundle_trigger_service_id: promo.trigger_service_id,
        base_price: basePrice,
      });
      toast.success(`${service.name} añadido con ${pct}% de descuento`);
    };

    void claimAndAdd(service.name, 0, commitAdd).finally(() => {
      setBundleAdding(false);
      setBundleOffer(null);
    });
  };

  const variantNeedsEmail = (variant: Product) => {
    const comboNeedsEmail = (variant.category as string) === 'Combos'
      && (comboEmailRequirementsByVariantId[variant.id]?.length ?? 0) > 0;
    return Boolean(variant.requires_email) || comboNeedsEmail;
  };

  const variantNeedsPassword = (variant: Product) => {
    const comboNeedsPassword = (variant.category as string) === 'Combos'
      && (comboPasswordRequirementsByVariantId[variant.id]?.length ?? 0) > 0;
    return Boolean(variant.requires_password) || comboNeedsPassword;
  };

  // "Cuenta Completa" (cualquier account_type que no sea perfil/pantalla)
  // se registra con el correo del cliente, y algunos productos además
  // necesitan que escriba su propia contraseña (requires_password). Si
  // todavía no tenemos lo que hace falta, abre el modal y pausa el flujo —
  // `resume` se vuelve a llamar apenas el cliente confirma sus datos,
  // retomando exactamente donde se cortó.
  const ensureAccountEmail = (variant: Product, resume: (email?: string, password?: string) => void): boolean => {
    const needsEmail = variantNeedsEmail(variant);
    const needsPassword = variantNeedsPassword(variant);
    if (!needsEmail && !needsPassword) return true;
    if ((!needsEmail || pendingRequestedEmail) && (!needsPassword || pendingRequestedPassword)) return true;
    setEmailPromptVariant(variant);
    setEmailPromptInput(pendingRequestedEmail ?? '');
    setPasswordPromptInput(pendingRequestedPassword ?? '');
    setPasswordPromptVisible(false);
    setEmailPromptStep('input');
    setEmailPromptResume(() => resume);
    return false;
  };

  // Primer paso del prompt: valida y pasa al paso de confirmación (no
  // resuelve el flujo todavía) — el cliente revisa lo que escribió antes de
  // que quede fijado en la compra.
  const handleContinueEmailPrompt = () => {
    const email = emailPromptInput.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      toast.error('Ingresa un correo válido');
      return;
    }
    if (emailPromptVariant && variantNeedsPassword(emailPromptVariant) && !passwordPromptInput.trim()) {
      toast.error('Ingresa la contraseña');
      return;
    }
    setEmailPromptStep('confirm');
  };

  const handleEditEmailPrompt = () => {
    setEmailPromptStep('input');
  };

  // Segundo paso: el cliente ya vio sus datos en solo lectura y confirmó.
  const handleConfirmEmailPrompt = () => {
    const email = emailPromptInput.trim();
    const password = passwordPromptInput.trim();
    setPendingRequestedEmail(email);
    setPendingRequestedPassword(password || null);
    setEmailPromptVariant(null);
    setEmailPromptStep('input');
    const resume = emailPromptResume;
    setEmailPromptResume(null);
    // Se pasan `email`/`password` directo en vez de dejar que resume() lea
    // pendingRequestedEmail/Password del state: React no garantiza que el
    // setState de arriba ya se haya aplicado cuando resume() corre en el
    // mismo tick.
    resume?.(email, password || undefined);
  };

  const handleCancelEmailPrompt = () => {
    setEmailPromptVariant(null);
    setEmailPromptResume(null);
    setEmailPromptStep('input');
  };

  // Gate análogo a ensureAccountEmail: si el producto no es renovable, pausa
  // el flujo hasta que el cliente marque el checkbox de consentimiento.
  const ensureRenewalConsent = (variant: Product, resume: () => void): boolean => {
    if (variant.is_renewable !== false || renewalConsentGivenForId === variant.id) return true;
    setRenewalConsentVariant(variant);
    setRenewalConsentChecked(false);
    setRenewalConsentResume(() => resume);
    return false;
  };

  const handleConfirmRenewalConsent = () => {
    if (!renewalConsentChecked || !renewalConsentVariant) return;
    setRenewalConsentGivenForId(renewalConsentVariant.id);
    const resume = renewalConsentResume;
    setRenewalConsentVariant(null);
    setRenewalConsentResume(null);
    resume?.();
  };

  const handleCancelRenewalConsent = () => {
    setRenewalConsentVariant(null);
    setRenewalConsentResume(null);
  };

  // Encadena el gate de correo (ya existente) después del de consentimiento,
  // sin duplicar su lógica en cada punto de compra.
  const runEmailGateThenFinish = (variant: Product, finish: (email?: string, password?: string) => void) => {
    if (!ensureAccountEmail(variant, finish)) return;
    finish(pendingRequestedEmail ?? undefined, pendingRequestedPassword ?? undefined);
  };

  const proceedNewPurchaseModal = (variant: Product) => {
    const finish = (email?: string, password?: string) => {
      setSelectedId(variant.id);
      const durationDays = getDurationDaysFromLabel(variant.plan_type);

      if (durationDays < 30) {
        // Duraciones cortas requieren confirmación explícita (comportamiento existente)
        setPlanModalOpen(false);
        setPlanModalStep('types');
        setActiveAccountType(null);
        setConfirmOpen(true);
        return;
      }

      void addVariantToCart(variant, { silent: true, email, password }).then((added) => {
        // El reclamo de stock puede tardar un round-trip y fallar (ver
        // useStockClaim.ts) — si no se agregó, el modal de "sin stock" ya
        // se mostró; no tiene sentido pasar al paso "added" como si hubiera
        // salido bien.
        if (!added) return;
        const tierLabel = useTierAxis ? (variant.tier_name || '') : (variant.plan_type || '');
        const tierInfo = getPlanDisplayInfo(variant);
        setJustAdded({
          accountType: variant.account_type || variant.name,
          variantLabel: tierLabel ? formatVariantSummary(tierLabel, tierInfo) : variant.name,
          price: getPrice(variant.id, variant.price),
        });
        setPlanModalStep('added');
      });
    };

    const proceed = () => runEmailGateThenFinish(variant, finish);
    if (!ensureRenewalConsent(variant, proceed)) return;
    proceed();
  };

  const handlePickFromModal = (variant: Product) => {
    if (isPickOutOfStock(variant)) return;

    if (matchedSubscription) {
      setSelectedId(variant.id);
      setPendingVariant({ variant, source: 'modal' });
      setPlanModalOpen(false);
      setOwnershipModalOpen(true);
      return;
    }

    proceedNewPurchaseModal(variant);
  };

  const handleSelectAccountType = (type: string) => {
    if (isTypeOutOfStock(type)) return;

    const forType = variants!.filter(v => v.account_type === type);
    if (forType.length === 1) {
      handlePickFromModal(forType[0]);
      return;
    }
    setActiveAccountType(type);
    setPlanModalStep('variants');
  };

  const handleOpenPlanModal = () => {
    if (cardFullyOutOfStock) return;
    if (blockedByMaintenance()) return;

    setPlanModalStep('types');
    setActiveAccountType(null);
    setJustAdded(null);
    setPlanModalOpen(true);
  };

  const proceedNewPurchaseSingle = (variant: Product) => {
    const finish = (email?: string, password?: string) => {
      const durationDays = getDurationDaysFromLabel(variant.plan_type);

      if (durationDays < 30) {
        setSelectedId(variant.id);
        setConfirmOpen(true);
        return;
      }

      void addVariantToCart(variant, { email, password });
    };

    const proceed = () => runEmailGateThenFinish(variant, finish);
    if (!ensureRenewalConsent(variant, proceed)) return;
    proceed();
  };

  const handleAdd = () => {
    if (isOutOfStock) return;

    // Mantenimiento: si ya tiene este servicio, se va directo a renovarlo
    // (renovar sí se puede); si no, no hay compra nueva.
    if (isMaintenanceActive() && matchedSubscription) {
      void handleChooseRenew();
      return;
    }
    if (blockedByMaintenance()) return;

    if (matchedSubscription) {
      setPendingVariant({ variant: selected, source: 'single' });
      setOwnershipModalOpen(true);
      return;
    }

    proceedNewPurchaseSingle(selected);
  };

  const handleConfirmContinue = () => {
    const finish = (email?: string, password?: string) => {
      void addVariantToCart(selected, { email, password });
      setConfirmOpen(false);
    };

    const proceed = () => runEmailGateThenFinish(selected, finish);
    if (!ensureRenewalConsent(selected, proceed)) return;
    proceed();
  };

  const handleChooseNewPurchase = () => {
    setOwnershipModalOpen(false);
    if (!pendingVariant) return;
    const { variant, source } = pendingVariant;
    setPendingVariant(null);
    if (source === 'single') {
      proceedNewPurchaseSingle(variant);
    } else {
      proceedNewPurchaseModal(variant);
    }
  };

  const handleChooseRenew = async () => {
    if (!matchedSubscription) return;
    setRenewLoading(true);
    try {
      let service: { id: string; name: string; price: number; image_url: string | null; duration_days: number } | null = null;

      // Prioridad: buscar por service_id para obtener el plan exacto que ya tiene contratado
      if (matchedSubscription.service_id) {
        const { data, error } = await supabase
          .from('services')
          .select('id, name, price, image_url, duration_days')
          .eq('id', matchedSubscription.service_id)
          .maybeSingle();
        if (!error && data) {
          service = data as typeof service;
        }
      }

      // Fallback: buscar por nombre si no hay service_id
      if (!service) {
        const { data, error } = await supabase
          .from('services')
          .select('id, name, price, image_url, duration_days')
          .ilike('name', `%${matchedSubscription.service_name}%`)
          .limit(1);
        if (!error && data && data.length > 0) {
          service = data[0] as typeof service;
        }
      }

      if (!service) {
        toast.error(`No se encontró el servicio '${matchedSubscription.service_name}' en el catálogo.`);
        return;
      }

      const uniqueServiceId = `VORTEX-${matchedSubscription.id.slice(0, 8).toUpperCase()}`;
      addItem({
        id: service.id,
        name: service.name,
        description: `Renovación de servicio ${service.name} (${uniqueServiceId})`,
        price: Number(service.price ?? 0),
        category: 'renewal',
        image: service.image_url || '/logo192.png',
        badge: 'Renovación',
        renewal: true,
        subscription_id: matchedSubscription.id,
        unique_service_id: uniqueServiceId,
        renewal_note: `Renovando servicio: ${uniqueServiceId}`,
        expires_at: matchedSubscription.next_renewal,
        duration_days: Number(service.duration_days ?? 30),
      });

      toast.success('Renovación añadida al carrito');
      setOwnershipModalOpen(false);
      setPendingVariant(null);
    } catch (err) {
      console.error('[ProductCard] Error renewing existing profile:', err);
      toast.error('Error al añadir la renovación al carrito');
    } finally {
      setRenewLoading(false);
    }
  };

  const handleVariantChange = (e: ChangeEvent<HTMLSelectElement>) => {
    const found = variants?.find(v => v.id === e.target.value);
    if (found) {
      setSelectedId(found.id);
    }
  };

  const { shouldAnimateOnDevice } = useResponsive();
  const { getCardAnimation } = useOptimizedMotion();
  const willChangeProps = useWillChange(shouldAnimateOnDevice);
  const cardAnimationProps = getCardAnimation(index);

  return (
    <motion.div
      {...cardAnimationProps}
      layout={false}
      className="group relative h-full rounded-[18px] overflow-hidden flex flex-col min-w-0 w-full max-w-[320px] mx-auto md:max-w-none px-2.5 pt-3 pb-3 min-[481px]:px-3.5 min-[481px]:pt-3.5 min-[481px]:pb-4 transition-[transform,box-shadow,border-color] duration-300 hover:-translate-y-1 hover:shadow-[0_24px_50px_-22px_var(--card-glow)]"
      style={{
        background: catalogCardBackground(serviceStyles),
        border: `1px solid ${serviceStyles.border}`,
        willChange: willChangeProps.style.willChange,
        ['--card-glow' as string]: `${serviceStyles.accent}b3`,
      }}
    >
      {selected.badge && (
        <span
          className={`absolute top-2.5 right-2.5 z-10 rounded-full border px-[9px] py-1 text-[10px] font-bold uppercase leading-4 tracking-[0.08em] ${
            /popular/i.test(selected.badge)
              ? 'border-white/15 bg-[rgba(4,6,11,0.75)] text-[#e0ae3e]'
              : 'border-[#1a8cff] bg-[#1a8cff] text-white'
          }`}
        >
          {selected.badge}
        </span>
      )}

      {!cardFullyOutOfStock && immediateServiceIds?.has(selected.id) && (
        <span className="absolute left-2.5 top-2.5 z-10 rounded-full border border-emerald-500/40 bg-emerald-950 px-2 py-1 text-[10px] font-semibold text-emerald-200">
          Entrega inmediata
        </span>
      )}

      {cardFullyOutOfStock && (
        <span className="absolute left-2.5 top-2.5 z-10 rounded-full bg-[rgba(244,63,94,0.85)] px-[9px] py-1 text-[10px] font-bold uppercase leading-4 tracking-[0.08em] text-white">
          Agotado
        </span>
      )}

      {/* Logo grande con un resplandor del color del servicio. */}
      <div className="relative flex items-center justify-center mt-[22px] h-[84px] min-[481px]:mt-[18px] min-[481px]:h-[112px]">
        <ServiceLogo
          src={selected.image}
          alt={selected.name}
          accent={serviceStyles.accent}
          glow
          className={`w-auto h-auto object-contain will-change-transform ${isComboCard
            ? 'max-w-[66%] max-h-[56px] min-[481px]:max-h-[74px]'
            : 'max-w-[76%] max-h-[78px] min-[481px]:max-h-[104px]'}`}
          scalePercent={selected.image_scale ?? 100}
        />
      </div>

      <div className="mt-2.5 flex flex-col flex-1 gap-2.5 text-center">
        {/* Alto reservado para el título (2 líneas) y la etiqueta (1 línea):
            así los selectores, precios y botones quedan alineados en fila
            aunque un nombre sea más largo que otro. */}
        <h3 className="font-display font-bold text-sm min-[481px]:text-[17px] leading-[1.25] tracking-[-0.01em] text-foreground min-h-[36px] min-[481px]:min-h-[42px] flex items-center justify-center [text-wrap:balance]">
          {allHaveAccountType ? (product.group_name || product.name) : selected.name}
        </h3>
        <p className="h-[13px] text-[10px] font-bold uppercase leading-[13px] tracking-[0.14em] text-[#98a1b3] truncate">
          {allHaveAccountType
            ? (
              // En celular (tarjetas de ~170 px) la frase completa no entra en
              // una línea y quedaba cortada con "…".
              <>
                <span className="min-[481px]:hidden">Tipo de cuenta</span>
                <span className="hidden min-[481px]:inline">Elige un tipo de cuenta</span>
              </>
            )
            : hasVariants
              ? 'Elige una duración'
              : selected.plan_type
                ? 'Duración'
                : ' '}
        </p>

        {allHaveAccountType && (
          <div className="flex flex-col justify-center gap-1.5 w-full">
            {accountTypes.map((type) => {
              const variantsOfType = variants!.filter(v => v.account_type === type);
              const cheapestOfType = Math.min(...variantsOfType.map(v => getPrice(v.id, v.price)));
              const hasMultiple = variantsOfType.length > 1;
              const typeOutOfStock = isTypeOutOfStock(type);
              return (
                <div
                  key={type}
                  // Nombre a la izquierda y precio a la derecha, siempre en la
                  // misma fila y con el mismo alto: "desde" va encima del
                  // precio en vez de empujarlo a otro renglón.
                  className="grid min-h-[38px] grid-cols-[minmax(0,1fr)_auto] items-center gap-1 min-[481px]:gap-2 rounded-[14px] border px-2 min-[481px]:px-3 py-1 text-left"
                  style={{ borderColor: serviceStyles.border, backgroundColor: 'rgba(4,6,11,0.55)' }}
                >
                  <span className={`text-[11px] min-[481px]:text-xs font-medium leading-tight ${typeOutOfStock ? 'text-white/45' : 'text-white/90'}`}>{type}</span>
                  {typeOutOfStock ? (
                    <span className="rounded-full border border-white/10 bg-white/5 px-1 min-[481px]:px-1.5 py-0.5 text-[8px] min-[481px]:text-[9px] font-bold uppercase leading-none tracking-[0.06em] text-slate-400">
                      Agotado
                    </span>
                  ) : (
                    <span className="flex flex-col items-end leading-none">
                      {hasMultiple && <span className="mb-0.5 text-[8px] font-semibold uppercase tracking-[0.12em] text-white/45">desde</span>}
                      <span className="whitespace-nowrap text-xs min-[481px]:text-[13px] font-bold" style={priceGlowStyle(serviceStyles.accent)}>
                        {formatPrice(cheapestOfType)}
                      </span>
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {!allHaveAccountType && hasVariants && (
          <div className="relative w-full">
            <select
              data-tour="duration-select"
              value={selected.id}
              onChange={handleVariantChange}
              className="h-[38px] w-full appearance-none rounded-full border bg-[rgba(4,6,11,0.55)] pl-2 pr-6 min-[481px]:pl-3.5 min-[481px]:pr-8 text-xs min-[481px]:text-[13px] font-semibold text-white outline-none transition-all duration-300 focus:ring-2 focus:ring-primary/20 text-center [text-align-last:center]"
              style={{ borderColor: serviceStyles.border }}
            >
              {variants!.map(v => (
                <option key={v.id} value={v.id} className="bg-[#040617] text-white">
                  {v.plan_type || v.name} — {formatPrice(getPrice(v.id, v.price))}
                </option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute right-2 min-[481px]:right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          </div>
        )}

        {!allHaveAccountType && !hasVariants && selected.plan_type && (
          // Misma forma y alto que el selector de duración, para que las
          // tarjetas de un solo plan queden alineadas con las de varios.
          <div
            className="h-[38px] w-full flex items-center justify-center gap-1.5 rounded-full border px-2 min-[481px]:px-3.5 text-xs min-[481px]:text-[13px] font-semibold text-white/90"
            style={{ borderColor: serviceStyles.border, backgroundColor: 'rgba(4,6,11,0.55)' }}
          >
            <Clock className="w-3.5 h-3.5 opacity-60 shrink-0" />
            <span className="truncate">{selected.plan_type}</span>
          </div>
        )}

        {/* Descripción: el line-clamp va en el <p> y el flex-1 en el
            contenedor. Con line-clamp + flex-1 en el mismo elemento la caja
            crecía y el texto seguía pintándose después del "…"; así el texto
            se corta limpio en 3 líneas y el espacio sobrante lo toma el
            contenedor. El texto completo queda en el title. */}
        {!allHaveAccountType && (
          <div className="flex-1">
            <p
              className="h-[54px] min-[481px]:h-[57px] text-xs leading-[18px] min-[481px]:text-[13px] min-[481px]:leading-[19px] text-[#98a1b3] [text-wrap:pretty] line-clamp-3"
              title={selected.description}
            >
              {selected.description}
            </p>
          </div>
        )}

        {allHaveAccountType ? (
          <div className="flex-1 flex flex-col items-center justify-end pt-1.5">
            {promoBadge && !cardFullyOutOfStock && (
              <PromoCountdownBadge endsAt={promoBadge.endsAt} discountPercent={promoBadge.pct} className="mb-1" />
            )}
            <span className="text-[10px] font-bold uppercase leading-4 tracking-[0.14em] text-[#98a1b3]">
              Desde
            </span>
            <span className="font-display font-bold text-[22px] min-[481px]:text-[30px] leading-[1.15]" style={priceGlowStyle(serviceStyles.accent)}>
              {formatPrice(cheapestPrice!)}
            </span>
            <span className="text-xs leading-[1.6] text-[#98a1b3]">
              {bsPrice(cheapestPrice!)}
            </span>
          </div>
        ) : (
          <div className="font-display font-bold text-[22px] min-[481px]:text-[30px] leading-[1.15] pt-1.5">
            {/* Junto al precio y no en una esquina: en móvil (tarjetas de
                ~170 px) chocaba con el distintivo del producto. */}
            {promoBadge && !cardFullyOutOfStock && (
              <span className="flex justify-center mb-1">
                <PromoCountdownBadge endsAt={promoBadge.endsAt} discountPercent={promoBadge.pct} />
              </span>
            )}
            <span className="block font-body text-[10px] font-bold uppercase leading-4 tracking-[0.14em] text-[#98a1b3]">
              Precio
            </span>
            {showPromoPrice && (
              <span className="block text-xs sm:text-sm font-semibold text-[hsl(var(--foreground)/0.45)] line-through">
                {formatPrice(priceBeforePromo)}
              </span>
            )}
            <span style={priceGlowStyle(serviceStyles.accent)}>{priceText}</span>
            <span className="block font-body text-xs font-normal leading-[1.6] text-[#98a1b3]">
              {bsPrice(displayPrice)}
            </span>
            {showPromoPrice && selected.promo_ends_at && (
              <span className="hidden sm:block text-xs font-medium text-emerald-300/90 mt-0.5">
                Hasta el {formatPromoEndShort(selected.promo_ends_at)}
              </span>
            )}
          </div>
        )}

        {isReseller && !allHaveAccountType && displayPrice !== selected.price && (
          <span style={{fontSize:'10px', color:'#a855f7', fontWeight:500}}>PRECIO RESELLER</span>
        )}

        {allHaveAccountType && (
          <Dialog
            open={planModalOpen}
            onOpenChange={(open) => {
              setPlanModalOpen(open);
              if (!open) {
                setPlanModalStep('types');
                setActiveAccountType(null);
                setJustAdded(null);
              }
            }}
          >
            <DialogContent className="gap-0 sm:max-w-md">
              <div>
                <div className="flex min-w-0 items-center gap-3 pr-8">
                  {planModalStep === 'variants' && (
                    <button
                      type="button"
                      onClick={() => { setPlanModalStep('types'); setActiveAccountType(null); }}
                      aria-label="Volver"
                      className="-ml-1 grid h-8 w-8 shrink-0 place-items-center rounded-[10px] text-[#98a1b3] transition-colors hover:bg-white/[0.06] hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1a8cff]"
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </button>
                  )}
                  <div
                    className={DLG_LOGO_TILE}
                    style={{ background: 'rgba(0,0,0,0.35)', borderColor: serviceStyles.border }}
                  >
                    <img src={product.image} alt="" className="h-full w-full object-contain" />
                  </div>
                  <div className="min-w-0">
                    <DialogTitle className="truncate">
                      {planModalStep === 'added' ? 'Añadido al carrito' : (product.group_name || product.name)}
                    </DialogTitle>
                    <DialogDescription className="truncate">
                      {planModalStep === 'added'
                        ? 'Puedes seguir comprando o pagar ya'
                        : planModalStep === 'variants'
                          ? `${activeAccountType} · elige el plan`
                          : 'Elige el tipo de cuenta'}
                    </DialogDescription>
                  </div>
                </div>

                {planModalStep !== 'added' && (
                  <ol className="mt-4 flex min-w-0 items-center gap-1.5" aria-label="Pasos">
                    {(() => {
                      const currentIndex = planModalStep === 'types' ? 0 : 1;
                      const breadcrumbSteps = [
                        { key: 'types', label: activeAccountType ? activeAccountType.toUpperCase() : 'TIPO DE CUENTA' },
                        { key: 'variants', label: 'PLAN' },
                        { key: 'added', label: 'CONFIRMAR' },
                      ];
                      return breadcrumbSteps.map((step, i) => {
                        const isDone = i < currentIndex;
                        const isCurrent = i === currentIndex;
                        return (
                          <li
                            key={step.key}
                            className={`flex items-center gap-1.5 ${i === 0 ? 'min-w-0' : 'shrink-0'}`}
                            aria-current={isCurrent ? 'step' : undefined}
                          >
                            <span
                              className="grid h-[18px] w-[18px] shrink-0 place-items-center rounded-full text-[10px] font-bold tabular-nums"
                              style={
                                isCurrent
                                  ? { background: serviceStyles.accent, color: '#04060b' }
                                  : isDone
                                    ? { background: 'rgba(255,255,255,0.12)', color: '#fff' }
                                    : { border: '1px solid #283042', color: '#647086' }
                              }
                            >
                              {isDone ? <Check className="h-2.5 w-2.5" strokeWidth={3} /> : i + 1}
                            </span>
                            <span
                              className={`truncate text-[10.5px] font-bold uppercase tracking-[0.08em] ${
                                isCurrent ? 'text-white' : isDone ? 'text-[#98a1b3]' : 'text-[#647086]'
                              }`}
                            >
                              {step.label}
                            </span>
                            {i < breadcrumbSteps.length - 1 && <span className="h-px w-3 shrink-0 bg-[#283042] sm:w-5" />}
                          </li>
                        );
                      });
                    })()}
                  </ol>
                )}

                <AnimatePresence mode="wait">
                  {planModalStep === 'types' && (
                    <motion.div
                      key="types"
                      initial={{ opacity: 0, x: -8 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0, x: 8 }}
                      transition={{ duration: 0.15 }}
                      className="flex flex-col gap-2.5 mt-4"
                    >
                      {accountTypes.map((type) => {
                        const variantsOfType = variants!.filter(v => v.account_type === type);
                        const cheapestOfType = Math.min(...variantsOfType.map(v => getPrice(v.id, v.price)));
                        const info = getAccountTypeInfo(type, variantsOfType[0]?.description || '');
                        const typeOutOfStock = isTypeOutOfStock(type);
                        return (
                          <button
                            key={type}
                            type="button"
                            onClick={() => handleSelectAccountType(type)}
                            disabled={typeOutOfStock}
                            className="relative w-full min-w-0 rounded-[14px] border border-[#283042] bg-white/[0.02] px-3.5 py-3 pr-9 text-left transition-colors hover:border-[#3a4560] hover:bg-white/[0.05] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1a8cff] disabled:cursor-not-allowed disabled:opacity-55 disabled:hover:border-[#283042] disabled:hover:bg-white/[0.02]"
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-display text-[15px] font-bold text-white">{type}</span>
                                  {typeOutOfStock && <span className={DLG_SOLD_OUT_CHIP}>Agotado</span>}
                                </div>
                                <p className="mt-0.5 text-xs leading-snug text-[#98a1b3]">{info.description}</p>
                                {info.badges.length > 0 && (
                                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                                    {info.badges.map((b) => (
                                      <span key={b.label} className={DLG_CHIP}>
                                        <b.icon className="h-3 w-3" />
                                        {b.label}
                                      </span>
                                    ))}
                                  </div>
                                )}
                              </div>
                              {!typeOutOfStock && (
                                <div className="flex shrink-0 flex-col items-end tabular-nums">
                                  <span className="text-[10px] font-semibold uppercase tracking-wide text-[#647086]">Desde</span>
                                  <span className="font-display text-[17px] font-bold leading-tight" style={priceGlowStyle(serviceStyles.accent)}>
                                    {formatPrice(cheapestOfType)}
                                  </span>
                                  <span className="text-[10.5px] text-[#647086]">{bsPrice(cheapestOfType)}</span>
                                </div>
                              )}
                            </div>
                            {!typeOutOfStock && (
                              <ChevronRight className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#647086]" />
                            )}
                          </button>
                        );
                      })}
                    </motion.div>
                  )}

                  {planModalStep === 'variants' && (
                    <motion.div
                      key="variants"
                      initial={{ opacity: 0, x: 8 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0, x: -8 }}
                      transition={{ duration: 0.15 }}
                      className="flex flex-col gap-2.5 mt-4"
                    >
                      {variantsForActiveType.map((v) => {
                        const tierLabel = useTierAxis ? (v.tier_name || '') : (v.plan_type || v.name);
                        const info = getPlanDisplayInfo(v);
                        const price = getPrice(v.id, v.price);
                        const isRecommended = v.id === recommendedVariantForActiveType?.id;
                        const pickOutOfStock = isPickOutOfStock(v);
                        return (
                          <button
                            key={v.id}
                            type="button"
                            onClick={() => handlePickFromModal(v)}
                            disabled={pickOutOfStock}
                            className={`relative w-full min-w-0 rounded-[14px] border px-3.5 py-3 pr-10 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1a8cff] disabled:cursor-not-allowed disabled:opacity-55 ${
                              isRecommended ? '' : 'border-[#283042] bg-white/[0.02] hover:border-[#3a4560] hover:bg-white/[0.05] disabled:hover:border-[#283042] disabled:hover:bg-white/[0.02]'
                            }`}
                            style={isRecommended ? { borderColor: serviceStyles.accent, background: `${serviceStyles.accent}14` } : undefined}
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-display text-[15px] font-bold text-white">{tierLabel}</span>
                                  {pickOutOfStock && <span className={DLG_SOLD_OUT_CHIP}>Agotado</span>}
                                  {v.plan_badge && (
                                    <span className={`rounded-full border px-2 py-0.5 text-[9.5px] font-bold uppercase tracking-wide ${isRecommended ? 'border-amber-400/30 bg-amber-400/[0.12] text-amber-300' : 'border-emerald-400/30 bg-emerald-400/[0.12] text-emerald-300'}`}>
                                      {v.plan_badge}
                                    </span>
                                  )}
                                </div>
                                <p className="mt-0.5 text-xs leading-snug text-[#98a1b3]">{info.description}</p>
                                {(info.screens > 0 || info.quality) && (
                                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                                    {info.screens > 0 && (
                                      <span className={DLG_CHIP}>
                                        <Monitor className="h-3 w-3" />
                                        {info.screens} pantalla{info.screens > 1 ? 's' : ''}
                                      </span>
                                    )}
                                    {info.quality && (
                                      <span className={DLG_CHIP}>
                                        <Wifi className="h-3 w-3" />
                                        {info.quality}
                                      </span>
                                    )}
                                  </div>
                                )}
                              </div>
                              <div className="flex shrink-0 flex-col items-end tabular-nums">
                                <span className="font-display text-[17px] font-bold leading-tight" style={priceGlowStyle(serviceStyles.accent)}>
                                  {formatPrice(price)}
                                </span>
                                <span className="text-[10.5px] text-[#647086]">{bsPrice(price)}</span>
                              </div>
                            </div>
                            <span
                              className="absolute right-3 top-1/2 grid h-6 w-6 -translate-y-1/2 place-items-center rounded-full"
                              style={isRecommended ? { background: serviceStyles.accent } : undefined}
                            >
                              <ChevronRight className={`h-4 w-4 ${isRecommended ? 'text-[#04060b]' : 'text-[#647086]'}`} />
                            </span>
                          </button>
                        );
                      })}
                    </motion.div>
                  )}

                  {planModalStep === 'added' && justAdded && (
                    <motion.div
                      key="added"
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      className="mt-4"
                    >
                      <div className="flex flex-col items-center text-center py-1">
                        <motion.div
                          initial={{ scale: 0.3, opacity: 0 }}
                          animate={{ scale: 1, opacity: 1 }}
                          transition={{ type: 'spring', stiffness: 260, damping: 12 }}
                          className="mb-3 grid h-14 w-14 place-items-center rounded-full bg-emerald-400/[0.12]"
                        >
                          <CircleCheck className="h-8 w-8 text-emerald-300" />
                        </motion.div>
                        <p className="font-display text-lg font-bold text-white">Listo</p>
                        <p className="mt-1 max-w-[260px] text-[13px] text-[#98a1b3]">
                          Lo tendrás en tu panel 20-30 min después de verificar el pago.
                        </p>
                      </div>

                      <div className={`mt-4 flex items-center gap-3 ${DLG_CARD}`}>
                        <div
                          className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-[10px] border border-[#283042] p-1"
                          style={{ background: 'rgba(0,0,0,0.35)' }}
                        >
                          <img src={product.image} alt="" className="h-full w-full object-contain" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-semibold text-white">
                            {(product.group_name || product.name)} · {justAdded.accountType}
                          </p>
                          <p className="truncate text-xs text-[#98a1b3]">{justAdded.variantLabel}</p>
                        </div>
                        <span className="shrink-0 font-display text-sm font-bold tabular-nums text-white">{formatPrice(justAdded.price)}</span>
                      </div>

                      <div className="mt-2 flex items-center justify-between gap-3 rounded-[14px] border border-[#1a8cff]/25 bg-[#1a8cff]/[0.07] px-3.5 py-3">
                        <div className="flex min-w-0 items-center gap-2 text-[13px] text-[#c9d6ea]">
                          <ShoppingCart className="h-4 w-4 shrink-0 text-[#5aaeff]" />
                          <span className="truncate">{items.length} servicio{items.length !== 1 ? 's' : ''} en el carrito</span>
                        </div>
                        <span className="shrink-0 font-display font-bold tabular-nums text-white">{formatPrice(subtotal)}</span>
                      </div>

                      <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row">
                        <button
                          type="button"
                          onClick={() => setPlanModalOpen(false)}
                          className={DLG_BTN_SECONDARY}
                        >
                          Seguir comprando
                        </button>
                        <button
                          type="button"
                          onClick={() => { setPlanModalOpen(false); navigate('/cart'); }}
                          className={DLG_BTN_PRIMARY}
                        >
                          Ir al carrito
                          <ArrowRight className="h-4 w-4" />
                        </button>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>

                {planModalStep !== 'added' && (
                  <div className={`mt-4 border-t border-[#1c2230] pt-3 ${DLG_SMALL_PRINT}`}>
                    <Clock className="h-3.5 w-3.5 shrink-0" />
                    Pago verificado a mano · entrega 20-30 min
                  </div>
                )}
              </div>
            </DialogContent>
          </Dialog>
        )}

        <button
          onClick={allHaveAccountType ? handleOpenPlanModal : handleAdd}
          disabled={cardFullyOutOfStock}
          className={`mt-auto w-full flex h-10 min-[481px]:h-11 items-center justify-center gap-1.5 rounded-xl border px-3.5 text-xs min-[481px]:text-[13px] font-semibold transition-all duration-300 will-change-transform active:scale-95 disabled:cursor-not-allowed disabled:opacity-50 ${
            cardFullyOutOfStock
              ? 'border-[rgba(148,163,184,0.25)] bg-[rgba(100,116,139,0.15)] text-[#cbd5e1]'
              // Colores por variables CSS (no inline) para que el hover pueda
              // pintar el botón con el color del servicio.
              : 'border-[color:var(--btn-border)] bg-[rgba(4,6,11,0.55)] text-white hover:border-[color:var(--btn-fill)] hover:bg-[var(--btn-fill)] hover:text-[#04060b]'
          }`}
          style={{
            ['--btn-border' as string]: serviceStyles.border,
            ['--btn-fill' as string]: serviceStyles.accent,
            backdropFilter: 'blur(4px)',
          }}
        >
          <ShoppingCart className="w-4 h-4" />
          <span className="hidden min-[481px]:inline">
            {cardFullyOutOfStock ? 'Agotado' : (allHaveAccountType ? 'Ver planes disponibles' : 'Añadir al carrito')}
          </span>
          <span className="min-[481px]:hidden">
            {cardFullyOutOfStock ? 'Agotado' : (allHaveAccountType ? 'Ver planes' : 'Añadir')}
          </span>
        </button>

        <Dialog
          open={ownershipModalOpen}
          onOpenChange={(open) => {
            setOwnershipModalOpen(open);
            if (!open) setPendingVariant(null);
          }}
        >
          <DialogContent className="sm:max-w-md">
            <DialogHeader className="flex-row items-start gap-3 space-y-0">
              <div className={`${DLG_ICON_TILE} bg-[#1a8cff]/[0.12] text-[#5aaeff]`}>
                <RefreshCw className="h-5 w-5" />
              </div>
              <div className="min-w-0 space-y-1">
                <DialogTitle>Ya tienes este servicio activo</DialogTitle>
                <DialogDescription>
                  Tienes un perfil activo de <strong className="font-semibold text-white">{serviceName}</strong>. ¿Quieres renovarlo o comprar uno nuevo?
                </DialogDescription>
              </div>
            </DialogHeader>

            <DialogFooter className="mt-1">
              <button
                type="button"
                onClick={handleChooseNewPurchase}
                disabled={renewLoading}
                className={DLG_BTN_SECONDARY}
              >
                Compra nueva
              </button>
              <button
                type="button"
                onClick={handleChooseRenew}
                disabled={renewLoading}
                className={DLG_BTN_PRIMARY}
              >
                {renewLoading ? 'Renovando...' : 'Renovar perfil existente'}
              </button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader className="flex-row items-start gap-3 space-y-0">
              <div className={`${DLG_ICON_TILE} bg-amber-400/[0.12] text-amber-300`}>
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div className="min-w-0 space-y-1">
                <DialogTitle>Confirma tu compra</DialogTitle>
                <DialogDescription>Revisa la duración antes de continuar.</DialogDescription>
              </div>
            </DialogHeader>

            <div className="flex flex-col gap-2.5">
              <div className={`flex items-center gap-3 ${DLG_CARD}`}>
                <div
                  className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-[10px] border p-1.5"
                  style={{ background: 'rgba(0,0,0,0.35)', borderColor: serviceStyles.border }}
                >
                  <img src={selected.image} alt="" className="h-full w-full object-contain" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold text-white">{selected.name}</div>
                  <div className="truncate text-xs tabular-nums text-[#98a1b3]">
                    {formatPrice(getPrice(selected.id, selected.price))} - {bsPrice(getPrice(selected.id, selected.price))}
                  </div>
                </div>
                <span className="shrink-0 rounded-full border border-amber-400/30 bg-amber-400/[0.12] px-2.5 py-0.5 text-xs font-semibold uppercase tabular-nums text-amber-300">
                  {getDurationDaysFromLabel(selected.plan_type)} días
                </span>
              </div>

              <div className={DLG_WARN}>
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                <span>
                  Estás comprando {selected.name} por {getDurationDaysFromLabel(selected.plan_type)} días de servicio, no por 1 mes completo. ¿Estás de acuerdo?
                </span>
              </div>
            </div>

            <DialogFooter className="mt-1">
              <button type="button" onClick={() => { setConfirmOpen(false); setTutorialOpen(true); }} className={DLG_BTN_SECONDARY}>No, cambiar duración</button>
              <button type="button" onClick={handleConfirmContinue} className={DLG_BTN_PRIMARY}>Sí, continuar</button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <Dialog open={tutorialOpen} onOpenChange={setTutorialOpen}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Cómo cambiar la duración</DialogTitle>
              <DialogDescription>Sigue estos 3 pasos rápidos.</DialogDescription>
            </DialogHeader>

            <ol className="flex flex-col gap-3.5 text-sm">
              <li className="flex gap-3">
                <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-[#1a8cff]/[0.14] text-xs font-bold text-[#5aaeff]">1</span>
                <div className="min-w-0 flex-1">
                  <div className="mb-2 font-semibold text-white">Busca el selector en la tarjeta</div>
                  <div className="flex items-center justify-between gap-2 rounded-[12px] border border-[#283042] bg-[#0f131b] px-3 py-2.5 text-white">
                    <span className="truncate tabular-nums">15 días — {formatPrice(getPrice(selected.id, selected.price))}</span>
                    <ChevronDown className="h-4 w-4 shrink-0 text-[#98a1b3]" />
                  </div>
                </div>
              </li>

              <li className="flex gap-3">
                <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-[#1a8cff]/[0.14] text-xs font-bold text-[#5aaeff]">2</span>
                <div className="min-w-0 flex-1">
                  <div className="mb-2 font-semibold text-white">Selecciona 1 Mes</div>
                  <div className="flex flex-col gap-1.5 rounded-[12px] border border-[#283042] bg-[#0f131b] p-2">
                    <div className="truncate px-1.5 py-1 text-[13px] tabular-nums text-[#98a1b3]">15 días — {formatPrice(getPrice(selected.id, selected.price))}</div>
                    <div className="flex items-center justify-between gap-2 rounded-[9px] bg-[#2563eb] px-2.5 py-1.5 font-medium text-white">
                      <span className="truncate tabular-nums">1 Mes — {formatPrice(getPrice(monthlyVariant?.id ?? selected.id, monthlyVariant?.price ?? selected.price))}</span>
                      <CircleCheck className="h-4 w-4 shrink-0" />
                    </div>
                  </div>
                </div>
              </li>

              <li className="flex gap-3">
                <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-[#1a8cff]/[0.14] text-xs font-bold text-[#5aaeff]">3</span>
                <div className="min-w-0 flex-1">
                  <div className="mb-2 font-semibold text-white">Añade al carrito</div>
                  <button type="button" tabIndex={-1} className="pointer-events-none flex h-10 w-full items-center justify-center gap-2 rounded-[12px] bg-emerald-600 font-semibold text-white">
                    <ShoppingCart className="h-4 w-4" />
                    Añadir al carrito
                  </button>
                </div>
              </li>
            </ol>

            <DialogFooter className="mt-1">
              <button type="button" onClick={() => setTutorialOpen(false)} className={DLG_BTN_PRIMARY}>Entendido</button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <Dialog open={!!emailPromptVariant} onOpenChange={(open) => { if (!open) handleCancelEmailPrompt(); }}>
          <DialogContent className="sm:max-w-md">
            {(() => {
              const needsPassword = emailPromptVariant ? variantNeedsPassword(emailPromptVariant) : false;
              const comboRequiredServices = emailPromptVariant
                ? comboEmailRequirementsByVariantId[emailPromptVariant.id] ?? []
                : [];
              const dataLabel = needsPassword ? 'correo y contraseña' : 'correo';

              const logoTile = emailPromptVariant?.image ? (
                <div
                  className={DLG_LOGO_TILE}
                  style={{ background: 'rgba(0,0,0,0.35)', borderColor: `${emailPromptAccent}55` }}
                >
                  <img src={emailPromptVariant.image} alt="" className="h-full w-full object-contain" />
                </div>
              ) : null;

              const productRow = emailPromptVariant && (
                <div className={`flex items-center justify-between gap-3 ${DLG_CARD}`}>
                  <span className="min-w-0 truncate text-[13px] text-[#98a1b3]">{emailPromptVariant.name}</span>
                  <span className="shrink-0 font-display text-sm font-bold tabular-nums text-white">
                    {formatPrice(getPrice(emailPromptVariant.id, emailPromptVariant.price))}
                  </span>
                </div>
              );

              const warning = (
                <div className={DLG_WARN}>
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                  <span>Verifica bien tu {dataLabel}: la cuenta se configura directo con estos datos y no se puede revertir.</span>
                </div>
              );

              const deliveryNote = (
                <div className={DLG_SMALL_PRINT}>
                  <Clock className="h-3.5 w-3.5 shrink-0" />
                  Entrega manual verificada · 20-30 min
                </div>
              );

              if (emailPromptStep === 'confirm') {
                return (
                  <>
                    <DialogHeader className="flex-row items-start gap-3 space-y-0">
                      {logoTile}
                      <div className="min-w-0 space-y-1">
                        <DialogTitle>Confirma tus datos</DialogTitle>
                        <DialogDescription>
                          Revisa que estén bien escritos: no se pueden corregir después de agregarlo.
                        </DialogDescription>
                      </div>
                    </DialogHeader>

                    <div className="flex min-w-0 flex-col gap-2.5">
                      <div className={`flex flex-col gap-2.5 ${DLG_CARD}`}>
                        <div className="flex items-start justify-between gap-3">
                          <span className="shrink-0 pt-px text-xs text-[#647086]">Correo</span>
                          <span className="min-w-0 break-all text-right text-sm font-medium text-white">{emailPromptInput.trim()}</span>
                        </div>
                        {needsPassword && (
                          <div className="flex items-center justify-between gap-3 border-t border-[#1c2230] pt-2.5">
                            <span className="shrink-0 text-xs text-[#647086]">Contraseña</span>
                            <div className="flex min-w-0 items-center gap-1">
                              <span className="min-w-0 break-all text-right text-sm font-medium text-white">
                                {passwordPromptVisible ? passwordPromptInput.trim() : '•'.repeat(Math.max(passwordPromptInput.trim().length, 6))}
                              </span>
                              <button
                                type="button"
                                onClick={() => setPasswordPromptVisible((v) => !v)}
                                className="grid h-7 w-7 shrink-0 place-items-center rounded-[8px] text-[#98a1b3] transition-colors hover:bg-white/[0.06] hover:text-white"
                                aria-label={passwordPromptVisible ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                              >
                                {passwordPromptVisible ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                              </button>
                            </div>
                          </div>
                        )}
                      </div>

                      {warning}
                      {productRow}
                    </div>

                    <DialogFooter className="mt-1">
                      <button type="button" onClick={handleEditEmailPrompt} className={DLG_BTN_SECONDARY}>
                        <Pencil className="h-3.5 w-3.5" /> Editar
                      </button>
                      <button
                        type="button"
                        onClick={handleConfirmEmailPrompt}
                        className={DLG_BTN_ACCENT}
                        style={{ background: emailPromptAccent }}
                      >
                        Confirmar y agregar
                      </button>
                    </DialogFooter>

                    {deliveryNote}
                  </>
                );
              }

              return (
                <>
                  <DialogHeader className="flex-row items-start gap-3 space-y-0">
                    {logoTile}
                    <div className="min-w-0 space-y-1">
                      <DialogTitle>
                        {needsPassword ? '¿Qué correo y contraseña vas a usar?' : '¿Qué correo vas a usar?'}
                      </DialogTitle>
                      <DialogDescription>
                        {((emailPromptVariant?.category as string) === 'Combos' && comboRequiredServices.length > 0
                          ? `${comboRequiredServices.join(' y ')} necesita tu ${dataLabel} para configurarlo dentro de este combo`
                          : `${emailPromptVariant?.name ?? 'Este producto'} necesita tu ${dataLabel} para configurarlo`)}
                        : se registra a tu nombre o se envía una invitación a esa dirección.
                      </DialogDescription>
                    </div>
                  </DialogHeader>

                  <div className="flex min-w-0 flex-col gap-3">
                    <div>
                      <Label htmlFor="account-email-prompt" className={DLG_LABEL}>
                        Correo electrónico
                      </Label>
                      <Input
                        id="account-email-prompt"
                        type="email"
                        autoFocus
                        value={emailPromptInput}
                        onChange={(e) => setEmailPromptInput(e.target.value)}
                        onKeyDown={(e) => { if (e.key === 'Enter') handleContinueEmailPrompt(); }}
                        placeholder="tucorreo@ejemplo.com"
                        className={DLG_INPUT}
                      />
                    </div>

                    {needsPassword && (
                      <div>
                        <Label htmlFor="account-password-prompt" className={DLG_LABEL}>
                          Contraseña
                        </Label>
                        <div className="relative">
                          <Input
                            id="account-password-prompt"
                            type={passwordPromptVisible ? 'text' : 'password'}
                            value={passwordPromptInput}
                            onChange={(e) => setPasswordPromptInput(e.target.value)}
                            onKeyDown={(e) => { if (e.key === 'Enter') handleContinueEmailPrompt(); }}
                            placeholder="Tu contraseña"
                            className={`${DLG_INPUT} pr-11`}
                          />
                          <button
                            type="button"
                            onClick={() => setPasswordPromptVisible((v) => !v)}
                            className="absolute right-1.5 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-[9px] text-[#98a1b3] transition-colors hover:bg-white/[0.06] hover:text-white"
                            aria-label={passwordPromptVisible ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                          >
                            {passwordPromptVisible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                          </button>
                        </div>
                        <p className="mt-1.5 flex items-center gap-1.5 text-xs text-[#647086]">
                          <Lock className="h-3 w-3 shrink-0" />
                          Se guarda cifrada, nunca en texto plano.
                        </p>
                      </div>
                    )}

                    {warning}
                    {productRow}
                  </div>

                  <DialogFooter className="mt-1">
                    <button type="button" onClick={handleCancelEmailPrompt} className={DLG_BTN_SECONDARY}>
                      Cancelar
                    </button>
                    <button
                      type="button"
                      onClick={handleContinueEmailPrompt}
                      className={DLG_BTN_ACCENT}
                      style={{ background: emailPromptAccent }}
                    >
                      Continuar
                    </button>
                  </DialogFooter>

                  {deliveryNote}
                </>
              );
            })()}
          </DialogContent>
        </Dialog>

        <Dialog open={!!renewalConsentVariant} onOpenChange={(open) => { if (!open) handleCancelRenewalConsent(); }}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader className="flex-row items-start gap-3 space-y-0">
              <div className={`${DLG_ICON_TILE} bg-amber-400/[0.12] text-amber-300`}>
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div className="min-w-0 space-y-1">
                <DialogTitle>Este servicio no se puede renovar</DialogTitle>
                <DialogDescription>
                  <strong className="font-semibold text-white">{renewalConsentVariant?.name}</strong> se garantiza solo durante el
                  tiempo que contrates. Cuando termine la suscripción, no podrá renovarse.
                </DialogDescription>
              </div>
            </DialogHeader>

            <label
              className={`flex w-full cursor-pointer items-start gap-3 rounded-[12px] border px-3.5 py-3 transition-colors ${
                renewalConsentChecked
                  ? 'border-amber-400/40 bg-amber-400/[0.08]'
                  : 'border-[#283042] bg-white/[0.02] hover:bg-white/[0.04]'
              }`}
            >
              <input
                type="checkbox"
                checked={renewalConsentChecked}
                onChange={(e) => setRenewalConsentChecked(e.target.checked)}
                className="mt-px h-[18px] w-[18px] shrink-0 cursor-pointer rounded accent-amber-400"
              />
              <span className="text-[13px] leading-snug text-white/90">
                Entiendo y acepto que este servicio no se puede renovar al terminar el período contratado.
              </span>
            </label>

            <DialogFooter className="mt-1">
              <button
                type="button"
                onClick={handleCancelRenewalConsent}
                className={DLG_BTN_SECONDARY}
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmRenewalConsent}
                disabled={!renewalConsentChecked}
                className={DLG_BTN_PRIMARY}
              >
                Continuar con la compra
              </button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Oferta de complemento: "si llevás X, añadí Y con % off" */}
        <Dialog open={!!bundleOffer} onOpenChange={(open) => { if (!open) setBundleOffer(null); }}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader className="flex-row items-start gap-3 space-y-0">
              <div className={`${DLG_ICON_TILE} bg-emerald-400/[0.12] text-emerald-300`}>
                <Gift className="h-5 w-5" />
              </div>
              <div className="min-w-0 space-y-1">
                <DialogTitle>
                  {bundleOffer
                    ? formatOfferHeadline(
                        bundleOffer.promo.headline || 'Oferta especial para tu compra',
                        getBundleDiscountPercentage(bundleOffer.promo, isReseller),
                      )
                    : 'Oferta especial para tu compra'}
                </DialogTitle>
                {bundleOffer && (
                  <DialogDescription>
                    Añádelo ahora con <span className="font-semibold text-emerald-300">{getBundleDiscountPercentage(bundleOffer.promo, isReseller)}% de descuento</span>.
                    Válido una sola vez en esta compra.
                  </DialogDescription>
                )}
              </div>
            </DialogHeader>

            {bundleOffer && (
              <>
                <div className={`flex items-center gap-3 ${DLG_CARD}`}>
                  {bundleOffer.service.image_url && (
                    <img
                      src={bundleOffer.service.image_url}
                      alt={bundleOffer.service.name}
                      loading="lazy"
                      className="h-11 w-11 shrink-0 rounded-[10px] border border-[#283042] bg-black/35 object-contain p-1"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-white">{bundleOffer.service.name}</p>
                    <p className="mt-0.5 flex flex-wrap items-baseline gap-x-2 text-sm tabular-nums">
                      <span className="text-[13px] text-[#647086] line-through">{formatPrice(bundleBasePrice(bundleOffer.service))}</span>
                      <span className="font-display font-bold text-emerald-300">
                        {formatPrice(applyBundleDiscount(bundleBasePrice(bundleOffer.service), getBundleDiscountPercentage(bundleOffer.promo, isReseller)))}
                      </span>
                    </p>
                  </div>
                </div>

                <DialogFooter className="mt-1">
                  <button
                    type="button"
                    onClick={() => setBundleOffer(null)}
                    className={DLG_BTN_SECONDARY}
                  >
                    No, gracias
                  </button>
                  <button
                    type="button"
                    onClick={handleAcceptBundleOffer}
                    disabled={bundleAdding}
                    className={DLG_BTN_PRIMARY}
                  >
                    {bundleAdding ? 'Añadiendo...' : 'Añadir con descuento'}
                  </button>
                </DialogFooter>
              </>
            )}
          </DialogContent>
        </Dialog>

        <ImmediateStockLimitModal
          serviceName={blockedStock?.serviceName ?? null}
          alreadyInCart={blockedStock?.alreadyInCart ?? false}
          onClose={closeStockLimitModal}
        />
      </div>
    </motion.div>
  );
};

export default ProductCard;
