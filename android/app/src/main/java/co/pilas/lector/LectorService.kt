package co.pilas.lector

import android.app.Notification
import android.content.ComponentName
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import org.json.JSONObject
import java.security.MessageDigest

/**
 * Lee las notificaciones que aparecen en el celular. Las de plata (app del banco, SMS, correo)
 * se mandan a tu Pilas, que las registra solas sin duplicar. Todo lo demás se ignora y no sale del celular.
 */
class LectorService : NotificationListenerService() {

    companion object {
        /** El lector mientras Android lo tiene conectado (null si el sistema no le está pasando notificaciones). */
        @Volatile
        var activo: LectorService? = null
            private set

        private const val DOS_DIAS = 2 * 86_400_000L
    }

    override fun onListenerConnected() {
        activo = this
        Config.marcarLector(this)
        // Las notificaciones que ya están en la barra (por ejemplo, una compra de antes de dar el permiso)
        leerActivas()
        Envio.enviarPendientes(this)
    }

    override fun onListenerDisconnected() {
        activo = null
        // Algunos celulares (Xiaomi, Huawei…) desconectan el lector: se pide volver a conectarlo
        try { requestRebind(ComponentName(this, LectorService::class.java)) } catch (_: Exception) {}
    }

    override fun onNotificationPosted(sbn: StatusBarNotification) {
        Config.contarNotificacion(this)
        try {
            leer(sbn)
        } catch (_: Exception) {
            // Una notificación rara nunca debe tumbar el lector
        }
    }

    /** Lee las notificaciones que están ahora en la barra. Devuelve cuántas de plata encontró. */
    fun leerActivas(): Int {
        val lista = try { activeNotifications } catch (_: Exception) { null } ?: return 0
        var n = 0
        for (sbn in lista) {
            try { if (leer(sbn)) n++ } catch (_: Exception) {}
        }
        return n
    }

    /** true si era una notificación de plata (y quedó para mandarse o ya se había mandado). */
    private fun leer(sbn: StatusBarNotification): Boolean {
        val paquete = sbn.packageName ?: return false
        if (paquete == packageName || Filtro.esChat(paquete)) return false
        val n = sbn.notification ?: return false
        if (n.flags and Notification.FLAG_GROUP_SUMMARY != 0) return false
        if (n.flags and Notification.FLAG_ONGOING_EVENT != 0) return false

        val texto = textoDe(n.extras)
        if (!Filtro.pareceMovimiento(texto)) return false
        val app = nombreDeApp(paquete)
        Config.anotarApp(this, paquete, app)
        if (Config.apagada(this, paquete) || !Config.conectado(this)) return true

        // Id estable: la misma notificación mostrada otra vez tiene el mismo id; dos compras iguales, no.
        val cuando = if (n.`when` > 0) n.`when` else sbn.postTime
        if (System.currentTimeMillis() - cuando > DOS_DIAS) return false
        val id = sha256("$paquete|$cuando|$texto")
        if (Config.yaVista(this, id)) return true

        Envio.encolar(
            this,
            JSONObject()
                .put("id", id)
                .put("texto", texto)
                .put("app", app)
                .put("paquete", paquete)
                .put("cuando", cuando),
        )
        Envio.enviarPendientes(this)
        return true
    }

    /** Título + texto completo. Los SMS y correos traen el remitente en el título ("Bancolombia"). */
    private fun textoDe(extras: Bundle): String {
        val titulo = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString().orEmpty().trim()
        val cuerpo = (extras.getCharSequence(Notification.EXTRA_BIG_TEXT) ?: extras.getCharSequence(Notification.EXTRA_TEXT))
            ?.toString().orEmpty().trim()
        return listOf(titulo, cuerpo).filter { it.isNotEmpty() }.distinct().joinToString(": ").replace(Regex("\\s+"), " ")
    }

    private fun nombreDeApp(paquete: String): String = try {
        val info = if (Build.VERSION.SDK_INT >= 33) {
            packageManager.getApplicationInfo(paquete, PackageManager.ApplicationInfoFlags.of(0))
        } else {
            @Suppress("DEPRECATION")
            packageManager.getApplicationInfo(paquete, 0)
        }
        packageManager.getApplicationLabel(info).toString()
    } catch (_: Exception) {
        paquete
    }

    private fun sha256(s: String): String =
        MessageDigest.getInstance("SHA-256").digest(s.toByteArray(Charsets.UTF_8)).joinToString("") { "%02x".format(it) }
}
