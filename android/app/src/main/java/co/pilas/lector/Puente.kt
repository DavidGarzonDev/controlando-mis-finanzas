package co.pilas.lector

import android.app.KeyguardManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.service.notification.NotificationListenerService
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.webkit.JavascriptInterface
import org.json.JSONArray
import org.json.JSONObject

/**
 * Lo que la página de Pilas puede pedirle al celular, como window.PilasApp: la fila de notificaciones,
 * avisar, las copias, los permisos y el bloqueo con huella. Solo responde a la página de Pilas.
 */
class Puente(private val c: Context) {

    private fun permitido() = Motor.paginaPropia

    /** Lo que necesita pantalla (abrir Ajustes, pedir un permiso) solo funciona con la app a la vista. */
    private fun conPantalla(f: (MainActivity) -> Unit) {
        val a = MainActivity.visible ?: return
        if (permitido()) a.runOnUiThread { f(a) }
    }

    // ---------- La fila de notificaciones y los avisos ----------

    @JavascriptInterface
    fun lista() { if (permitido()) Motor.paginaLista() }

    @JavascriptInterface
    fun hecho(n: Int, bien: Boolean) { if (permitido()) Motor.hecho(n, bien) }

    @JavascriptInterface
    fun cola(): String = if (permitido() && Config.activo(c)) Cola.todas(c).toString() else "[]"

    @JavascriptInterface
    fun leida(id: String, estado: String, resumen: String, silenciar: Boolean) { if (permitido()) Cola.leida(c, id, estado, resumen, silenciar) }

    @JavascriptInterface
    fun fallo(id: String) { if (permitido()) Cola.fallo(c, id) }

    @JavascriptInterface
    fun avisar(aviso: String) { if (permitido()) try { Avisos.mostrar(c, JSONObject(aviso)) } catch (_: Exception) {} }

    @JavascriptInterface
    fun puedeAvisar(): Boolean = Avisos.puede(c)

    @JavascriptInterface
    fun pedirAvisar() = conPantalla { it.pedirPermisoDeAvisar() }

    /** ¿El celular está en modo oscuro? */
    @JavascriptInterface
    fun oscuro(): Boolean {
        val config = (MainActivity.visible ?: c).resources.configuration
        return config.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES
    }

    // ---------- Copias ----------

    @JavascriptInterface
    fun guardarRespaldo(json: String): Boolean = permitido() && Respaldo.guardar(c, json)

    @JavascriptInterface
    fun leerRespaldo(): String = if (permitido()) Respaldo.leer(c) else ""

    @JavascriptInterface
    fun infoRespaldo(): String = Respaldo.fecha(c).toString()

    @JavascriptInterface
    fun guardarArchivo(nombre: String, tipo: String, texto: String): Boolean = permitido() && Respaldo.enDescargas(c, nombre, tipo, texto)

    // ---------- Traer los datos de la Pilas de internet ----------

    /** La dirección que usaba esta app antes de tener todo en el celular ("" si nunca tuvo). */
    @JavascriptInterface
    fun sitioAnterior(): String = if (permitido()) Config.sitio(c) else ""

    @JavascriptInterface
    fun traerDe(sitio: String) = conPantalla { it.abrir(Intent(it, TraerActivity::class.java).putExtra("sitio", sitio)) }

    @JavascriptInterface
    fun leerTraido(): String = if (permitido()) try { TraerActivity.archivo(c).takeIf { it.exists() }?.readText().orEmpty() } catch (_: Exception) { "" } else ""

    @JavascriptInterface
    fun borrarTraido() { if (permitido()) TraerActivity.archivo(c).delete() }

    // ---------- Registro automático ----------

