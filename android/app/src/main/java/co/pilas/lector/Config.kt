package co.pilas.lector

import android.content.Context
import android.content.SharedPreferences
import android.net.Uri
import org.json.JSONArray
import org.json.JSONObject

/** Lo que la app recuerda: a qué Pilas manda, su llave, las apps apagadas y lo último que pasó. */
object Config {
    private const val ARCHIVO = "pilas"
    private const val MAX_HISTORIAL = 40
    private const val MAX_VISTAS = 600

    fun prefs(c: Context): SharedPreferences = c.getSharedPreferences(ARCHIVO, Context.MODE_PRIVATE)

    fun sitio(c: Context): String = prefs(c).getString("sitio", "") ?: ""
    fun llave(c: Context): String = prefs(c).getString("llave", "") ?: ""
    fun conectado(c: Context): Boolean = sitio(c).isNotBlank() && llave(c).isNotBlank()

    fun guardar(c: Context, sitio: String, llave: String) {
        prefs(c).edit().putString("sitio", sitio.trimEnd('/')).putString("llave", llave).putString("error_llave", "").apply()
    }

    /** Olvida la llave del registro automático (y, si no es soloLlave, también la dirección de tu Pilas). */
    fun desconectar(c: Context, soloLlave: Boolean = false) {
        val e = prefs(c).edit().remove("llave").putString("error_llave", "")
        if (!soloLlave) e.remove("sitio")
        e.apply()
    }

    fun tieneSitio(c: Context): Boolean = sitio(c).startsWith("https://")
    fun guardarSitio(c: Context, sitio: String) = prefs(c).edit().putString("sitio", sitio.trimEnd('/')).apply()

    /** "tu-pilas.vercel.app", "https://tu-pilas.vercel.app/entrar" → "https://tu-pilas.vercel.app" */
    fun normalizarSitio(texto: String): String? {
        val t = texto.trim().removeSuffix("/")
        if (t.isEmpty()) return null
        val conEsquema = if (t.startsWith("http://") || t.startsWith("https://")) t.replaceFirst("http://", "https://") else "https://$t"
        val uri = Uri.parse(conEsquema)
        val host = uri.host ?: return null
        if (!host.contains('.') || host.contains(' ')) return null
        return "https://$host" + (if (uri.port > 0) ":${uri.port}" else "")
    }

    // ---------- ¿Android le está pasando notificaciones al lector? (solo cuentas y horas, nunca el texto) ----------
    fun marcarLector(c: Context) = prefs(c).edit().putLong("lector_conectado", System.currentTimeMillis()).apply()
    fun lectorConectado(c: Context): Long = prefs(c).getLong("lector_conectado", 0)
    fun contarNotificacion(c: Context) {
        val p = prefs(c)
        p.edit().putLong("ultima_notificacion", System.currentTimeMillis()).putLong("notificaciones_vistas", p.getLong("notificaciones_vistas", 0) + 1).apply()
    }
    /** Por app: cuántas notificaciones vio, cuántas con plata, cuántas mandó y por qué no mandó la última. */
    @Synchronized
    fun diagnosticar(c: Context, paquete: String, motivo: String, conPlata: Boolean = false, enviada: Boolean = false) {
        val o = try { JSONObject(prefs(c).getString("diagnostico", "{}") ?: "{}") } catch (_: Exception) { JSONObject() }
        val d = o.optJSONObject(paquete) ?: JSONObject()
        d.put("vistas", d.optInt("vistas") + 1)
        if (conPlata) d.put("plata", d.optInt("plata") + 1)
        if (enviada) d.put("enviadas", d.optInt("enviadas") + 1)
        d.put("motivo", motivo).put("ultima", System.currentTimeMillis())
        o.put(paquete, d)
        // Solo las 40 apps más recientes
        if (o.length() > 40) {
            val vieja = o.keys().asSequence().minByOrNull { o.optJSONObject(it)?.optLong("ultima") ?: 0L }
            if (vieja != null) o.remove(vieja)
        }
        prefs(c).edit().putString("diagnostico", o.toString()).apply()
    }

    fun diagnostico(c: Context): JSONObject = try { JSONObject(prefs(c).getString("diagnostico", "{}") ?: "{}") } catch (_: Exception) { JSONObject() }

    fun ultimaNotificacion(c: Context): Long = prefs(c).getLong("ultima_notificacion", 0)
    fun notificacionesVistas(c: Context): Long = prefs(c).getLong("notificaciones_vistas", 0)

