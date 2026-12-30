package co.pilas.lector

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/**
 * La fila de notificaciones por leer: un archivo en el celular. Una notificación solo sale de la fila
 * cuando Pilas ya la leyó y la dejó guardada; si el celular se apaga en la mitad, se vuelve a leer (y no se duplica).
 */
object Cola {
    private const val MAX_COLA = 300

    private fun archivo(c: Context) = File(c.filesDir, "cola.json")

    @Synchronized
    fun todas(c: Context): JSONArray =
        try { JSONArray(archivo(c).takeIf { it.exists() }?.readText() ?: "[]") } catch (_: Exception) { JSONArray() }

    @Synchronized
    private fun guardar(c: Context, cola: JSONArray) {
        val recortada = JSONArray()
        for (i in maxOf(0, cola.length() - MAX_COLA) until cola.length()) recortada.put(cola.get(i))
        // Se escribe aparte y se cambia de una: si el celular se apaga a mitad, no se pierde la fila
        val tmp = File(c.filesDir, "cola.tmp")
        tmp.writeText(recortada.toString())
        if (!tmp.renameTo(archivo(c))) archivo(c).writeText(recortada.toString())
    }

    @Synchronized
    fun agregar(c: Context, item: JSONObject) = guardar(c, todas(c).put(item))

    fun pendientes(c: Context): Int = todas(c).length()

    /** Pilas ya la leyó: sale de la fila y queda en "Lo último". */
    @Synchronized
    fun leida(c: Context, id: String, estado: String, resumen: String, silenciar: Boolean) {
        val item = sacar(c, id) ?: return
        Config.anotarHistorial(c, item.optString("app"), resumen.ifBlank { item.optString("texto").take(80) }, estado)
        // "No leer más esta app" (se prende otra vez en la lista de apps)
        if (silenciar) Config.cambiarApagada(c, item.optString("paquete"), true)
    }

    /** No se pudo leer: se deja para después. Tras muchos intentos y 3 días se descarta, y queda anotado. */
    @Synchronized
    fun fallo(c: Context, id: String) {
        val cola = todas(c)
        val x = (0 until cola.length()).map { cola.getJSONObject(it) }.firstOrNull { it.optString("id") == id } ?: return
        val n = x.optInt("intentos") + 1
        x.put("intentos", n)
        guardar(c, cola)
        if (n >= 20 && System.currentTimeMillis() - x.optLong("cuando") > 3 * 86_400_000L) leida(c, id, "error", "", false)
    }

    private fun sacar(c: Context, id: String): JSONObject? {
        val cola = todas(c)
        val nueva = JSONArray()
        var sacada: JSONObject? = null
        for (i in 0 until cola.length()) {
            val x = cola.getJSONObject(i)
            if (sacada == null && x.optString("id") == id) sacada = x else nueva.put(x)
        }
        if (sacada != null) guardar(c, nueva)
        return sacada
    }

    /** Le pide a Pilas que lea la fila. Si algo falla, Android lo vuelve a intentar más tarde. */
    fun procesar(c: Context) {
        if (!Config.activo(c) || pendientes(c) == 0) return
        Tareas.reintentar(c)
        Motor.pedir(c, "PilasLocal.cola()", unica = true)
    }
}
