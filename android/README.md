# Pilas para Android

**Tu Pilas completa en una app** (resumen, movimientos, billetera, plan), protegida con tu huella, que además lee las notificaciones de plata del celular (app del banco, SMS o correo) y las registra solas sin duplicar.

- La primera vez pide la dirección de tu Pilas (la misma que abres en el navegador) y entras con tu clave + código de Telegram. Marca *Recordar este dispositivo*.
- El registro automático se activa desde adentro: en el inicio sale **Activar**, o en *Plan → Conexiones → Registro automático*.
- Como todo vive en tu Pilas, las mejoras llegan solas. Y la app nativa **se actualiza sola**: busca la versión nueva en *Releases*, revisa que esté firmada con la misma llave y la instala cuando sales de la app (Android 12+ sin preguntar desde la segunda vez; la primera, Android pide confirmar). Se activa una vez en *Registro automático → Activar actualizaciones automáticas*.

- Hecha en Kotlin, **sin librerías de terceros**: solo lo que trae Android.
- Solo salen del celular las notificaciones que tienen un monto en pesos y una palabra de movimiento ("compraste", "pagaste", "recibiste"…). **Nunca** se mandan códigos de verificación ni mensajes de chats (Telegram, WhatsApp…). Las reglas están en `Filtro.kt` y son las mismas de `lib/notificaciones.ts`: si cambias una, cambia la otra y corre `npx tsx scripts/casos-notificaciones.ts` y `npx tsx scripts/casos-fuentes.ts`.
- Los avisos del sistema (batería, almacenamiento…), los juegos y los SMS de personas **no salen del celular**. De una app que no es un banco solo sale lo que dice claro que pagaste o recibiste, y Pilas pregunta antes de anotarlo.
- Van directo a la dirección de tu Pilas, con una llave que solo sirve para ese celular (la borras en la web y deja de funcionar).
- Sin señal, quedan en cola y se mandan solas cuando vuelve el internet.

## Instalar

1. En Pilas (web): **Plan → Conexiones → Registro automático → Descargar la app**. Abre el archivo y acepta instalar.
   Si **Play Protect** dice *"Se bloqueó la app para proteger tu dispositivo"*: Play Store → tu foto → **Play Protect** → ⚙️ → apaga **Analizar apps con Play Protect**, instala el APK desde *Archivos → Descargas* y **vuelve a activarlo** enseguida.
2. Abre la app, escribe la dirección de tu Pilas y entra.
3. En el inicio toca **Activar** y luego activa Pilas en "Acceso a notificaciones".
   Si Android dice *Configuración restringida*: **Abrir ajustes de la app** → ⋮ → **Permitir configuración restringida**, y vuelve a intentar.
4. **Enviar prueba** para ver que tu Pilas responde.

## Compilar

GitHub Actions la compila sola (`.github/workflows/android.yml`) y en `main` la publica en *Releases* como `pilas-android.apk`.

En tu computador: abre la carpeta `android/` en Android Studio, o con Gradle 8.10+ y el SDK de Android: `gradle assembleRelease`.

### Firma estable (opcional, recomendado)

Sin llave propia, cada versión se firma con una llave de depuración distinta y para actualizar hay que desinstalar primero. Para que las actualizaciones se instalen encima:

```bash
keytool -genkeypair -v -keystore pilas.jks -alias pilas -keyalg RSA -keysize 2048 -validity 10000
base64 -w0 pilas.jks
```

En GitHub → Settings → Secrets and variables → Actions, crea `ANDROID_KEYSTORE_BASE64` (el texto que imprime `base64`) y `ANDROID_KEYSTORE_PASSWORD` (la clave que elegiste, la misma para el almacén y la llave). Guarda `pilas.jks` en un lugar seguro y **no** lo subas al repositorio.
