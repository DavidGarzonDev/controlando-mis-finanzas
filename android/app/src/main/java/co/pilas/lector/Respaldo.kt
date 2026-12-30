package co.pilas.lector

import android.content.ContentValues
import android.content.Context
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import java.io.File

/**
 * La copia de seguridad que Pilas guarda sola. Android la sube a tu cuenta de Google con sus copias
 * (solo esa carpeta: ver res/xml). Siempre queda también la del día anterior, por si la de hoy salió mal.
 */
object Respaldo {
    private fun carpeta(c: Context) = File(c.filesDir, "respaldo").apply { mkdirs() }
    private fun actual(c: Context) = File(carpeta(c), "pilas.json")
    private fun anterior(c: Context) = File(carpeta(c), "pilas-anterior.json")
    private const val DIA = 86_400_000L

    @Synchronized
    fun guardar(c: Context, json: String): Boolean = try {
        if (!sirve(json)) false else {
            val hoy = actual(c)
            val ayer = anterior(c)
            if (hoy.exists() && (!ayer.exists() || System.currentTimeMillis() - ayer.lastModified() > DIA)) {
                hoy.copyTo(ayer, overwrite = true)
            }
            val tmp = File(carpeta(c), "pilas.tmp")
            tmp.outputStream().use { it.write(json.toByteArray(Charsets.UTF_8)); it.fd.sync() }
            tmp.renameTo(hoy)
        }
    } catch (_: Exception) { false }

    @Synchronized
    fun leer(c: Context): String {
        for (f in listOf(actual(c), anterior(c))) {
            val t = try { if (f.exists()) f.readText() else "" } catch (_: Exception) { "" }
            if (sirve(t)) return t
        }
        return ""
    }

    fun fecha(c: Context): Long = actual(c).takeIf { it.exists() }?.lastModified() ?: 0

    private fun sirve(t: String) = t.startsWith("{\"pilas\":1") && t.trimEnd().endsWith("}")

    /** Deja un archivo en Descargas (en Android 9 o menos, en la carpeta de la app). */
    fun enDescargas(c: Context, nombre: String, tipo: String, texto: String): Boolean = try {
        val bytes = texto.toByteArray(Charsets.UTF_8)
        if (Build.VERSION.SDK_INT >= 29) {
            val r = c.contentResolver
            val datos = ContentValues().apply {
                put(MediaStore.Downloads.DISPLAY_NAME, nombre)
                put(MediaStore.Downloads.MIME_TYPE, tipo)
                put(MediaStore.Downloads.IS_PENDING, 1)
            }
            val uri = r.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, datos)!!
            r.openOutputStream(uri)!!.use { it.write(bytes) }
            r.update(uri, ContentValues().apply { put(MediaStore.Downloads.IS_PENDING, 0) }, null, null)
        } else {
            File(c.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS)!!, nombre).writeBytes(bytes)
        }
        true
    } catch (_: Exception) { false }
}
