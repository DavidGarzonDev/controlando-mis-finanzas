package co.pilas.lector

import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import java.util.Calendar
import java.util.TimeZone

/** Lo que Android le recuerda a Pilas aunque la app esté cerrada: leer lo que quedó en la fila y el aviso de la mañana. */
object Tareas {
    private const val REINTENTO = 1
    private const val DIA = 3

    fun reintentar(c: Context) {
        val js = c.getSystemService(JobScheduler::class.java) ?: return
        if (js.getPendingJob(REINTENTO) != null) return // ya hay uno: volver a pedirlo reinicia la espera
        js.schedule(
            JobInfo.Builder(REINTENTO, ComponentName(c, ReintentoJob::class.java))
                .setMinimumLatency(60_000)
                .setBackoffCriteria(60_000, JobInfo.BACKOFF_POLICY_EXPONENTIAL)
                .setPersisted(true)
                .build(),
        )
    }

    /** Mañana (u hoy, si es temprano) entre las 8 y las 9 a. m. */
    fun programarDia(c: Context, otraVez: Boolean = false) {
        val js = c.getSystemService(JobScheduler::class.java) ?: return
        if (!otraVez && js.getPendingJob(DIA) != null) return
        val ahora = System.currentTimeMillis()
        val a = Calendar.getInstance(TimeZone.getTimeZone("America/Bogota")).apply {
            set(Calendar.HOUR_OF_DAY, 8); set(Calendar.MINUTE, 4); set(Calendar.SECOND, 0)
            if (timeInMillis <= ahora) add(Calendar.DAY_OF_YEAR, 1)
        }
        val falta = a.timeInMillis - ahora
        js.schedule(
            JobInfo.Builder(DIA, ComponentName(c, DiaJob::class.java))
                .setMinimumLatency(falta)
                .setOverrideDeadline(falta + 3_600_000L)
                .setPersisted(true)
                .build(),
        )
    }
}

/** Lee lo que haya quedado en la fila. */
class ReintentoJob : JobService() {
    override fun onStartJob(params: JobParameters): Boolean {
        if (!Config.activo(this) || Cola.pendientes(this) == 0) return false
        Motor.pedir(this, "PilasLocal.cola()") { jobFinished(params, Cola.pendientes(this) > 0) }
        return true
    }

    override fun onStopJob(params: JobParameters): Boolean = true
}

/** Una vez al día: pagos que vencen, día de pago, tu semana (domingos) y la copia de seguridad. */
class DiaJob : JobService() {
    override fun onStartJob(params: JobParameters): Boolean {
        Motor.pedir(this, "PilasLocal.dia()") { bien ->
            if (bien) Tareas.programarDia(this, otraVez = true)
            jobFinished(params, !bien)
        }
        return true
    }

    override fun onStopJob(params: JobParameters): Boolean = true
}
