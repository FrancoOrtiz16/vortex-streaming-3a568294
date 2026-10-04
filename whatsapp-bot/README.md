# Bot de recordatorios por WhatsApp

Manda, de forma automática, el recordatorio de renovación **3 días antes**
del vencimiento a los clientes de Vortex Streaming. Usa WhatsApp Web
(librería [Baileys](https://github.com/WhiskeySockets/Baileys)), **no** la
API oficial de Meta.

> ⚠️ **Riesgo:** no es oficial y va contra los términos de WhatsApp. Las
> medidas de abajo reducen mucho la chance de bloqueo, pero no la eliminan.
> Usá siempre **un número aparte**, nunca el principal del negocio.

## Cómo funciona

1. Todos los días a las **08:00 (Venezuela)** la base arma la cola: un
   mensaje por teléfono con todos los servicios que vencen en 3 días
   (`enqueue_whatsapp_renewal_reminders`, migración
   `supabase/migrations/20261005000000_whatsapp_bot.sql`).
2. El bot pide los mensajes **de a uno** y los manda con ritmo humano.
3. Se controla desde **Admin → Ajustes → Bot de WhatsApp**: encendido,
   horario, tope diario, estado y últimos envíos.

## Medidas de seguridad incluidas

| Medida | Dónde |
|---|---|
| El bot no tiene acceso a la base: solo puede pedir mensajes de la cola y marcar su estado, con su propio secreto | Funciones `whatsapp_bot_*` |
| Arranca **apagado**; se enciende desde el panel | `whatsapp_bot_enabled` |
| Tope de mensajes por día (default 40) y horario de envío (default 9 a 19 h) | Panel |
| Pausa al azar de 45 a 120 s entre mensajes y "escribiendo…" antes de cada uno | `index.js` |
| Un solo mensaje por cliente aunque tenga varios servicios por vencer | Cola |
| 3 versiones del texto que se alternan, siempre con nombre, servicio y fecha | Cola |
| El cliente responde **BAJA** y no se le vuelve a escribir | `whatsapp_bot_opt_out` |
| A cualquier otro mensaje responde (máx. 1 vez por día) con el WhatsApp de atención | `index.js` |
| Números sin WhatsApp se descartan sin reintentar | `index.js` |
| **5 fallos seguidos o sesión cerrada → se pausa solo y avisa por push** a los admins | `_whatsapp_bot_pause` |
| Lo que no se mandó el día que tocaba ya no se manda | Cola |
| Las suscripciones de resellers no entran (cada reseller avisa a sus clientes) | Cola |

## Antes de empezar

1. **Número nuevo** solo para el bot, con WhatsApp instalado en un
   teléfono (puede ser uno viejo).
2. **Calentar el número 1–2 semanas:** usarlo a mano, agregar el número de
   atención a los contactos, chatear normal. Un número recién creado que
   empieza a mandar 40 mensajes por día es lo que más rápido se bloquea.
3. Correr la migración `20261005000000_whatsapp_bot.sql` en el SQL Editor
   de Supabase y generar el secreto del bot:

   ```sql
   select public.whatsapp_bot_rotate_secret();
   ```

   Copiá el resultado: se muestra **una sola vez** (si se pierde, se vuelve
   a correr y se reemplaza).
4. Cargar el **WhatsApp de atención** en Admin → Ajustes (es el número al
   que el bot deriva a los clientes).

## Instalación en un servidor (VPS)

Sirve cualquier VPS Linux chico (1 vCPU / 1–2 GB de RAM alcanza). Ejemplo
con **InterServer** (acepta registros desde Venezuela; plan "1 slice" ~US$3
al mes, sin contrato). Oracle Cloud *no* acepta registros desde Venezuela.

### 1. Pedir el servidor

En InterServer: **VPS → Order**:
- Linux, **1 slice**.
- Sistema operativo: **Ubuntu 24.04** (o 22.04).
- Ubicación: cualquiera de EE. UU.
- Al terminar te dan la **IP** y la **contraseña de root**.

No hace falta abrir ningún puerto: el bot solo hace conexiones de salida.

### 2. Entrar por SSH y preparar el servidor

Desde Windows (PowerShell o "Símbolo del sistema"), Mac o Linux:

```bash
ssh root@IP_DEL_SERVIDOR
```

Actualizar, instalar Node 20 y pm2, y crear un usuario **sin permisos de
administrador** para el bot (si alguien llegara a aprovechar una falla del
bot, no tendría control de todo el servidor):

```bash
apt update && apt upgrade -y
curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
apt install -y nodejs git
npm install -g pm2

adduser --disabled-password --gecos "" bot
su - bot
```

Todo lo que sigue se hace como el usuario `bot`.

### 3. Bajar el bot y configurarlo

```bash
git clone https://github.com/<tu-usuario>/<tu-repo>.git vortex
cd ~/vortex/whatsapp-bot
npm ci
cp .env.example .env
nano .env        # completar SUPABASE_ANON_KEY y WHATSAPP_BOT_SECRET
chmod 600 .env
```

> Si el repo es privado, GitHub te va a pedir un token al clonar.

### 4. Vincular el número (una sola vez)

```bash
npm start
```

Aparece un **código QR** en la terminal. En el teléfono del número del bot:
**WhatsApp → Dispositivos vinculados → Vincular un dispositivo** y escanearlo.
Cuando diga `Conectado a WhatsApp.`, cortá con `Ctrl+C`.

```bash
chmod 700 auth   # la sesión: quien tenga esta carpeta puede usar el número
```

### 5. Dejarlo corriendo siempre

```bash
pm2 start index.js --name whatsapp-bot
pm2 save
pm2 startup      # imprime un comando que empieza con "sudo env PATH=..."
```

Ese comando hay que correrlo **como root** para que el bot arranque solo si
el servidor se reinicia: escribí `exit` (volvés a root), pegá el comando que
imprimió `pm2 startup` y después `su - bot` para volver.

Comandos útiles:

```bash
pm2 logs whatsapp-bot     # ver qué está haciendo
pm2 restart whatsapp-bot
pm2 stop whatsapp-bot
```

### 6. Encenderlo

En **Admin → Ajustes → Bot de WhatsApp**, verificá que el estado diga
"Conectado" y activá el interruptor. Para los primeros días conviene un
tope bajo (10–15 por día) e ir subiéndolo.

## Actualizar el bot

```bash
cd ~/vortex && git pull
cd whatsapp-bot && npm ci
pm2 restart whatsapp-bot
```

## Si algo sale mal

- **"Pausado automáticamente: WhatsApp cerró la sesión"**: puede ser que
  hayas cerrado la sesión desde el teléfono, o un bloqueo. Abrí WhatsApp en
  el teléfono del bot para ver qué pasó. Para volver a vincular: `pm2 stop
  whatsapp-bot`, borrar la carpeta `auth/`, `npm start`, escanear el QR y
  volver a `pm2 start`.
- **"5 envíos fallidos seguidos"**: revisá `pm2 logs whatsapp-bot`.
- **Cambiar el secreto** (por ejemplo, si se filtró el `.env`): correr de
  nuevo `select public.whatsapp_bot_rotate_secret();`, actualizar el `.env`
  y `pm2 restart whatsapp-bot`.
