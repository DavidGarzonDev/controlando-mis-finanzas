package co.pilas.lector

import android.app.PendingIntent
import android.app.job.JobInfo
import android.app.job.JobScheduler
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageInstaller
import android.content.pm.PackageManager
import android.os.Build
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

/**
 * La app se actualiza sola: busca la última versión publicada en GitHub (Releases), la descarga,
 * revisa que esté firmada con la MISMA llave que la app instalada (si no, no la instala) y la instala.
 * En Android 12+ la instala sin preguntar desde la segunda vez; la primera, Android pide confirmar una vez.
 * Instala cuando sales de la app (o en segundo plano), para no cerrártela mientras la usas.
 */
object Actualizador {
    /** Repositorio donde se publica la app. Si haces un fork, cámbialo por el tuyo. */
    const val REPO = "DavidGarzonDev/controlando-mis-finanzas"
    private const val ARCHIVO = "pilas-android.apk"
    private const val CADA = 6 * 3_600_000L
    private const val JOB_ID = 2

    private fun prefs(c: Context) = Config.prefs(c)
    private fun apk(c: Context) = File(c.cacheDir, "actualizacion.apk")

    fun versionActual(c: Context): Long = try {
        val i: PackageInfo = c.packageManager.getPackageInfo(c.packageName, 0)
        if (Build.VERSION.SDK_INT >= 28) i.longVersionCode else @Suppress("DEPRECATION") i.versionCode.toLong()
    } catch (_: Exception) { 0 }

    fun nombreVersion(c: Context): String = try { c.packageManager.getPackageInfo(c.packageName, 0).versionName ?: "" } catch (_: Exception) { "" }

    /** La versión de prueba ("Pilas prueba") se actualiza desde su propia publicación, no desde la oficial. */
    private fun publicacion(c: Context) = if (c.packageName.endsWith(".prueba")) "tags/android-prueba" else "latest"

    fun ultimaVista(c: Context): Long = prefs(c).getLong("version_publicada", 0)
    fun puedeInstalar(c: Context): Boolean = Build.VERSION.SDK_INT < 26 || c.packageManager.canRequestPackageInstalls()
    fun descargada(c: Context): Boolean = apk(c).exists() && prefs(c).getLong("version_descargada", 0) > versionActual(c)

    /** Revisa en Android cada 12 horas (con internet), aunque la app esté cerrada. */
    fun programar(c: Context) {
        val js = c.getSystemService(JobScheduler::class.java) ?: return
        if (js.getPendingJob(JOB_ID) != null) return
        js.schedule(
            JobInfo.Builder(JOB_ID, ComponentName(c, ActualizacionJob::class.java))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setPeriodic(12 * 3_600_000L)
                .setPersisted(true)
                .build(),
        )
    }

    /**
     * Busca una versión nueva y la deja descargada. Devuelve true si hay una lista para instalar.
     * forzar: ignora el "cada 6 horas". Corre en un hilo aparte (hace internet).
     */
    fun buscar(c: Context, forzar: Boolean = false): Boolean {
        val ahora = System.currentTimeMillis()
        if (!forzar && ahora - prefs(c).getLong("ultima_busqueda", 0) < CADA) return descargada(c)
        prefs(c).edit().putLong("ultima_busqueda", ahora).apply()
        return try {
            val con = URL("https://api.github.com/repos/$REPO/releases/${publicacion(c)}").openConnection() as HttpURLConnection
            con.setRequestProperty("Accept", "application/vnd.github+json")
            con.setRequestProperty("User-Agent", "Pilas-Android")
            con.connectTimeout = 15_000
            con.readTimeout = 20_000
            if (con.responseCode != 200) return descargada(c)
            val j = JSONObject(con.inputStream.bufferedReader().use { it.readText() })
            con.disconnect()
            // "Pilas para Android 1.0.12" → 12 (es el versionCode con el que se compiló)
            val codigo = Regex("""(\d+)$""").find(j.optString("name"))?.value?.toLongOrNull() ?: return descargada(c)
            prefs(c).edit().putLong("version_publicada", codigo).apply()
            if (codigo <= versionActual(c)) { apk(c).delete(); return false }
            if (descargada(c) && prefs(c).getLong("version_descargada", 0) >= codigo) return true
            val assets = j.optJSONArray("assets") ?: return false
            val url = (0 until assets.length()).map { assets.getJSONObject(it) }
                .firstOrNull { it.optString("name") == ARCHIVO }?.optString("browser_download_url") ?: return false
            val destino = apk(c)
            val tmp = File(c.cacheDir, "actualizacion.tmp")
            (URL(url).openConnection() as HttpURLConnection).run {
                setRequestProperty("User-Agent", "Pilas-Android")
                connectTimeout = 15_000
                readTimeout = 60_000
                instanceFollowRedirects = true
                inputStream.use { entrada -> tmp.outputStream().use { entrada.copyTo(it) } }
                disconnect()
            }
            if (!mismaFirma(c, tmp)) { tmp.delete(); return false }
            tmp.renameTo(destino)
            prefs(c).edit().putLong("version_descargada", codigo).apply()
            true
        } catch (_: Exception) {
            descargada(c)
        }
    }