    // ---------- Bloqueo con huella al abrir la app ----------
    fun bloqueo(c: Context): Boolean = prefs(c).getBoolean("bloqueo", true)
    fun cambiarBloqueo(c: Context, activo: Boolean) = prefs(c).edit().putBoolean("bloqueo", activo).apply()

    /** "pilas://conectar?u=https://…&k=pil_…" → (sitio, llave). Acepta el enlace pegado con espacios alrededor. */
    fun leerEnlace(texto: String): Pair<String, String>? {
        val limpio = texto.trim()
        if (!limpio.startsWith("pilas://")) return null
        val uri = Uri.parse(limpio)
        val sitio = uri.getQueryParameter("u")?.trim().orEmpty()
        val llave = uri.getQueryParameter("k")?.trim().orEmpty()
        if (!sitio.startsWith("https://") || llave.length < 20) return null
        return sitio to llave
    }

    /** La llave dejó de servir (la borraste en la web): se avisa en la pantalla. */
    fun errorLlave(c: Context): String = prefs(c).getString("error_llave", "") ?: ""
    fun marcarErrorLlave(c: Context, mensaje: String) = prefs(c).edit().putString("error_llave", mensaje).apply()

    // ---------- Apps: cuáles han mandado movimientos y cuáles apagaste ----------

    fun appsVistas(c: Context): Map<String, String> {
        val o = JSONObject(prefs(c).getString("apps", "{}") ?: "{}")
        return o.keys().asSequence().associateWith { o.optString(it) }
    }

    fun anotarApp(c: Context, paquete: String, nombre: String) {
        val o = JSONObject(prefs(c).getString("apps", "{}") ?: "{}")
        if (o.optString(paquete) == nombre) return
        o.put(paquete, nombre)
        prefs(c).edit().putString("apps", o.toString()).apply()
    }

    fun apagada(c: Context, paquete: String): Boolean = prefs(c).getStringSet("apagadas", emptySet())?.contains(paquete) == true

    fun cambiarApagada(c: Context, paquete: String, apagada: Boolean) {
        val actual = prefs(c).getStringSet("apagadas", emptySet())?.toMutableSet() ?: mutableSetOf()
        if (apagada) actual.add(paquete) else actual.remove(paquete)
        // Prenderla a mano dice "esta sí": se lee aunque no sea de un banco
        val si = permitidas(c)
        if (apagada) si.remove(paquete) else si.put(paquete, System.currentTimeMillis())
        prefs(c).edit().putStringSet("apagadas", actual).putString("permitidas", si.toString()).apply()
    }

    private fun permitidas(c: Context) = try { JSONObject(prefs(c).getString("permitidas", "{}") ?: "{}") } catch (_: Exception) { JSONObject() }

    /** Cuándo prendiste esa app a mano (0 = nunca). */
    fun permitidaDesde(c: Context, paquete: String): Long = permitidas(c).optLong(paquete, 0)

    // ---------- Notificaciones ya vistas (Android a veces muestra la misma dos veces) ----------

    @Synchronized
    fun yaVista(c: Context, id: String): Boolean {
        val lista = JSONArray(prefs(c).getString("vistas", "[]") ?: "[]")
        for (i in 0 until lista.length()) if (lista.optString(i) == id) return true
        lista.put(id)
        val recortada = JSONArray()
        val desde = maxOf(0, lista.length() - MAX_VISTAS)
        for (i in desde until lista.length()) recortada.put(lista.optString(i))
        prefs(c).edit().putString("vistas", recortada.toString()).apply()
        return false
    }

    // ---------- Historial para mostrar en la pantalla ----------

    @Synchronized
    fun anotarHistorial(c: Context, app: String, resumen: String, estado: String) {
        val lista = JSONArray(prefs(c).getString("historial", "[]") ?: "[]")
        val nueva = JSONArray()
        nueva.put(JSONObject().put("fecha", System.currentTimeMillis()).put("app", app).put("resumen", resumen).put("estado", estado))
        for (i in 0 until minOf(lista.length(), MAX_HISTORIAL - 1)) nueva.put(lista.get(i))
        prefs(c).edit().putString("historial", nueva.toString()).apply()
    }

    fun historial(c: Context): List<JSONObject> {
        val lista = JSONArray(prefs(c).getString("historial", "[]") ?: "[]")
        return (0 until lista.length()).map { lista.getJSONObject(it) }
    }
}
