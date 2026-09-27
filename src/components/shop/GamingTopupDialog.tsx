import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronLeft, ChevronRight, CircleCheck, Gamepad2, ShoppingCart, ArrowRight } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogClose,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useCart } from '@/hooks/useCart';
import { useCurrency } from '@/context/CurrencyContext';
import useResellerGamingPrice from '@/hooks/useResellerGamingPrice';
import { getGamingGroupStyles, priceGlowStyle } from '@/lib/serviceStyles';
import { formatUsdPrice as formatPrice } from '@/lib/priceFormat';
import { toast } from 'sonner';
import type { GamingProduct } from '@/hooks/useGamingProducts';
import type { GamingGroup } from './GamingTopupGrid';

type ModalStep = 'packages' | 'details' | 'added';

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
      <DialogContent className="border-0 sm:rounded-2xl max-w-sm p-0 overflow-hidden gap-0 flex flex-col max-h-[85vh]" style={{ background: '#0d0d0f', color: '#fff' }}>
        <div
          className="h-[3px] w-full shrink-0"
          style={{ background: `linear-gradient(90deg, transparent, ${serviceStyles.accent}, transparent)` }}
        />

        <div className="px-5 pt-5 pb-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            {step === 'details' && (
              <button
                type="button"
                onClick={() => { setStep('packages'); setSelected(null); }}
                className="text-white/40 hover:text-white transition-colors shrink-0"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
            )}
            <div
              className="w-10 h-10 rounded-lg flex items-center justify-center shrink-0 overflow-hidden border p-1.5"
              style={{ background: 'rgba(0,0,0,0.35)', borderColor: serviceStyles.border }}
            >
              {logoItem?.image_url ? (
                <img
                  src={logoItem.image_url}
                  alt=""
                  className="w-full h-full object-contain"
                  style={{ transform: `scale(${logoScale})` }}
                />
              ) : (
                <Gamepad2 className="w-5 h-5" style={{ color: serviceStyles.accent }} />
              )}
            </div>
            <div className="min-w-0">
              <DialogTitle className="font-display font-bold text-white text-base leading-tight truncate">
                {step === 'added' ? 'Añadido al carrito' : group.gameName}
              </DialogTitle>
              <DialogDescription className="text-xs text-white/50 truncate">
                {step === 'added'
                  ? 'Puedes seguir comprando o pagar ya'
                  : step === 'details'
                    ? `${selected?.package_name} · ingresa tus datos`
                    : 'Elige tu recarga'}
              </DialogDescription>
            </div>
          </div>

          {step !== 'added' && (
            <div className="flex items-center flex-wrap gap-1 mt-3 text-[10px] font-bold uppercase tracking-wider">
              {STEPS.map((s, i) => {
                const color = i < currentIndex ? '#fff' : i === currentIndex ? serviceStyles.accent : 'rgba(255,255,255,0.35)';
                return (
                  <span key={s.key} className="flex items-center gap-1">
                    <span style={{ color }}>{s.label}</span>
                    {i < STEPS.length - 1 && <span className="text-white/20 font-normal">›</span>}
                  </span>
                );
              })}
            </div>
          )}
        </div>

        <div className="px-5 pb-5 overflow-y-auto flex-1 min-h-0">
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
                      className="relative w-full text-left rounded-lg border p-2.5 pr-7 transition-colors hover:border-white/20"
                      style={{ borderColor: 'rgba(255,255,255,0.1)', background: 'rgba(255,255,255,0.03)' }}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0 flex items-center gap-2">
                          <span className="font-display font-bold text-white text-sm truncate">{item.package_name}</span>
                          {item.badge && (
                            <span className="px-1.5 py-0.5 rounded-full text-[8px] font-bold uppercase tracking-wide bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 shrink-0">
                              {item.badge}
                            </span>
                          )}
                        </div>
                        <div className="flex flex-col items-end shrink-0">
                          <span className="font-display font-bold text-sm leading-tight" style={priceGlowStyle(serviceStyles.accent)}>
                            {formatPrice(price)}
                          </span>
                          <span className="text-[9px] text-white/35">{bsPrice(price)}</span>
                        </div>
                      </div>
                      <ChevronRight className="absolute right-2 top-1/2 -translate-y-1/2 w-3 h-3 text-white/25" />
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
                className="flex flex-col gap-3 mt-4"
              >
                {selected.requires_player_id && (
                  <div>
                    <Label htmlFor="gaming-player-id" className="text-xs text-muted-foreground mb-1.5 block">
                      {selected.player_id_label}
                    </Label>
                    <Input
                      id="gaming-player-id"
                      value={playerId}
                      onChange={(e) => setPlayerId(e.target.value)}
                      placeholder={`Tu ${selected.player_id_label}`}
                      autoFocus
                    />
                  </div>
                )}

                {selected.requires_server_id && (
                  <div>
                    <Label htmlFor="gaming-server-id" className="text-xs text-muted-foreground mb-1.5 block">
                      {selected.server_id_label}
                    </Label>
                    <Input
                      id="gaming-server-id"
                      value={serverId}
                      onChange={(e) => setServerId(e.target.value)}
                      placeholder="Ej. 2001"
                      autoFocus={!selected.requires_player_id}
                    />
                  </div>
                )}

                {selected.requires_email ? (
                  <div>
                    <Label htmlFor="gaming-email" className="text-xs text-muted-foreground mb-1.5 block">
                      Correo electrónico
                    </Label>
                    <Input
                      id="gaming-email"
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="tucorreo@ejemplo.com"
                      autoFocus={!selected.requires_player_id && !selected.requires_server_id}
                    />
                  </div>
                ) : selected.category === 'gift_card' && (
                  <div className="rounded-xl border border-emerald-400/25 bg-emerald-500/10 p-3 text-xs text-emerald-200/90 flex items-start gap-2">
                    <span className="text-base leading-none">📲</span>
                    <span>Recibirás los datos de tu gift card por WhatsApp apenas la entreguemos, no hace falta que dejes tu correo.</span>
                  </div>
                )}

                <p className="text-[11px] text-amber-300/80">
                  {!selected.requires_email && selected.category === 'gift_card'
                    ? 'Verifica que tu WhatsApp esté actualizado en tu perfil: ahí recibirás los datos de tu gift card.'
                    : 'Verifica bien tus datos: la recarga se entrega directo a esa cuenta y no se puede revertir.'}
                </p>

                <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3 flex items-center justify-between">
                  <span className="text-xs text-white/60">{selected.package_name}</span>
                  <span className="font-display font-bold text-sm text-white">{formatPrice(getPrice(selected.id, selected.price))}</span>
                </div>

                <button
                  onClick={handleConfirm}
                  disabled={resellerPriceLoading}
                  className="w-full py-3 rounded-xl font-semibold text-sm text-white transition-opacity hover:opacity-90 disabled:opacity-60 disabled:cursor-not-allowed"
                  style={{ background: serviceStyles.accent }}
                >
                  {resellerPriceLoading ? 'Cargando precios...' : 'Añadir al carrito'}
                </button>
              </motion.div>
            )}

            {step === 'added' && justAdded && (
              <motion.div key="added" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="mt-4">
                <div className="flex flex-col items-center text-center py-1">
                  <motion.div
                    initial={{ scale: 0.3, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    transition={{ type: 'spring', stiffness: 260, damping: 12 }}
                    className="w-14 h-14 rounded-full bg-emerald-500/15 flex items-center justify-center mb-3"
                  >
                    <CircleCheck className="w-8 h-8 text-emerald-400" />
                  </motion.div>
                  <p className="font-display font-bold text-lg text-white">Listo</p>
                  <p className="text-xs text-white/50 mt-1 max-w-[260px]">
                    Tu recarga se procesa 20-30 min después de verificar el pago.
                  </p>
                </div>

                <div className="mt-4 rounded-xl border border-white/10 bg-white/[0.03] p-3 flex items-center gap-3">
                  <div
                    className="w-9 h-9 rounded-lg overflow-hidden border border-white/10 shrink-0 flex items-center justify-center p-1"
                    style={{ background: 'rgba(0,0,0,0.35)' }}
                  >
                    {logoItem?.image_url ? (
                      <img
                        src={logoItem.image_url}
                        alt=""
                        className="w-full h-full object-contain"
                        style={{ transform: `scale(${logoScale})` }}
                      />
                    ) : (
                      <Gamepad2 className="w-4 h-4" style={{ color: serviceStyles.accent }} />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-white truncate">{group.gameName} · {justAdded.packageName}</p>
                  </div>
                  <span className="font-display font-bold text-sm text-white shrink-0">{formatPrice(justAdded.price)}</span>
                </div>

                <div
                  className="mt-3 rounded-xl border px-3 py-2.5 flex items-center justify-between"
                  style={{ borderColor: 'rgba(59,130,246,0.3)', background: 'rgba(59,130,246,0.08)' }}
                >
                  <div className="flex items-center gap-2 text-sm text-white/80">
                    <ShoppingCart className="w-4 h-4" />
                    {items.length} servicio{items.length !== 1 ? 's' : ''} en el carrito
                  </div>
                  <span className="font-display font-bold text-white">{formatPrice(subtotal)}</span>
                </div>

                <div className="mt-4 flex gap-2">
                  <button
                    type="button"
                    onClick={() => handleClose(false)}
                    className="flex-1 rounded-lg border border-white/15 py-2.5 text-sm font-semibold text-white/80 hover:bg-white/5 transition-colors"
                  >
                    Seguir comprando
                  </button>
                  <button
                    type="button"
                    onClick={() => { handleClose(false); navigate('/cart'); }}
                    className="flex-1 rounded-lg py-2.5 text-sm font-semibold text-white flex items-center justify-center gap-1.5 bg-blue-600 hover:bg-blue-500 transition-colors"
                  >
                    Ir al carrito
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {step !== 'added' && (
            <div className="mt-4 pt-3 border-t border-white/10 flex items-center justify-center gap-1.5 text-[11px] text-white/40">
              Entrega manual verificada · 20-30 min
            </div>
          )}
        </div>

        <DialogClose />
      </DialogContent>
    </Dialog>
  );
};

export default GamingTopupDialog;
