# Pilas para Android

**Todo Pilas en una app**: resumen, movimientos, billetera, plan y chat, con la base de datos adentro. No necesita servidor, cuenta ni internet.

- **Anota sola.** Lee las notificaciones de plata (app del banco, SMS, correo), las registra sin duplicar y te avisa. Funciona con la app cerrada.
- **Pregunta cuando duda.** La notificación trae los botones *Sí, anótalo* y *No era*; se responden sin abrir la app.
- **Chat.** Escribes `almuerzo 15 mil con nequi`, `¿cómo voy?` o `deshacer`.
- **Con tu huella** (Android 11 o más), rostro o PIN.
- **Se actualiza sola** desde *Releases*, y solo instala versiones firmadas con su misma llave.

## Qué sale del celular

Nada de tus movimientos, salvo que tú lo pidas. La app usa internet para: buscar actualizaciones (GitHub), el dólar del día (datos.gov.co), los logos de bancos y comercios (Google) y, **solo si la activas**, la inteligencia artificial (Google Gemini recibe el texto o la foto y un resumen de tus movimientos). La página de la app no puede conectarse a nada más: la lista está en `PaginaLocal.kt`.

No se leen códigos de verificación, chats (WhatsApp, Telegram…), avisos del sistema ni juegos. Las reglas están en `Filtro.kt` y son las mismas de `lib/notificaciones.ts`: si cambias una, cambia la otra y corre `npx tsx movil/pruebas/local.ts casos-notificaciones` y `casos-fuentes`.

## Copias de seguridad

- **Sola, cada día**, en el celular. Si tienes prendidas las copias de Android (Ajustes → Google → Copia de seguridad), sube a tu cuenta de Google y aparece al instalar Pilas en otro celular.
- **En un archivo**, cuando quieras: Ajustes → Copia de seguridad → *Guardar en un archivo*. Ábrelo en otro celular con *Abrir una copia*.

## Si deja de anotar

- Android dice *Configuración restringida*: Ajustes del celular → Apps → Pilas → ⋮ → **Permitir configuración restringida**, y vuelve a dar el permiso.
- Xiaomi, Huawei, Oppo, Vivo…: activa **Inicio automático** y quita la optimización de batería (hay botones en Ajustes de Pilas).

## Cómo está hecha

- `movil/` arma las pantallas de `components/` y la lógica de `lib/` con Postgres dentro del celular ([PGlite](https://pglite.dev)). Queda en `app/src/main/assets/app`.
- `Motor.kt` tiene esa página: se ve con la app abierta y se prende sin pantalla para leer una compra con la app cerrada.
- `LectorService.kt` y `Filtro.kt` leen las notificaciones; `Cola.kt` las guarda hasta que quedan anotadas; `Avisos.kt` te avisa.
- En Kotlin no hay librerías de terceros.

## Compilar

GitHub Actions la compila sola (`.github/workflows/android.yml`). En `main` la publica en *Releases* como `pilas-android.apk`. En las ramas arma **Pilas prueba**, que se instala al lado, y la prueba en un emulador (`movil/pruebas/android.cjs`).

En tu computador, con Node 22 y el SDK de Android:

```bash
npm ci && npm run movil && cd android && gradle assembleRelease
```

Sin Android, en el navegador: `node movil/pruebas/navegador.cjs`.

### Firma estable (opcional, recomendado)

Sin llave propia, cada versión se firma con una llave de depuración distinta y para actualizar hay que desinstalar primero. Para que las actualizaciones se instalen encima:

```bash
keytool -genkeypair -v -keystore pilas.jks -alias pilas -keyalg RSA -keysize 2048 -validity 10000
base64 -w0 pilas.jks
```

En GitHub → Settings → Secrets and variables → Actions, crea `ANDROID_KEYSTORE_BASE64` (el texto que imprime `base64`) y `ANDROID_KEYSTORE_PASSWORD` (la clave que elegiste, la misma para el almacén y la llave). Guarda `pilas.jks` en un lugar seguro y **no** lo subas al repositorio.
