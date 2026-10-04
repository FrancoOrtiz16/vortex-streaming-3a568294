// Bot de recordatorios de renovación por WhatsApp (no oficial, Baileys).
//
// Seguridad (ver README.md):
// - No tiene acceso a la base: solo llama a las funciones whatsapp_bot_*
//   con su secreto (WHATSAPP_BOT_SECRET), que le dan de a un mensaje de la
//   cola y le dejan marcar cómo salió. Encendido/apagado, horario y tope
//   diario se controlan desde el panel admin, no acá.
// - Ritmo humano: un mensaje a la vez, "escribiendo…" antes de enviar y
//   pausas al azar entre mensajes.
// - Si WhatsApp cierra la sesión, se detiene y la base pausa el bot y avisa
//   por push a los admins.
// - Responde BAJA para darse de baja; cualquier otro mensaje recibe (como
//   mucho una vez por día) el contacto de atención, porque este número no
//   lo lee nadie.
import 'dotenv/config';
import makeWASocket, {
  Browsers,
  DisconnectReason,
  fetchLatestBaileysVersion,
  useMultiFileAuthState,
} from '@whiskeysockets/baileys';
import { createClient } from '@supabase/supabase-js';
import pino from 'pino';
import qrcode from 'qrcode-terminal';

const { SUPABASE_URL, SUPABASE_ANON_KEY, WHATSAPP_BOT_SECRET } = process.env;
if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !WHATSAPP_BOT_SECRET) {
  console.error('Faltan SUPABASE_URL, SUPABASE_ANON_KEY o WHATSAPP_BOT_SECRET en el .env');
  process.exit(1);
}

const MIN_DELAY_MS = Math.max(20, Number(process.env.MIN_DELAY_SECONDS ?? 45)) * 1000;
const MAX_DELAY_MS = Math.max(MIN_DELAY_MS / 1000, Number(process.env.MAX_DELAY_SECONDS ?? 120)) * 1000;
const IDLE_POLL_MS = 60_000;
const HEARTBEAT_MS = 5 * 60_000;
const AUTO_REPLY_EVERY_MS = 24 * 60 * 60_000;

const logger = pino({ level: 'warn' });
const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: false } });

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const randomBetween = (min, max) => Math.floor(min + Math.random() * (max - min));
const log = (...args) => console.log(new Date().toISOString(), ...args);

let sock = null;
let connected = false;
let stopped = false;
let supportPhone = null;
const lastAutoReplyByPhone = new Map();

async function rpc(fn, args = {}) {
  const { data, error } = await supabase.rpc(fn, { p_secret: WHATSAPP_BOT_SECRET, ...args });
  if (error) throw new Error(`${fn}: ${error.message}`);
  return data;
}

async function heartbeat(connection) {
  try {
    const data = await rpc('whatsapp_bot_heartbeat', { p_connection: connection });
    supportPhone = data?.support_phone ?? supportPhone;
  } catch (err) {
    log('No se pudo enviar el latido:', err.message);
  }
}

// ---------------------------------------------------------------------------
// Conexión con WhatsApp
// ---------------------------------------------------------------------------
async function connect() {
  const { state, saveCreds } = await useMultiFileAuthState('auth');
  const { version } = await fetchLatestBaileysVersion();

  sock = makeWASocket({
    version,
    auth: state,
    logger,
    browser: Browsers.ubuntu('Chrome'),
    // No aparecer "en línea" todo el tiempo ni bajar el historial.
    markOnlineOnConnect: false,
    syncFullHistory: false,
  });

  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', async ({ connection, lastDisconnect, qr }) => {
    if (qr) {
      log('Escaneá este QR desde WhatsApp → Dispositivos vinculados → Vincular un dispositivo:');
      qrcode.generate(qr, { small: true });
      await heartbeat('waiting_qr');
    }

    if (connection === 'open') {
      connected = true;
      log('Conectado a WhatsApp.');
      await heartbeat('open');
    }

    if (connection === 'close') {
      connected = false;
      const statusCode = lastDisconnect?.error?.output?.statusCode;
      if (statusCode === DisconnectReason.loggedOut) {
        // Sesión cerrada desde el teléfono o posible bloqueo: no reintentar.
        log('WhatsApp cerró la sesión. El bot se detiene. Borrá la carpeta auth/ y volvé a vincular si corresponde.');
        stopped = true;
        await heartbeat('logged_out');
        process.exit(1);
      }
      log('Conexión cerrada (código', statusCode, '). Reconectando en 15 s…');
      await heartbeat('reconnecting');
      setTimeout(() => connect().catch((err) => log('Error al reconectar:', err.message)), 15_000);
    }
  });

  sock.ev.on('messages.upsert', ({ messages, type }) => {
    if (type !== 'notify') return;
    for (const msg of messages) {
      handleIncoming(msg).catch((err) => log('Error procesando mensaje entrante:', err.message));
    }
  });
}

