import { Link } from 'react-router-dom';
import { Loader2, ArrowRight } from 'lucide-react';
import { useSEO } from '@/hooks/useSEO';
import Header from '@/components/Header';
import { useAuth } from '@/hooks/useAuth';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';

interface GuideSection {
  id: string;
  title: string;
  body: React.ReactNode;
}

const SECTIONS: GuideSection[] = [
  {
    id: 'resumen',
    title: '1. Las 4 tarjetas de resumen',
    body: (
      <div className="space-y-2">
        <p>
          Arriba de todo en tu panel (<Link to="/reseller" className="text-[#60A5FA] underline">/reseller</Link>) tenés
          4 tarjetas con el estado general de tu negocio, calculadas en vivo con todas tus suscripciones activas:
        </p>
        <ul className="list-disc space-y-1 pl-5">
          <li><strong>Total vendido</strong>: la suma de "Tu precio" de todas tus suscripciones activas.</li>
          <li><strong>Tu ganancia</strong>: total vendido menos lo que te cuesta cada servicio. Si todavía no configuraste
            "Tu precio" en alguna, esa suscripción cuenta aparte como "sin precio de venta" en vez de sumar 0 de ganancia.</li>
          <li><strong>Por renovar</strong>: cuántas suscripciones vencen en los próximos 7 días.</li>
          <li><strong>Pendientes</strong>: cuántas tienen un pago esperando que lo confirmes/apruebes.</li>
        </ul>
      </div>
    ),
  },
  {
    id: 'atencion',
    title: '2. "Requieren tu atención"',
    body: (
      <div className="space-y-2">
        <p>
          Es un resumen corto de lo urgente: suscripciones que están por vencer o que tienen un pago sin confirmar,
          para que no tengas que revisar toda la lista de clientes para encontrarlas.
        </p>
        <ul className="list-disc space-y-1 pl-5">
          <li><strong>Renovar</strong>: agrega la renovación de esa suscripción a tu carrito, ya con tu precio de
            reseller aplicado, y te lleva directo a <code>/cart</code> para pagarla.</li>
          <li><strong>Contactar</strong>: te abre WhatsApp con un mensaje ya armado para escribirle a ese cliente.</li>
        </ul>
      </div>
    ),
  },
  {
    id: 'filtros',
    title: '3. Filtros, búsqueda y orden',
    body: (
      <div className="space-y-2">
        <p>
          Arriba de la lista de clientes tenés pestañas para filtrar: <strong>Todas</strong>, <strong>Vence pronto</strong>,{' '}
          <strong>Confirmaciones pendientes</strong>, <strong>Expirados</strong> y <strong>Cancelados</strong> — cada una
          muestra cuántas suscripciones tenés en ese estado.
        </p>
        <p>
          El buscador filtra por nombre de cliente, servicio, correo o teléfono. El selector de orden te deja acomodar
          la lista por: vence primero, más recientes, cliente A-Z, o mayor ganancia.
        </p>
      </div>
    ),
  },
  {
    id: 'clientes',
    title: '4. Tus clientes y sus suscripciones',
    body: (
      <div className="space-y-2">
        <p>
          Tus ventas están agrupadas por cliente (por el nombre de perfil que le pusiste). Tocá un cliente para
          desplegar todas sus suscripciones, y tocá una suscripción puntual para ver el detalle completo:
        </p>
        <ul className="list-disc space-y-1 pl-5">
          <li><strong>Solo lectura</strong>: el correo/contraseña de acceso (con botón para copiar), próxima fecha de
            renovación y estado. Si es un combo, vas a ver una credencial por cada servicio incluido.</li>
          <li><strong>Editable</strong>: <strong>Tu precio</strong> (lo que le cobrás al cliente — mientras escribís
            vas viendo el costo y tu ganancia calculados en vivo), el nombre del cliente, el PIN del perfil, y el
            WhatsApp del cliente.</li>
        </ul>
        <p>Después de editar algo, tocá <strong>Guardar cambios</strong> para que quede grabado.</p>
        <p>
          También tenés dos botones más por suscripción: <strong>Enviar mensaje</strong> (un menú con "Enviar
          credenciales", "Notificar renovación" o "Renovación aprobada", que abre WhatsApp con la plantilla ya
          rellenada) y <strong>Renovar servicio</strong> (la agrega al carrito con tu precio, mostrándote el costo antes
          de pagar).
        </p>
      </div>
    ),
  },
  {
    id: 'gaming-pedidos',
    title: '5. Tus recargas gaming',
    body: (
      <div className="space-y-2">
        <p>
          Más abajo en el mismo panel está "Mis Recargas Gaming": tus pedidos de recarga de juegos, con su estado
          (Pendiente, En proceso, Entregado o Rechazado) y el costo que te corresponde según tu precio de reseller.
        </p>
        <p>
          Igual que con las suscripciones, acá también escribís el precio de venta al cliente para cada pedido y
          tocás <strong>Guardar</strong> — la ganancia total del grupo se recalcula sola.
        </p>
      </div>
    ),
  },
  {
    id: 'plantillas',
    title: '6. Plantillas de mensajes de WhatsApp',
    body: (
      <div className="space-y-2">
        <p>
          El botón <strong>Mensajes</strong> (arriba de tu panel) abre el editor de las 3 plantillas que se usan al
          tocar "Enviar mensaje" en una suscripción: enviar credenciales, notificar renovación y avisar que una
          renovación fue aprobada.
        </p>
        <p>
          Podés escribir el mensaje como quieras usando variables como <code>{'{{cliente}}'}</code>,{' '}
          <code>{'{{servicio}}'}</code> o <code>{'{{correo}}'}</code> — el editor te muestra qué variables están
          disponibles para cada plantilla, y siempre podés volver a la versión original con "Restaurar".
        </p>
      </div>
    ),
  },
  {
    id: 'precios-streaming',
    title: '7. Comparativa de precios — Streaming',
    body: (
      <div className="space-y-2">
        <p>
          En <strong>Comparativa de Precios</strong> ves, servicio por servicio, tu <strong>Precio configurado</strong>{' '}
          (lo que te cuesta a ti) al lado de <strong>Tu precio de venta</strong> (lo que le cobrás al cliente, con el
          margen calculado en vivo mientras escribís). Se guarda solo al salir del campo, no hace falta ningún botón.
        </p>
        <p>
          Este precio de venta que configurás acá es el que se usa automáticamente en cualquier suscripción nueva que
          todavía no tenga un "Tu precio" propio puesto a mano.
        </p>
        <p>
          El botón <strong>Copiar precios</strong> genera un mensaje con toda tu lista de precios (convertidos a
          bolívares con la tasa del día) para pegar directo en un chat o grupo de WhatsApp.
        </p>
        <Link
          to="/reseller/precios"
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#60A5FA] hover:underline"
        >
          Ir a la comparativa de precios de streaming
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </div>
    ),
  },
  {
    id: 'precios-gaming',
    title: '8. Comparativa de precios — Gaming',
    body: (
      <div className="space-y-2">
        <p>
          Funciona exactamente igual que la de streaming, pero agrupada por juego en vez de por servicio: precio
          configurado, tu precio de venta editable, y el mismo botón de copiar precios con su propia plantilla de
          mensaje.
        </p>
        <Link
          to="/reseller/precios-gaming"
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#60A5FA] hover:underline"
        >
          Ir a la comparativa de precios de gaming
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </div>
    ),
  },
  {
    id: 'vender-nuevo',
    title: '9. Cómo vender un servicio nuevo (no una renovación)',
    body: (
      <div className="space-y-2">
        <p>
          No hay un checkout separado para resellers. Comprás desde la tienda pública de siempre (el catálogo normal),
          con tu sesión de reseller iniciada — apenas entrás, cada producto ya te muestra tu propio precio, sin que
          tengas que hacer nada especial.
        </p>
        <p>
          Pagás por el mismo carrito/checkout que cualquier cliente. En cuanto la compra se aprueba, esa suscripción
          nueva aparece sola en tu panel para que le pongas el nombre del cliente, su WhatsApp y el precio al que se
          la vas a cobrar.
        </p>
      </div>
    ),
  },
  {
    id: 'notificaciones',
    title: '10. Notificaciones push',
    body: (
      <p>
        El botón con el ícono de campana, al lado de "Mensajes", activa avisos del navegador para enterarte apenas el
        admin te cambie algún precio configurado — así no tenés que estar revisando la comparativa de precios todos
        los días para notar un cambio.
      </p>
    ),
  },
];

