# Pendiente: foto de perfil del usuario (en vez de inicial)

**Estado:** en espera — pedido por estética, no urgente.

## Qué se pidió

Que el usuario pueda subir una foto de perfil y que se muestre esa foto en vez del
círculo con la inicial de su nombre (ej. el avatar "F" de Franco en el sidebar).

## Qué existe hoy

- El avatar con inicial se calcula y renderiza en `src/components/admin/AdminSidebar.tsx`
  (líneas 89-104, 159), a partir de `user.user_metadata.full_name`/`name`/email. Hay una
  variante similar de "iniciales" en `src/components/shop/TestimonialsSection.tsx`.
- Ya existe un componente genérico `Avatar` / `AvatarImage` / `AvatarFallback` (Radix) en
  `src/components/ui/avatar.tsx`, preparado para mostrar una imagen con fallback a
  iniciales — hoy no se usa para el usuario logueado, pero es la pieza base ideal.
- La tabla `profiles` **no tiene** ningún campo de foto (`avatar_url`, `photo_url`, etc.).
  El nombre mostrado en el sidebar admin ni siquiera sale de `profiles`: sale de
  `auth.users.user_metadata`.
- El único patrón real de subida de archivo a Supabase Storage en el código es el bucket
  `receipts` (comprobantes de pago), usado en `CheckoutDialog.tsx` /
  `receiptPreviewUtils.ts` / `GamingOrdersSection.tsx` (`upload`, `getPublicUrl`,
  `createSignedUrl`, `remove`). El campo `image_url` del catálogo (gaming/streaming) **no**
  sube a Storage: es un `<input>` de texto donde se pega una URL externa a mano.

## Qué haría falta

1. **Campo para la foto**: agregar `avatar_url` a `profiles` (migración SQL, se corre a
   mano en el editor de Supabase) — o, más simple y sin migración, usar
   `user_metadata.avatar_url` de Supabase Auth si alcanza con eso.
2. **Bucket de Storage nuevo** (ej. `avatars`) con sus políticas RLS — no existe ninguno
   hoy salvo `receipts`, que es privado y pensado para comprobantes, no para reusar tal cual.
3. **UI de subida**: input de archivo + preview, no existe nada parecido hoy para el
   usuario final (el único ejemplo de subida real es el flujo de comprobantes de pago,
   que sirve de referencia pero no es reutilizable directamente).
4. **Reemplazar el render actual**: cambiar `<div className="avatar">{initials}</div>`
   por `Avatar` / `AvatarImage` / `AvatarFallback`, mostrando la foto si `avatar_url`
   existe y la inicial como fallback si no.

## Estimación

Esfuerzo medio — nada bloqueante, pero tampoco hay nada reutilizable salvo el patrón de
`receipts` como referencia. El grueso del trabajo es el bucket + políticas + la UI de
subida, ya que hoy no existe ningún flujo de "el usuario sube una imagen propia".