// Teléfono (solo dígitos) del remitente de un mensaje entrante. Con las
// cuentas que WhatsApp identifica por "@lid", el número viene aparte.
function senderPhone(key) {
  const candidates = [key.remoteJid, key.senderPn, key.remoteJidAlt, key.participant];
  const jid = candidates.find((value) => typeof value === 'string' && value.endsWith('@s.whatsapp.net'));
  return jid ? jid.split('@')[0].split(':')[0] : null;
}

async function handleIncoming(msg) {
  if (!msg.message || msg.key.fromMe) return;
  const jid = msg.key.remoteJid ?? '';
  if (jid.endsWith('@g.us') || jid === 'status@broadcast') return;

  const text = (msg.message.conversation || msg.message.extendedTextMessage?.text || '').trim();
  const normalized = text.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z]/g, '').toUpperCase();
  const phone = senderPhone(msg.key);

  if (normalized === 'BAJA' || normalized === 'STOP') {
    if (phone) await rpc('whatsapp_bot_opt_out', { p_phone: phone });
    await sock.sendMessage(jid, { text: 'Listo ✅ No te enviaremos más recordatorios por este medio.' });
    log('Baja registrada:', phone ?? jid);
    return;
  }

  // Este número no lo atiende nadie: indicar el de atención, como mucho una
  // vez por día por contacto (para no entrar en un ida y vuelta con otro bot).
  const last = lastAutoReplyByPhone.get(jid) ?? 0;
  if (Date.now() - last < AUTO_REPLY_EVERY_MS) return;
  lastAutoReplyByPhone.set(jid, Date.now());
  const contact = supportPhone ? `escríbenos a wa.me/${supportPhone}` : 'ingresa a vortex-streaming.lovable.app';
  await sock.sendMessage(jid, {
    text: `Hola 👋 Este número solo envía recordatorios automáticos de *Vortex Streaming*. Para atención, ${contact}.`,
  });
}

// ---------------------------------------------------------------------------
// Envío de la cola
// ---------------------------------------------------------------------------
async function sendOne(item) {
  const [result] = await sock.onWhatsApp(item.phone);
  if (!result?.exists) {
    await rpc('whatsapp_bot_report', { p_id: item.id, p_ok: false, p_error: 'El número no tiene WhatsApp', p_permanent: true });
    log('Sin WhatsApp:', item.phone);
    return;
  }

  const jid = result.jid;
  await sock.presenceSubscribe(jid).catch(() => {});
  await sock.sendPresenceUpdate('composing', jid);
  // "Escribiendo…" proporcional al largo del mensaje (entre 3 y 9 s).
  await sleep(Math.min(9_000, Math.max(3_000, item.body.length * 40)));
  await sock.sendMessage(jid, { text: item.body });
  await sock.sendPresenceUpdate('paused', jid);

  await rpc('whatsapp_bot_report', { p_id: item.id, p_ok: true });
  log('Enviado a', item.phone);
}

async function workLoop() {
  while (!stopped) {
    if (!connected) {
      await sleep(15_000);
      continue;
    }

    let item = null;
    try {
      const rows = await rpc('whatsapp_bot_claim');
      item = Array.isArray(rows) ? rows[0] : null;
    } catch (err) {
      log('No se pudo pedir un mensaje:', err.message);
      await sleep(IDLE_POLL_MS);
      continue;
    }

    // Nada para enviar (cola vacía, bot apagado, fuera de horario o tope del día).
    if (!item) {
      await sleep(IDLE_POLL_MS);
      continue;
    }

    try {
      await sendOne(item);
    } catch (err) {
      log('Fallo al enviar a', item.phone, '-', err.message);
      await rpc('whatsapp_bot_report', { p_id: item.id, p_ok: false, p_error: err.message }).catch((reportErr) =>
        log('Tampoco se pudo informar el fallo:', reportErr.message),
      );
    }

    await sleep(randomBetween(MIN_DELAY_MS, MAX_DELAY_MS));
  }
}

async function shutdown(signal) {
  log(`Recibido ${signal}, deteniendo…`);
  stopped = true;
  await heartbeat('stopped');
  process.exit(0);
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

await heartbeat('starting');
await connect();
setInterval(() => heartbeat(connected ? 'open' : 'disconnected'), HEARTBEAT_MS);
workLoop();
