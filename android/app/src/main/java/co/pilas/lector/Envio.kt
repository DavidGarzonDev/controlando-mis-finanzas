package co.pilas.lector

import android.app.job.JobInfo
import android.app.job.JobScheduler
import android.content.ComponentName
import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

/**
 * Manda las notificaciones a tu Pilas. Si no hay señal, quedan en una cola (un archivo en el celular)
 * y se reintentan cuando vuelva el internet. El servidor no duplica: cada una lleva su id.
 */
object Envio {
    private const val MAX_COLA = 300
    private val hilo = Executors.newSingleThreadExecutor()

    data class Respuesta(val codigo: Int, val json: JSONObject?)

    private fun archivo(c: Context) = File(c.filesDir, "cola.json")

    @Synchronized
    private fun leerCola(c: Context): JSONArray =
        try { JSONArray(archivo(c).takeIf { it.exists() }?.readText() ?: "[]") } catch (_: Exception) { JSONArray() }

    @Synchronized
    private fun guardarCola(c: Context, cola: JSONArray) {
        val recortada = JSONArray()
        val desde = maxOf(0, cola.length() - MAX_COLA)
        for (i in desde until cola.length()) recortada.put(cola.get(i))
        // Se escribe aparte y se cambia de una: si el celular se apaga a mitad, no se pierde la cola
        val tmp = File(c.filesDir, "cola.tmp")
        tmp.writeText(recortada.toString())
        if (!tmp.renameTo(archivo(c))) archivo(c).writeText(recortada.toString())
    }

    @Synchronized
    fun encolar(c: Context, item: JSONObject) {
        val cola = leerCola(c)
        cola.put(item)
        guardarCola(c, cola)
    }

    fun pendientes(c: Context): Int = leerCola(c).length()

    /**
     * Manda todo lo que esté en la cola, en orden. Si algo falla, queda guardado y se reintenta después.
     * programar = false cuando ya lo llamó el reintento: Android lo repite solo, cada vez más espaciado.
     */
    fun enviarPendientes(c: Context, programar: Boolean = true, alTerminar: (() -> Unit)? = null) {
        val ctx = c.applicationContext
        hilo.execute {
            try {
                if (!vaciarCola(ctx) && programar) programarReintento(ctx)
            } finally {
                alTerminar?.invoke()
            }
        }
    }

    /** Solo estas respuestas significan "ya la recibí". Todo lo demás (404, 429, 500, una página de error) se reintenta. */
    private fun recibida(r: Respuesta) = (r.codigo in 200..299 && r.json != null) || r.codigo == 400

    /** false si quedó algo por reintentar. */
    private fun vaciarCola(c: Context): Boolean {
        if (!Config.conectado(c)) return true
        val cola = leerCola(c)
        var fallas = 0
        for (i in 0 until cola.length()) {
            val item = cola.getJSONObject(i)
            val id = item.optString("id")
            val r = try { post(c, item) } catch (_: Exception) { null }
            if (r == null || r.codigo <= 0) return false // sin internet: no tiene caso probar las demás
            if (r.codigo == 401 && r.json != null) {
                Config.marcarErrorLlave(c, r.json.optString("error").ifBlank { "La llave ya no sirve. Conecta el celular otra vez desde Pilas." })
                return true
            }
            if (recibida(r)) {
                val estado = r.json?.optString("estado").orEmpty()
                val resumen = r.json?.optString("resumen").orEmpty().ifBlank { item.optString("texto").take(80) }
                Config.anotarHistorial(c, item.optString("app"), resumen, estado.ifBlank { "error ${r.codigo}" })
                // "No leer más esta app": desde ahora ni siquiera sale del celular (se prende otra vez en la lista de apps)
                if (r.json?.optBoolean("silenciar") == true) Config.cambiarApagada(c, item.optString("paquete"), true)
                quitar(c, id)
                fallas = 0
                continue
            }
            // El servidor está caído o esta no la pudo procesar: se deja y se sigue, para que una sola no tranque la fila
            if (anotarIntento(c, id)) Config.anotarHistorial(c, item.optString("app"), item.optString("texto").take(80), "error ${r.codigo}")
            if (r.codigo == 429 || ++fallas >= 3) return false
        }
        return leerCola(c).length() == 0
    }

    /** Suma un intento. Después de muchos y de 3 días se descarta (true). */
    @Synchronized
    private fun anotarIntento(c: Context, id: String): Boolean {
        val cola = leerCola(c)
        for (i in 0 until cola.length()) {
            val x = cola.getJSONObject(i)
            if (x.optString("id") != id) continue
            val n = x.optInt("intentos") + 1
            if (n >= 20 && System.currentTimeMillis() - x.optLong("cuando") > 3 * 86_400_000L) { quitar(c, id); return true }
            x.put("intentos", n)
            guardarCola(c, cola)
            return false
        }
        return false
    }

    @Synchronized
    private fun quitar(c: Context, id: String) {
        val cola = leerCola(c)
        val nueva = JSONArray()
        var quitado = false
        for (i in 0 until cola.length()) {
            val x = cola.getJSONObject(i)
            if (!quitado && x.optString("id") == id) { quitado = true; continue }
            nueva.put(x)
        }
        guardarCola(c, nueva)
    }

    /** POST a /api/notificacion con la llave del celular. Devuelve el código HTTP y el JSON de respuesta. */
    fun post(c: Context, cuerpo: JSONObject): Respuesta {
        val url = URL("${Config.sitio(c)}/api/notificacion")
        val con = url.openConnection() as HttpURLConnection
        try {
            con.requestMethod = "POST"
            con.connectTimeout = 15_000
            con.readTimeout = 30_000
            con.doOutput = true
            con.setRequestProperty("Content-Type", "application/json; charset=utf-8")
            con.setRequestProperty("Authorization", "Bearer ${Config.llave(c)}")
            con.outputStream.use { it.write(cuerpo.toString().toByteArray(Charsets.UTF_8)) }
            val codigo = con.responseCode
            val texto = (if (codigo < 400) con.inputStream else con.errorStream)?.bufferedReader()?.use { it.readText() }.orEmpty()
            val json = try { JSONObject(texto) } catch (_: Exception) { null }
            return Respuesta(codigo, json)
        } finally {
            con.disconnect()
        }
    }

    /** Pide a Android que vuelva a intentar cuando haya internet (aunque la app esté cerrada). */
    fun programarReintento(c: Context) {
        val js = c.getSystemService(JobScheduler::class.java) ?: return
        if (js.getPendingJob(1) != null) return // ya hay uno: volver a pedirlo reinicia la espera y gastaría batería
        val job = JobInfo.Builder(1, ComponentName(c, ReintentoJob::class.java))
            .setMinimumLatency(20_000)
            .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
            .setBackoffCriteria(30_000, JobInfo.BACKOFF_POLICY_EXPONENTIAL)
            .setPersisted(true)
            .build()
        js.schedule(job)
    }
}
