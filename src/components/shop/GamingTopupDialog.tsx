import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertTriangle, ArrowRight, Check, ChevronLeft, ChevronRight, CircleCheck, Clock, Gamepad2, MessageCircle, ShoppingCart } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useCart } from '@/hooks/useCart';
import { useCurrency } from '@/context/CurrencyContext';
import useResellerGamingPrice from '@/hooks/useResellerGamingPrice';
import { getGamingGroupStyles, priceGlowStyle } from '@/lib/serviceStyles';
import { formatUsdPrice as formatPrice } from '@/lib/priceFormat';
import { toast } from 'sonner';
import { blockedByMaintenance } from '@/store/cartStore';
import type { GamingProduct } from '@/hooks/useGamingProducts';
import type { GamingGroup } from './GamingTopupGrid';

type ModalStep = 'packages' | 'details' | 'added';

const BTN_BASE =
  'inline-flex h-11 w-full items-center justify-center gap-1.5 rounded-[12px] px-4 text-[14px] font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1a8cff] disabled:cursor-not-allowed disabled:opacity-40 sm:flex-1';
const LABEL_CLASS = 'mb-1.5 block text-[12.5px] font-medium text-[#98a1b3]';
const INPUT_CLASS =
  'h-11 rounded-[12px] border border-[#283042] bg-white/[0.03] px-3.5 text-[14px] text-white placeholder:text-[#647086] focus:border-[#1a8cff] focus:outline-none focus:ring-[3px] focus:ring-[#1a8cff]/15 focus-visible:ring-[3px] focus-visible:ring-[#1a8cff]/15 focus-visible:ring-offset-0 md:text-[14px]';

interface GamingTopupDialogProps {
  group: GamingGroup | null;
  onOpenChange: (open: boolean) => void;
}