    @JavascriptInterface
    fun estado(): String {
        if (!permitido()) return "{}"
        val apps = JSONArray()
        Config.appsVistas(c).entries.sortedBy { it.value.lowercase() }.forEach { (paquete, nombre) ->
            apps.put(JSONObject().put("paquete", paquete).put("nombre", nombre).put("activa", !Config.apagada(c, paquete)))
        }
        val historial = JSONArray()
        Config.historial(c).take(8).forEach { historial.put(it) }
        return JSONObject()
            .put("version", Actualizador.nombreVersion(c))
            .put("modelo", "${Build.MANUFACTURER.replaceFirstChar { it.uppercase() }} ${Build.MODEL}".trim())
            .put("conectado", Config.activo(c))
            .put("permiso", permisoActivo(c))
            .put("pendientes", Cola.pendientes(c))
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

    /** Prende el registro automático (el parámetro lo usaba la versión con servidor). */
    @JavascriptInterface
    fun conectar(@Suppress("UNUSED_PARAMETER") llave: String): Boolean {
        if (!permitido()) return false
        Config.activar(c, true)
        Cola.procesar(c)
        return true
    }

    @JavascriptInterface
    fun desconectar() { if (permitido()) Config.activar(c, false) }

    @JavascriptInterface
    fun abrirPermiso() {
        conPantalla { it.abrirPermisoDeLeer() }
    }

    @JavascriptInterface
    fun abrirAjustesApp() {
        conPantalla { it.abrir(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${c.packageName}"))) }
    }

    @JavascriptInterface
    fun abrirBateria() {
        conPantalla { it.abrir(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)) }
    }

    @JavascriptInterface
    fun cambiarApp(paquete: String, activa: Boolean) {
        if (permitido()) Config.cambiarApagada(c, paquete, !activa)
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
        val pm = c.packageManager
        val comp = ComponentName(c, LectorService::class.java)
        try {
            pm.setComponentEnabledSetting(comp, PackageManager.COMPONENT_ENABLED_STATE_DISABLED, PackageManager.DONT_KILL_APP)
            pm.setComponentEnabledSetting(comp, PackageManager.COMPONENT_ENABLED_STATE_ENABLED, PackageManager.DONT_KILL_APP)
            NotificationListenerService.requestRebind(comp)
        } catch (_: Exception) {}
    }

    /** Xiaomi, Redmi, POCO, Huawei, Oppo, Vivo…: "Inicio automático", sin el cual el sistema no le pasa notificaciones. */
    @JavascriptInterface
    fun abrirInicioAutomatico() {
        val candidatos = listOf(
            ComponentName("com.miui.securitycenter", "com.miui.permcenter.autostart.AutoStartManagementActivity"),
            ComponentName("com.huawei.systemmanager", "com.huawei.systemmanager.startupmgr.ui.StartupNormalAppListActivity"),
            ComponentName("com.coloros.safecenter", "com.coloros.safecenter.permission.startup.StartupAppListActivity"),
            ComponentName("com.oppo.safe", "com.oppo.safe.permission.startup.StartupAppListActivity"),
            ComponentName("com.vivo.permissionmanager", "com.vivo.permissionmanager.activity.BgStartUpManagerActivity"),
            ComponentName("com.iqoo.secure", "com.iqoo.secure.ui.phoneoptimize.AddWhiteListActivity"),
        )
        conPantalla { a ->
            for (x in candidatos) {
                try { a.startActivity(Intent().setComponent(x).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); return@conPantalla } catch (_: Exception) {}
            }
            a.abrir(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${c.packageName}")))
        }
    }

    /** Una sola vez: permitir que Pilas instale sus propias actualizaciones. */
    @JavascriptInterface
    fun permitirActualizaciones() {
        conPantalla { it.abrir(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${c.packageName}"))) }
    }

    /** Busca ya una versión nueva; la página recibe "pilas-actualizacion" con lo que encontró. */
    @JavascriptInterface
    fun buscarActualizacion() {
        if (!permitido()) return
        Thread {
            val lista = Actualizador.buscar(c, forzar = true)
            val detalle = JSONObject().put("lista", lista).put("publicada", Actualizador.ultimaVista(c))
            Motor.decir("window.dispatchEvent(new CustomEvent('pilas-actualizacion',{detail:$detalle}))")
        }.start()
    }

    /** Instala ya la versión descargada (la app se cierra y vuelve a abrir actualizada). */
    @JavascriptInterface
    fun instalarActualizacion(): Boolean {
        if (!permitido()) return false
        return Actualizador.instalar(c, pedida = true)
    }

    @JavascriptInterface
    fun bloqueo(activo: Boolean) {
        if (permitido()) Config.cambiarBloqueo(c, activo)
    }

    /** La web cambió de tema (claro/oscuro): la barra de arriba toma el color nuevo. */
    @JavascriptInterface
    fun pintar() {
        conPantalla { it.pintarBarras() }
    }

    /** Lee una compra de mentiras (no se guarda) y la página muestra cómo quedaría. */
    @JavascriptInterface
    fun probar() { if (permitido()) Motor.pedir(c, "PilasLocal.probar()") }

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
