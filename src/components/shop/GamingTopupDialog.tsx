import { useState } from 'react';
import { Gamepad2 } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useCart } from '@/hooks/useCart';
import { toast } from 'sonner';
import type { GamingProduct } from '@/hooks/useGamingProducts';

const formatPrice = (value: number) =>
  `$${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

interface GamingTopupDialogProps {
  product: GamingProduct | null;
  price: number;
  onOpenChange: (open: boolean) => void;
}

const GamingTopupDialog = ({ product, price, onOpenChange }: GamingTopupDialogProps) => {
  const { addItem } = useCart();
  const [playerId, setPlayerId] = useState('');
  const [serverId, setServerId] = useState('');

  if (!product) return null;

  const handleClose = (open: boolean) => {
    if (!open) {
      setPlayerId('');
      setServerId('');
    }
    onOpenChange(open);
  };

  const handleConfirm = () => {
    const trimmedPlayerId = playerId.trim();
    if (!trimmedPlayerId) {
      toast.error(`Ingresa tu ${product.player_id_label}`);
      return;
    }
    if (product.requires_server_id && !serverId.trim()) {
      toast.error('Ingresa el ID de servidor');
      return;
    }

    addItem({
      id: product.id,
      name: `${product.game_name} - ${product.package_name}`,
      description: product.package_name,
      price,
      category: 'gaming_topup',
      image: product.image_url || '/placeholder.svg',
      badge: product.badge || undefined,
      product_type: 'gaming_topup',
      gaming_product_id: product.id,
      player_id: trimmedPlayerId,
      server_id: product.requires_server_id ? serverId.trim() : undefined,
      cart_key: `${product.id}:${trimmedPlayerId}:${serverId.trim()}`,
    });

    toast.success(`${product.game_name} · ${product.package_name} añadido al carrito`);
    handleClose(false);
  };

  return (
    <Dialog open={!!product} onOpenChange={handleClose}>
      <DialogContent className="glass border-border sm:rounded-2xl max-w-sm" style={{ background: '#0d0d1a', color: '#fff' }}>
        <DialogHeader>
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-primary/15 flex items-center justify-center shrink-0">
              <Gamepad2 className="w-5 h-5 text-primary" />
            </div>
            <div className="min-w-0">
              <DialogTitle className="font-display text-base leading-tight">
                {product.game_name} · {product.package_name}
              </DialogTitle>
              <DialogDescription className="text-xs">
                Ingresa los datos de tu cuenta para la recarga
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="space-y-3 mt-2">
          <div>
            <Label htmlFor="gaming-player-id" className="text-xs text-muted-foreground mb-1.5 block">
              {product.player_id_label}
            </Label>
            <Input
              id="gaming-player-id"
              value={playerId}
              onChange={(e) => setPlayerId(e.target.value)}
              placeholder={`Tu ${product.player_id_label}`}
              autoFocus
            />
          </div>

          {product.requires_server_id && (
            <div>
              <Label htmlFor="gaming-server-id" className="text-xs text-muted-foreground mb-1.5 block">
                ID de servidor
              </Label>
              <Input
                id="gaming-server-id"
                value={serverId}
                onChange={(e) => setServerId(e.target.value)}
                placeholder="Ej. 2001"
              />
            </div>
          )}

          <p className="text-[11px] text-amber-300/80">
            Verifica bien tu {product.player_id_label.toLowerCase()}: la recarga se entrega directo a esa cuenta y no se puede revertir.
          </p>
        </div>

        <div className="pt-3 border-t border-border flex items-center justify-between text-sm mt-2">
          <span className="text-muted-foreground">Precio</span>
          <span className="font-display font-bold text-lg gold-text">{formatPrice(price)}</span>
        </div>

        <button
          onClick={handleConfirm}
          className="w-full py-3 rounded-xl font-semibold text-sm gradient-neon text-primary-foreground hover:opacity-90 transition-colors mt-1"
        >
          Añadir al carrito
        </button>
      </DialogContent>
    </Dialog>
  );
};

export default GamingTopupDialog;
