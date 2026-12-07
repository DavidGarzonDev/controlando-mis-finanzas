package co.pilas.lector

import android.app.Notification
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

    override fun onListenerConnected() {
        // Al (re)conectarse, manda lo que haya quedado pendiente
        Envio.enviarPendientes(this)
    }

    override fun onNotificationPosted(sbn: StatusBarNotification) {
        try {
            leer(sbn)
        } catch (_: Exception) {
            // Una notificación rara nunca debe tumbar el lector
        }
    }

    private fun leer(sbn: StatusBarNotification) {
        val paquete = sbn.packageName ?: return
        if (paquete == packageName || Filtro.esChat(paquete)) return
        val n = sbn.notification ?: return
        if (n.flags and Notification.FLAG_GROUP_SUMMARY != 0) return
        if (n.flags and Notification.FLAG_ONGOING_EVENT != 0) return

        val texto = textoDe(n.extras)
        if (!Filtro.pareceMovimiento(texto)) return
        val app = nombreDeApp(paquete)
        Config.anotarApp(this, paquete, app)
        if (Config.apagada(this, paquete) || !Config.conectado(this)) return

        // Id estable: la misma notificación mostrada otra vez tiene el mismo id; dos compras iguales, no.
        val cuando = if (n.`when` > 0) n.`when` else sbn.postTime
        val id = sha256("$paquete|$cuando|$texto")
        if (Config.yaVista(this, id)) return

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
