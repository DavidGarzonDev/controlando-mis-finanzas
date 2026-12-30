package co.pilas.lector

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.net.Uri
import org.json.JSONObject

/** Las notificaciones de Pilas: lo que anotó sola, "¿Lo anoto?" con Sí y No, y el aviso de la mañana. */
object Avisos {
    private const val COMPRAS = "compras"
    private const val DIA = "dia"
    private const val RESPUESTAS = "respuestas"

    private fun gestor(c: Context) = c.getSystemService(NotificationManager::class.java)

    private fun canales(c: Context) {
        gestor(c)?.createNotificationChannels(listOf(
            NotificationChannel(COMPRAS, "Compras anotadas", NotificationManager.IMPORTANCE_DEFAULT).apply { description = "Lo que Pilas anotó sola, o te pregunta antes de anotar" },
            NotificationChannel(DIA, "Aviso de la mañana", NotificationManager.IMPORTANCE_DEFAULT).apply { description = "Pagos que vencen, día de pago y tu semana" },
            NotificationChannel(RESPUESTAS, "Confirmaciones", NotificationManager.IMPORTANCE_LOW).apply { description = "Lo que pasó cuando tocaste un botón (sin sonido)" },
        ))
    }

    fun puede(c: Context): Boolean = gestor(c)?.areNotificationsEnabled() == true

    fun mostrar(c: Context, aviso: JSONObject) {
        if (!puede(c)) return
        canales(c)
        val clave = aviso.optString("clave")
        val texto = aviso.optString("texto")
        val canal = when {
            aviso.optBoolean("discreto") -> RESPUESTAS
            clave == "dia" || clave == "semana" -> DIA
            else -> COMPRAS
        }
        val b = Notification.Builder(c, canal)
            .setSmallIcon(R.drawable.ic_aviso)
            .setColor(0xFF3647E0.toInt())
            .setContentTitle(aviso.optString("titulo"))
            .setContentText(texto.lineSequence().firstOrNull().orEmpty())
            .setStyle(Notification.BigTextStyle().bigText(texto))
            .setCategory(Notification.CATEGORY_SERVICE)
            .setAutoCancel(true)
            .setContentIntent(PendingIntent.getActivity(
                c, clave.hashCode(),
                Intent(c, MainActivity::class.java).putExtra("chat", true).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            ))
        val botones = aviso.optJSONArray("botones")
        for (i in 0 until (botones?.length() ?: 0)) {
            val x = botones!!.getJSONObject(i)
            val dato = x.optString("dato")
            // La dirección (data) hace distinto cada botón: si no, Android los confunde
            val pi = PendingIntent.getBroadcast(
                c, 0,
                Intent(c, BotonAviso::class.java).setData(Uri.fromParts("pilas-boton", "$clave|$dato", null)).putExtra("clave", clave).putExtra("dato", dato),
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
            b.addAction(Notification.Action.Builder(null, x.optString("texto"), pi).build())
        }
        gestor(c)?.notify(clave, 1, b.build())
    }

    fun quitar(c: Context, clave: String) { gestor(c)?.cancel(clave, 1) }
}

/** Tocaste un botón de la notificación: Pilas lo resuelve sin abrir la app. */
class BotonAviso : BroadcastReceiver() {
    override fun onReceive(c: Context, i: Intent) {
        val clave = i.getStringExtra("clave") ?: return
        val dato = i.getStringExtra("dato") ?: return
        Avisos.quitar(c, clave)
        val pendiente = goAsync()
        var cerrado = false
        val cerrar = { if (!cerrado) { cerrado = true; pendiente.finish() } }
        android.os.Handler(android.os.Looper.getMainLooper()).postDelayed({ cerrar() }, 9_000) // Android da 10 segundos
        Motor.pedir(c, "PilasLocal.boton(${JSONObject.quote(clave)}, ${JSONObject.quote(dato)})") { cerrar() }
    }
}