export default function ResellerGuidePage() {
  useSEO({
    title: 'Guía del Reseller | Vortex Streaming',
    description: 'Guía de referencia de cada función del panel de reseller: clientes, precios, renovaciones y más.',
    path: '/reseller/guia',
    noindex: true,
  });
  const { isReseller, loading: authLoading } = useAuth();

  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background text-white">
        <Loader2 className="h-6 w-6 animate-spin" />
      </div>
    );
  }

  if (!isReseller) {
    return (
      <div className="flex min-h-screen flex-col bg-background">
        <Header />
        <main className="flex flex-1 items-center justify-center px-4 text-center text-white">
          <p className="text-sm text-slate-400">No tienes permiso para ver esta sección.</p>
        </main>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <Header />
      <main className="flex-1 px-4 py-6 text-white sm:px-6 lg:px-8">
        <div className="mx-auto max-w-[1180px] space-y-5">
          <section className="rounded-3xl border border-white/[0.07] bg-[#0b0d14] p-5 sm:p-6">
            <p className="text-[10px] uppercase tracking-[0.35em] text-[#60A5FA] sm:text-[11px]">
              Panel de reseller
            </p>
            <h1 className="mt-2 font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
              Guía del reseller
            </h1>
            <p className="mt-1.5 max-w-xl text-xs text-slate-400 sm:text-sm">
              Qué hace cada función de tu panel y cómo usarla. Tocá cualquier sección para abrirla — podés tener varias
              abiertas a la vez.
            </p>
          </section>

          <section className="rounded-3xl border border-white/[0.07] bg-[#0b0d14] p-5 sm:p-6">
            <Accordion type="multiple" className="w-full">
              {SECTIONS.map((section) => (
                <AccordionItem key={section.id} value={section.id} className="border-white/[0.07]">
                  <AccordionTrigger className="text-left text-sm font-semibold text-white sm:text-base">
                    {section.title}
                  </AccordionTrigger>
                  <AccordionContent className="text-xs leading-relaxed text-slate-300 sm:text-sm">
                    {section.body}
                  </AccordionContent>
                </AccordionItem>
              ))}
            </Accordion>
          </section>
        </div>
      </main>
    </div>
  );
}
