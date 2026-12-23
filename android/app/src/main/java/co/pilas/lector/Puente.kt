package co.pilas.lector

import android.app.KeyguardManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.service.notification.NotificationListenerService
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.webkit.JavascriptInterface
import org.json.JSONArray
import org.json.JSONObject

/**
 * Lo que la página de Pilas (abierta dentro de la app) puede pedirle al celular, como window.PilasApp:
 * ver si el registro automático está activo, activarlo con la llave que crea la web, abrir el permiso,
 * apagar una app, probar, y el bloqueo con huella. Solo responde si la página es TU Pilas.
 */
class Puente(private val act: MainActivity) {

    private fun permitido() = act.paginaPropia

    @JavascriptInterface
    fun estado(): String {
        if (!permitido()) return "{}"
        val c: Context = act
        val apps = JSONArray()
        Config.appsVistas(c).entries.sortedBy { it.value.lowercase() }.forEach { (paquete, nombre) ->
            apps.put(JSONObject().put("paquete", paquete).put("nombre", nombre).put("activa", !Config.apagada(c, paquete)))
        }
        val historial = JSONArray()
        Config.historial(c).take(8).forEach { historial.put(it) }
        return JSONObject()
            .put("version", act.version())
            .put("modelo", "${Build.MANUFACTURER.replaceFirstChar { it.uppercase() }} ${Build.MODEL}".trim())
            .put("conectado", Config.conectado(c))
            .put("errorLlave", Config.errorLlave(c))
            .put("permiso", permisoActivo(c))
            .put("pendientes", Envio.pendientes(c))
            .put("escuchando", LectorService.activo != null)
            .put("vistas", Config.notificacionesVistas(c))
            .put("ultimaVista", Config.ultimaNotificacion(c))
            .put("lectorDesde", Config.lectorConectado(c))
            .put("fabricante", Build.MANUFACTURER.lowercase())
            .put("diagnostico", diagnostico(c))
            .put("versionCodigo", Actualizador.versionActual(c))
            .put("actualizacion", JSONObject()
                .put("puedeInstalar", Actualizador.puedeInstalar(c))
                .put("publicada", Actualizador.ultimaVista(c))
                .put("descargada", Actualizador.descargada(c)))
            .put("bloqueo", Config.bloqueo(c))
            .put("bloqueoDisponible", bloqueoDisponible(c))
            .put("apps", apps)
            .put("historial", historial)
            .toString()
    }

    /** La web creó una llave para este celular: desde ahora las notificaciones de plata van a tu Pilas. */
    @JavascriptInterface
    fun conectar(llave: String): Boolean {
        if (!permitido() || llave.length < 20) return false
        Config.guardar(act, Config.sitio(act), llave)
        Envio.enviarPendientes(act)
        return true
    }

    @JavascriptInterface
    fun desconectar() {
        if (permitido()) Config.desconectar(act, soloLlave = true)
    }

