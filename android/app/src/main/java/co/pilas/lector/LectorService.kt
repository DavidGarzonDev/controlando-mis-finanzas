package co.pilas.lector

import android.app.Notification
import android.content.ComponentName
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import org.json.JSONObject
import java.security.MessageDigest

/**
 * Lee las notificaciones que aparecen en el celular. Las de plata (app del banco, SMS, correo)
 * quedan en la fila para que Pilas las anote sin duplicar. Todo lo demás se ignora. Nada sale del celular.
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
        Cola.procesar(this)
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

    /** Cuándo se leyó cada texto: como notificación normal ("n|") o como resumen de grupo ("r|"). */
    private val recientes = HashMap<String, Long>()

    /**
     * Algunos bancos muestran la misma compra dos veces: una normal y una "resumen" del grupo. Esa se manda una vez.
     * Dos compras iguales (dos pasajes seguidos) llegan como dos notificaciones normales y las dos cuentan.
     */
    private fun esCopia(clave: String, llave: String, resumen: Boolean): Boolean {
        val ahora = System.currentTimeMillis()
        recientes.entries.removeAll { ahora - it.value > 60_000 }
        if (resumen) {
            if (recientes.containsKey("n|$clave")) return true
            val antes = recientes.put("r|$clave", ahora)
            return antes != null && ahora - antes < 15_000
        }
        // El resumen llegó primero y ya se mandó: esta es su copia (solo la primera)
        if (recientes.remove("r|$clave") != null) { recientes["n|$clave"] = ahora; recientes["k|$llave|$clave"] = ahora; return true }
        // La misma notificación, vuelta a mostrar por la app a los pocos segundos
        val antes = recientes.put("k|$llave|$clave", ahora)
        recientes["n|$clave"] = ahora
        return antes != null && ahora - antes < 15_000
    }

    /** true si era una notificación de plata (y quedó en la fila o ya se había leído). */
    private fun leer(sbn: StatusBarNotification): Boolean {
        val paquete = sbn.packageName ?: return false
        // Ni las propias ni las de la versión de prueba de Pilas
        if (paquete.startsWith("co.pilas.lector")) return false
        if (Filtro.esChat(paquete)) { Config.diagnosticar(this, paquete, "chat"); return false }
        val permitidaDesde = Config.permitidaDesde(this, paquete)
        val permitida = permitidaDesde > 0
        val n = sbn.notification ?: return false
        if (n.flags and Notification.FLAG_ONGOING_EVENT != 0) { Config.diagnosticar(this, paquete, "fija"); return false }
        val resumen = n.flags and Notification.FLAG_GROUP_SUMMARY != 0

        val texto = textoDe(n.extras)
        val app = nombreDeApp(paquete)
        val motivo = Filtro.motivoParaNoMandar(paquete, app, texto, permitida)
            ?: if (!permitida && Filtro.claseDe(paquete, app) == Filtro.Clase.OTRA && (esDelCelular(n) || esJuegoOSistema(paquete))) "sistema" else null
        if (motivo != null) {
            Config.diagnosticar(this, paquete, if (resumen && motivo == "sin_plata") "resumen_sin_plata" else motivo)
            return false
        }
        Config.anotarApp(this, paquete, app)
        if (Config.apagada(this, paquete)) { Config.diagnosticar(this, paquete, "apagada", conPlata = true); return true }
        if (!Config.activo(this)) { Config.diagnosticar(this, paquete, "sin_conectar", conPlata = true); return true }

        // Id estable: la misma notificación mostrada otra vez tiene el mismo id; dos compras iguales, no.
        val cuando = if (n.`when` > 0) n.`when` else sbn.postTime
        if (System.currentTimeMillis() - cuando > DOS_DIAS) { Config.diagnosticar(this, paquete, "vieja", conPlata = true); return false }
        val id = sha256("$paquete|$cuando|$texto")
        if (Config.yaVista(this, id)) { Config.diagnosticar(this, paquete, "repetida", conPlata = true); return true }
        if (esCopia("$paquete|$texto", sbn.key.orEmpty(), resumen)) { Config.diagnosticar(this, paquete, "repetida", conPlata = true); return true }
        Config.diagnosticar(this, paquete, "enviada", conPlata = true, enviada = true)

        Cola.agregar(
            this,
            JSONObject()
                .put("id", id)
                .put("texto", texto)
                .put("app", app)
                .put("paquete", paquete)
                .put("cuando", cuando)
                .put("llego", System.currentTimeMillis())
                .put("permitidaDesde", permitidaDesde),
        )
        Cola.procesar(this)
        return true
    }

    /**
     * Título + texto completo. Los SMS y correos traen el remitente en el título ("Bancolombia").
     * Si el texto normal no trae la plata, se mira también el texto largo, las líneas (estilo bandeja)
     * y el último mensaje (estilo chat de los SMS).
     */
    private fun textoDe(extras: Bundle): String {
        fun cs(k: String) = extras.getCharSequence(k)?.toString().orEmpty().trim()
        val titulo = cs(Notification.EXTRA_TITLE).ifEmpty { cs(Notification.EXTRA_TITLE_BIG) }
        val partes = mutableListOf(cs(Notification.EXTRA_BIG_TEXT).ifEmpty { cs(Notification.EXTRA_TEXT) })
        extras.getCharSequenceArray(Notification.EXTRA_TEXT_LINES)?.lastOrNull()?.let { partes += it.toString().trim() }
        try {
            @Suppress("DEPRECATION")
            val mensajes = extras.getParcelableArray(Notification.EXTRA_MESSAGES)
            (mensajes?.lastOrNull() as? Bundle)?.getCharSequence("text")?.let { partes += it.toString().trim() }
        } catch (_: Exception) {}
        val cuerpo = partes.filter { it.isNotEmpty() }.distinct()
        val base = (listOf(titulo) + cuerpo.take(1)).filter { it.isNotEmpty() }.distinct().joinToString(": ")
        if (Filtro.pareceMovimiento(base) || cuerpo.size < 2) return limpiar(base)
        // El texto normal no traía la plata: se prueba con las otras partes
        for (otra in cuerpo.drop(1)) {
            val t = listOf(titulo, otra).filter { it.isNotEmpty() }.joinToString(": ")
            if (Filtro.pareceMovimiento(t)) return limpiar(t)
        }
        return limpiar(base)
    }

    /** Avisos que Android marca como técnicos: progreso, música, alarmas, llamadas, estado del sistema. */
    private fun esDelCelular(n: Notification): Boolean = n.category in setOf(
        Notification.CATEGORY_SYSTEM, Notification.CATEGORY_PROGRESS, Notification.CATEGORY_TRANSPORT, Notification.CATEGORY_ALARM,
        Notification.CATEGORY_CALL, Notification.CATEGORY_SERVICE, Notification.CATEGORY_ERROR,
    )

    /** Juegos ("Recibiste $500 monedas") y apps de fábrica del celular. */
    private fun esJuegoOSistema(paquete: String): Boolean = try {
        @Suppress("DEPRECATION")
        val i = packageManager.getApplicationInfo(paquete, 0)
        i.category == ApplicationInfo.CATEGORY_GAME || i.flags and ApplicationInfo.FLAG_SYSTEM != 0
    } catch (_: Exception) { false }

    private fun limpiar(t: String) = t.replace(Regex("\\s+"), " ").trim()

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
