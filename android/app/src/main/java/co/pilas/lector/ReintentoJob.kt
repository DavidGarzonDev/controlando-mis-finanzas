package co.pilas.lector

import android.app.job.JobParameters
import android.app.job.JobService

/** Android lo despierta cuando vuelve el internet: manda lo que quedó pendiente. */
class ReintentoJob : JobService() {
    override fun onStartJob(params: JobParameters): Boolean {
        Envio.enviarPendientes(this, programar = false) {
            jobFinished(params, Envio.pendientes(this) > 0 && Config.conectado(this))
        }
        return true
    }

    override fun onStopJob(params: JobParameters): Boolean = true
}