    @JavascriptInterface
    fun abrirPermiso() {
        if (permitido()) act.runOnUiThread { act.abrir(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)) }
    }

    @JavascriptInterface
    fun abrirAjustesApp() {
        if (permitido()) act.runOnUiThread { act.abrir(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${act.packageName}"))) }
    }

    @JavascriptInterface
    fun abrirBateria() {
        if (permitido()) act.runOnUiThread { act.abrir(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)) }
    }

    @JavascriptInterface
    fun cambiarApp(paquete: String, activa: Boolean) {
        if (permitido()) Config.cambiarApagada(act, paquete, !activa)
    }

    /** Lee las notificaciones que ya están en la barra. -1 si Android no tiene conectado el lector. */
    @JavascriptInterface
    fun leerActuales(): Int {
        if (!permitido()) return -1
        return LectorService.activo?.leerActivas() ?: -1
    }

    /** Pide a Android que vuelva a conectar el lector (apaga y prende el servicio). */
    @JavascriptInterface
    fun reiniciarLector() {
        if (!permitido()) return
        val pm = act.packageManager
        val comp = ComponentName(act, LectorService::class.java)
        try {
            pm.setComponentEnabledSetting(comp, PackageManager.COMPONENT_ENABLED_STATE_DISABLED, PackageManager.DONT_KILL_APP)
            pm.setComponentEnabledSetting(comp, PackageManager.COMPONENT_ENABLED_STATE_ENABLED, PackageManager.DONT_KILL_APP)
            NotificationListenerService.requestRebind(comp)
        } catch (_: Exception) {}
    }

    /** Xiaomi, Redmi, POCO, Huawei, Oppo, Vivo…: "Inicio automático", sin el cual el sistema no le pasa notificaciones. */
    @JavascriptInterface
    fun abrirInicioAutomatico() {
        if (!permitido()) return
        val candidatos = listOf(
            ComponentName("com.miui.securitycenter", "com.miui.permcenter.autostart.AutoStartManagementActivity"),
            ComponentName("com.huawei.systemmanager", "com.huawei.systemmanager.startupmgr.ui.StartupNormalAppListActivity"),
            ComponentName("com.coloros.safecenter", "com.coloros.safecenter.permission.startup.StartupAppListActivity"),
            ComponentName("com.oppo.safe", "com.oppo.safe.permission.startup.StartupAppListActivity"),
            ComponentName("com.vivo.permissionmanager", "com.vivo.permissionmanager.activity.BgStartUpManagerActivity"),
            ComponentName("com.iqoo.secure", "com.iqoo.secure.ui.phoneoptimize.AddWhiteListActivity"),
        )
        act.runOnUiThread {
            for (c in candidatos) {
                try { act.startActivity(Intent().setComponent(c).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); return@runOnUiThread } catch (_: Exception) {}
            }
            act.abrir(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${act.packageName}")))
        }
    }

    /** Una sola vez: permitir que Pilas instale sus propias actualizaciones. */
    @JavascriptInterface
    fun permitirActualizaciones() {
        if (!permitido() || Build.VERSION.SDK_INT < 26) return
        act.runOnUiThread { act.abrir(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${act.packageName}"))) }
    }

    /** Busca ya una versión nueva; la página recibe "pilas-actualizacion" con lo que encontró. */
    @JavascriptInterface
    fun buscarActualizacion() {
        if (!permitido()) return
        val app = act.applicationContext
        Thread {
            val lista = Actualizador.buscar(app, forzar = true)
            act.avisarPagina("pilas-actualizacion", JSONObject().put("lista", lista).put("publicada", Actualizador.ultimaVista(app)))
        }.start()
    }

    /** Instala ya la versión descargada (la app se cierra y vuelve a abrir actualizada). */
    @JavascriptInterface
    fun instalarActualizacion(): Boolean {
        if (!permitido()) return false
        return Actualizador.instalar(act.applicationContext, pedida = true)
    }

    @JavascriptInterface
    fun bloqueo(activo: Boolean) {
        if (permitido()) Config.cambiarBloqueo(act, activo)
    }

    /** La web cambió de tema (claro/oscuro): la barra de arriba toma el color nuevo. */
    @JavascriptInterface
    fun pintar() {
        act.runOnUiThread { act.pintarBarras() }
    }

    /** Manda una compra de mentiras (no se guarda) y le cuenta a la página cómo la leyó tu Pilas. */
    @JavascriptInterface
    fun probar() {
        if (!permitido()) return
        Thread {
            val r = try {
                Envio.post(act, JSONObject().put("texto", "Pagaste \$1.000 en PRUEBA PILAS").put("app", "Prueba").put("prueba", true))
            } catch (_: Exception) { null }
            val detalle = JSONObject()
                .put("ok", r != null && r.codigo in 200..299)
                .put("codigo", r?.codigo ?: 0)
                .put("resumen", r?.json?.optString("resumen").orEmpty())
            if (r?.codigo == 401) Config.marcarErrorLlave(act, "Esa llave ya no existe. Activa el registro otra vez.")
            act.avisarPagina("pilas-prueba", detalle)
        }.start()
    }

    private fun diagnostico(c: Context): JSONArray {
        val d = Config.diagnostico(c)
        val lista = d.keys().asSequence().map { p -> p to d.getJSONObject(p) }.sortedByDescending { it.second.optLong("ultima") }.take(15)
        val out = JSONArray()
        val pm = c.packageManager
        for ((paquete, x) in lista) {
            val nombre = try {
                @Suppress("DEPRECATION")
                pm.getApplicationLabel(pm.getApplicationInfo(paquete, 0)).toString()
            } catch (_: Exception) { paquete }
            out.put(JSONObject(x.toString()).put("paquete", paquete).put("nombre", nombre))
        }
        return out
    }

    companion object {
        fun permisoActivo(c: Context): Boolean {
            val activos = Settings.Secure.getString(c.contentResolver, "enabled_notification_listeners").orEmpty()
            val yo = ComponentName(c, LectorService::class.java).flattenToString()
            return activos.split(":").any { it == yo }
        }

        /** Bloqueo con huella/rostro/PIN: Android 11+ con el celular protegido. */
        fun bloqueoDisponible(c: Context): Boolean =
            Build.VERSION.SDK_INT >= 30 && (c.getSystemService(KeyguardManager::class.java)?.isDeviceSecure == true)
    }
}