const GamingTopupDialog = ({ group, onOpenChange }: GamingTopupDialogProps) => {
  const navigate = useNavigate();
  const { addItem, items, subtotal } = useCart();
  const { convertToVES, formatMoney } = useCurrency();
  const { getPrice, loading: resellerPriceLoading } = useResellerGamingPrice();

  const [step, setStep] = useState<ModalStep>('packages');
  const [selected, setSelected] = useState<GamingProduct | null>(null);
  const [playerId, setPlayerId] = useState('');
  const [serverId, setServerId] = useState('');
  const [email, setEmail] = useState('');
  const [justAdded, setJustAdded] = useState<{ packageName: string; price: number } | null>(null);

  // Mantenimiento: las recargas son compras nuevas; se cierra apenas se abre.
  useEffect(() => {
    if (group && blockedByMaintenance()) onOpenChange(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [group]);

  useEffect(() => {
    if (group) {
      setStep('packages');
      setSelected(null);
      setPlayerId('');
      setServerId('');
      setEmail('');
      setJustAdded(null);
    }
  }, [group]);

  if (!group) return null;

  const serviceStyles = getGamingGroupStyles(group.gameName, group.items);
  const bsPrice = (usd: number) => formatMoney(convertToVES(usd), 'VES');
  const logoItem = group.items.find((i) => i.image_url);
  const logoScale = (logoItem?.image_scale ?? 100) / 100;

  const handleClose = (open: boolean) => {
    onOpenChange(open);
  };

  const handleSelectPackage = (item: GamingProduct) => {
    setSelected(item);
    setStep('details');
  };

  const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  const handleConfirm = () => {
    if (!selected) return;
    // Mientras no estén cargados los precios de reseller, getPrice() todavía
    // devuelve el precio de cliente normal: agregar acá dejaría el carrito
    // con un precio que el servidor luego rechaza al crear el pedido.
    if (resellerPriceLoading) {
      toast.info('Cargando tus precios, intenta de nuevo en un segundo.');
      return;
    }
    const trimmedPlayerId = playerId.trim();
    const trimmedServerId = serverId.trim();
    const trimmedEmail = email.trim();

    if (selected.requires_player_id && !trimmedPlayerId) {
      toast.error(`Ingresa tu ${selected.player_id_label}`);
      return;
    }
    if (selected.requires_server_id && !trimmedServerId) {
      toast.error(`Ingresa tu ${selected.server_id_label}`);
      return;
    }
    if (selected.requires_email && !EMAIL_REGEX.test(trimmedEmail)) {
      toast.error('Ingresa un correo electrónico válido');
      return;
    }

    const price = getPrice(selected.id, selected.price);

    addItem({
      id: selected.id,
      name: `${group.gameName} - ${selected.package_name}`,
      description: selected.package_name,
      price,
      category: 'gaming_topup',
      image: selected.image_url || '/placeholder.svg',
      badge: selected.badge || undefined,
      product_type: 'gaming_topup',
      gaming_product_id: selected.id,
      gaming_category: selected.category,
      player_id: selected.requires_player_id ? trimmedPlayerId : undefined,
      server_id: selected.requires_server_id ? trimmedServerId : undefined,
      email: selected.requires_email ? trimmedEmail : undefined,
      cart_key: `${selected.id}:${trimmedPlayerId}:${trimmedServerId}:${trimmedEmail}`,
    });

    setJustAdded({ packageName: selected.package_name, price });
    setStep('added');
  };

  const STEPS: { key: ModalStep; label: string }[] = [
    { key: 'packages', label: 'RECARGA' },
    { key: 'details', label: 'DATOS' },
    { key: 'added', label: 'CONFIRMAR' },
  ];
  const currentIndex = STEPS.findIndex((s) => s.key === step);

  return (
    <Dialog open={!!group} onOpenChange={handleClose}>
      <DialogContent className="gap-0 sm:max-w-md">
        <div className="min-w-0">
          <div className="flex min-w-0 items-center gap-3 pr-8">
            {step === 'details' && (
              <button
                type="button"
                onClick={() => { setStep('packages'); setSelected(null); }}
                aria-label="Volver"
                className="-ml-1 grid h-8 w-8 shrink-0 place-items-center rounded-[10px] text-[#98a1b3] transition-colors hover:bg-white/[0.06] hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1a8cff]"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
            )}
            <div
              className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-[12px] border p-1.5"
              style={{ background: 'rgba(0,0,0,0.35)', borderColor: serviceStyles.border }}
            >
              {logoItem?.image_url ? (
                <img
                  src={logoItem.image_url}
                  alt=""
                  className="h-full w-full object-contain"
                  style={{ transform: `scale(${logoScale})` }}
                />
              ) : (
                <Gamepad2 className="h-5 w-5" style={{ color: serviceStyles.accent }} />
              )}
            </div>
            <div className="min-w-0">
              <DialogTitle className="truncate">
                {step === 'added' ? 'Añadido al carrito' : group.gameName}
              </DialogTitle>
              <DialogDescription className="truncate">
                {step === 'added'
                  ? 'Puedes seguir comprando o pagar ya'
                  : step === 'details'
                    ? `${selected?.package_name} · ingresa tus datos`
                    : 'Elige tu recarga'}
              </DialogDescription>
            </div>
          </div>

          {step !== 'added' && (
            <ol className="mt-4 flex min-w-0 items-center gap-1.5" aria-label="Pasos">
              {STEPS.map((s, i) => {
                const isDone = i < currentIndex;
                const isCurrent = i === currentIndex;
                return (
                  <li key={s.key} className="flex shrink-0 items-center gap-1.5" aria-current={isCurrent ? 'step' : undefined}>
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
                      className={`text-[10.5px] font-bold uppercase tracking-[0.08em] ${
                        isCurrent ? 'text-white' : isDone ? 'text-[#98a1b3]' : 'text-[#647086]'
                      }`}
                    >
                      {s.label}
                    </span>
                    {i < STEPS.length - 1 && <span className="h-px w-3 shrink-0 bg-[#283042] sm:w-5" />}
                  </li>
                );
              })}
            </ol>
          )}
        </div>

        <div className="mt-4 min-w-0">
          <AnimatePresence mode="wait">
            {step === 'packages' && (
              <motion.div
                key="packages"
                initial={{ opacity: 0, x: -8 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 8 }}
                transition={{ duration: 0.15 }}
                className="flex flex-col gap-2"
              >
                {group.items.map((item) => {
                  const price = getPrice(item.id, item.price);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleSelectPackage(item)}
                      className="relative w-full min-w-0 rounded-[14px] border border-[#283042] bg-white/[0.02] px-3.5 py-3 pr-9 text-left transition-colors hover:border-[#3a4560] hover:bg-white/[0.05] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1a8cff]"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="truncate font-display text-[14px] font-bold text-white">{item.package_name}</span>
                          {item.badge && (
                            <span className="shrink-0 rounded-full border border-emerald-400/30 bg-emerald-400/[0.12] px-2 py-0.5 text-[9.5px] font-bold uppercase tracking-wide text-emerald-300">
                              {item.badge}
                            </span>
                          )}
                        </div>
                        <div className="flex shrink-0 flex-col items-end tabular-nums">
                          <span className="font-display text-[15px] font-bold leading-tight" style={priceGlowStyle(serviceStyles.accent)}>
                            {formatPrice(price)}
                          </span>
                          <span className="text-[10.5px] text-[#647086]">{bsPrice(price)}</span>
                        </div>
                      </div>
                      <ChevronRight className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#647086]" />
                    </button>
                  );
                })}
              </motion.div>
            )}

            {step === 'details' && selected && (
              <motion.div
                key="details"
                initial={{ opacity: 0, x: 8 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -8 }}
                transition={{ duration: 0.15 }}
                className="flex flex-col gap-3"
              >
                {selected.requires_player_id && (
                  <div>
                    <Label htmlFor="gaming-player-id" className={LABEL_CLASS}>
                      {selected.player_id_label}
                    </Label>
                    <Input
                      id="gaming-player-id"
                      value={playerId}
                      onChange={(e) => setPlayerId(e.target.value)}
                      placeholder={`Tu ${selected.player_id_label}`}
                      autoFocus
                      className={INPUT_CLASS}
                    />
                  </div>
                )}

                {selected.requires_server_id && (
                  <div>
                    <Label htmlFor="gaming-server-id" className={LABEL_CLASS}>
                      {selected.server_id_label}
                    </Label>
                    <Input
                      id="gaming-server-id"
                      value={serverId}
                      onChange={(e) => setServerId(e.target.value)}
                      placeholder="Ej. 2001"
                      autoFocus={!selected.requires_player_id}
                      className={INPUT_CLASS}
                    />
                  </div>
                )}

                {selected.requires_email ? (
                  <div>
                    <Label htmlFor="gaming-email" className={LABEL_CLASS}>
                      Correo electrónico
                    </Label>
                    <Input
                      id="gaming-email"
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="tucorreo@ejemplo.com"
                      autoFocus={!selected.requires_player_id && !selected.requires_server_id}
                      className={INPUT_CLASS}
                    />
                  </div>
                ) : selected.category === 'gift_card' && (
                  <div className="flex items-start gap-2 rounded-[12px] border border-emerald-400/30 bg-emerald-400/[0.07] px-3 py-2.5 text-[13px] leading-snug text-emerald-200">
                    <MessageCircle className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" />
                    <span>Recibirás los datos de tu gift card por WhatsApp apenas la entreguemos, no hace falta que dejes tu correo.</span>
                  </div>
                )}

                <div className="flex items-start gap-2 rounded-[12px] border border-amber-400/30 bg-amber-400/[0.07] px-3 py-2.5 text-[13px] leading-snug text-amber-200">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                  <span>
                    {!selected.requires_email && selected.category === 'gift_card'
                      ? 'Verifica que tu WhatsApp esté actualizado en tu perfil: ahí recibirás los datos de tu gift card.'
                      : 'Verifica bien tus datos: la recarga se entrega directo a esa cuenta y no se puede revertir.'}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-3 rounded-[14px] border border-[#283042] bg-white/[0.02] px-3.5 py-3">
                  <span className="min-w-0 truncate text-[13px] text-[#98a1b3]">{selected.package_name}</span>
                  <span className="shrink-0 font-display text-sm font-bold tabular-nums text-white">{formatPrice(getPrice(selected.id, selected.price))}</span>
                </div>

                <button
                  type="button"
                  onClick={handleConfirm}
                  disabled={resellerPriceLoading}
                  className={`mt-1 ${BTN_BASE} sm:flex-none text-white hover:brightness-110 disabled:hover:brightness-100`}
                  style={{ background: serviceStyles.accent }}
                >
                  {resellerPriceLoading ? 'Cargando precios...' : 'Añadir al carrito'}
                </button>
              </motion.div>
            )}

            {step === 'added' && justAdded && (
              <motion.div key="added" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
                <div className="flex flex-col items-center py-1 text-center">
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
                    Tu recarga se procesa 20-30 min después de verificar el pago.
                  </p>
                </div>

                <div className="mt-4 flex items-center gap-3 rounded-[14px] border border-[#283042] bg-white/[0.02] px-3.5 py-3">
                  <div
                    className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-[10px] border border-[#283042] p-1"
                    style={{ background: 'rgba(0,0,0,0.35)' }}
                  >
                    {logoItem?.image_url ? (
                      <img
                        src={logoItem.image_url}
                        alt=""
                        className="h-full w-full object-contain"
                        style={{ transform: `scale(${logoScale})` }}
                      />
                    ) : (
                      <Gamepad2 className="h-4 w-4" style={{ color: serviceStyles.accent }} />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-white">{group.gameName} · {justAdded.packageName}</p>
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
                    onClick={() => handleClose(false)}
                    className={`${BTN_BASE} border border-[#283042] bg-white/[0.03] text-white hover:bg-white/[0.07]`}
                  >
                    Seguir comprando
                  </button>
                  <button
                    type="button"
                    onClick={() => { handleClose(false); navigate('/cart'); }}
                    className={`${BTN_BASE} bg-[#2563eb] text-white hover:bg-[#1d4ed8]`}
                  >
                    Ir al carrito
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {step !== 'added' && (
            <div className="mt-4 flex items-center justify-center gap-1.5 border-t border-[#1c2230] pt-3 text-xs text-[#647086]">
              <Clock className="h-3.5 w-3.5 shrink-0" />
              Entrega manual verificada · 20-30 min
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default GamingTopupDialog;