    /** Solo se instala si el APK es de Pilas, más nuevo y firmado con la misma llave que la app instalada. */
    private fun mismaFirma(c: Context, archivo: File): Boolean {
        val pm = c.packageManager
        val nueva = if (Build.VERSION.SDK_INT >= 28) pm.getPackageArchiveInfo(archivo.path, PackageManager.GET_SIGNING_CERTIFICATES)
        else @Suppress("DEPRECATION") pm.getPackageArchiveInfo(archivo.path, PackageManager.GET_SIGNATURES)
        if (nueva == null || nueva.packageName != c.packageName) return false
        val actual = if (Build.VERSION.SDK_INT >= 28) pm.getPackageInfo(c.packageName, PackageManager.GET_SIGNING_CERTIFICATES)
        else @Suppress("DEPRECATION") pm.getPackageInfo(c.packageName, PackageManager.GET_SIGNATURES)
        return huellas(nueva).isNotEmpty() && huellas(nueva) == huellas(actual)
    }

    private fun huellas(i: PackageInfo): Set<String> {
        val firmas = if (Build.VERSION.SDK_INT >= 28) i.signingInfo?.apkContentsSigners?.toList().orEmpty()
        else @Suppress("DEPRECATION") i.signatures?.toList().orEmpty()
        return firmas.map { s -> MessageDigest.getInstance("SHA-256").digest(s.toByteArray()).joinToString("") { "%02x".format(it) } }.toSet()
    }

    /** Instala la versión descargada. En Android 12+ sin preguntar (cuando Android lo permite). */
    fun instalar(c: Context, pedida: Boolean = false): Boolean {
        val archivo = apk(c)
        // Dijiste "Cancelar" hace poco: no se insiste hasta mañana (salvo que la pidas tú)
        if (!pedida && System.currentTimeMillis() < prefs(c).getLong("actualizar_despues", 0)) return false
        if (!descargada(c) || !puedeInstalar(c)) return false
        return try {
            val pi = c.packageManager.packageInstaller
            val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
            params.setAppPackageName(c.packageName)
            if (Build.VERSION.SDK_INT >= 31) params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
            val id = pi.createSession(params)
            pi.openSession(id).use { s ->
                archivo.inputStream().use { entrada -> s.openWrite("pilas.apk", 0, archivo.length()).use { salida -> entrada.copyTo(salida); s.fsync(salida) } }
                val aviso = PendingIntent.getBroadcast(
                    c, 0, Intent(c, ResultadoInstalacion::class.java),
                    PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0),
                )
                s.commit(aviso.intentSender)
            }
            true
        } catch (_: Exception) {
            false
        }
    }

    /** Android pidió confirmar la instalación (la primera vez): se guarda para mostrarla al abrir la app. */
    fun guardarConfirmacion(c: Context, i: Intent?) {
        confirmacion = i
        prefs(c).edit().putBoolean("confirmar_actualizacion", i != null).apply()
    }

    @Volatile
    var confirmacion: Intent? = null
        private set
}

/** Android avisa cómo terminó la instalación. */
class ResultadoInstalacion : BroadcastReceiver() {
    override fun onReceive(c: Context, i: Intent) {
        when (i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
            PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                @Suppress("DEPRECATION")
                val confirmar = i.getParcelableExtra<Intent>(Intent.EXTRA_INTENT)
                Actualizador.guardarConfirmacion(c, confirmar)
                // Si la app está abierta, se muestra de una vez
                MainActivity.visible?.mostrarConfirmacionActualizacion()
            }
            PackageInstaller.STATUS_SUCCESS -> Actualizador.guardarConfirmacion(c, null)
            PackageInstaller.STATUS_FAILURE_ABORTED -> {
                Config.prefs(c).edit().putLong("actualizar_despues", System.currentTimeMillis() + 86_400_000L).apply()
                Actualizador.guardarConfirmacion(c, null)
            }
            else -> Actualizador.guardarConfirmacion(c, null)
        }
    }
}

/** Revisa e instala en segundo plano (cada 12 horas, con internet). */
class ActualizacionJob : android.app.job.JobService() {
    override fun onStartJob(params: android.app.job.JobParameters): Boolean {
        Thread {
            if (Actualizador.buscar(this) && MainActivity.visible == null) Actualizador.instalar(this)
            jobFinished(params, false)
        }.start()
        return true
    }

    override fun onStopJob(params: android.app.job.JobParameters): Boolean = true
}
