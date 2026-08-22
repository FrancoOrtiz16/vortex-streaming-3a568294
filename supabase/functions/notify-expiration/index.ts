// Edge function notify-expiration: deprecated
// This function previously sent WhatsApp messages via the WhatsApp API.
// That logic has been removed. Generación de enlaces wa.me ahora se realiza desde el cliente.

import { corsHeaders } from '../_shared/cors.ts';

declare const Deno: any;

Deno.serve(() => new Response(JSON.stringify({ error: 'notify-expiration edge function removed; use client-side wa.me link generation' }), { status: 410, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }));
