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
        archivo(c).writeText(recortada.toString())
    }

    @Synchronized
    fun encolar(c: Context, item: JSONObject) {
        val cola = leerCola(c)
        cola.put(item)
        guardarCola(c, cola)
    }

    fun pendientes(c: Context): Int = leerCola(c).length()

    /** Manda todo lo que esté en la cola, en orden. Se detiene si no hay internet (y programa un reintento). */
    fun enviarPendientes(c: Context, alTerminar: (() -> Unit)? = null) {
        val ctx = c.applicationContext
        hilo.execute {
            try {
                vaciarCola(ctx)
            } finally {
                alTerminar?.invoke()
            }
        }
    }

    private fun vaciarCola(c: Context) {
        if (!Config.conectado(c)) return
        while (true) {
            val cola = leerCola(c)
            if (cola.length() == 0) return
            val item = cola.getJSONObject(0)
            val r = try { post(c, item) } catch (_: Exception) { null }
            when {
                r == null || r.codigo >= 500 || r.codigo == 0 -> { programarReintento(c); return }
                r.codigo == 401 -> {
                    Config.marcarErrorLlave(c, r.json?.optString("error").orEmpty().ifBlank { "La llave ya no sirve. Conecta el celular otra vez desde Pilas." })
                    return
                }
                else -> {
                    val estado = r.json?.optString("estado").orEmpty()
                    val resumen = r.json?.optString("resumen").orEmpty().ifBlank { item.optString("texto").take(80) }
                    Config.anotarHistorial(c, item.optString("app"), resumen, estado.ifBlank { "error ${r.codigo}" })
                    quitarPrimero(c, item.optString("id"))
                }
            }
        }
    }

    @Synchronized
    private fun quitarPrimero(c: Context, id: String) {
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
        val job = JobInfo.Builder(1, ComponentName(c, ReintentoJob::class.java))
            .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
            .setBackoffCriteria(30_000, JobInfo.BACKOFF_POLICY_EXPONENTIAL)
            .setPersisted(true)
            .build()
        js.schedule(job)
    }
}
