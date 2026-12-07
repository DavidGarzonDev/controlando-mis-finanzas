package co.pilas.lector

import android.app.Activity
import android.content.ComponentName
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Bundle
import android.provider.Settings
import android.text.InputType
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.Switch
import android.widget.TextView
import android.widget.Toast
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * Pantalla de Pilas en el celular: 1) conectar con tu Pilas, 2) dar permiso para leer notificaciones,
 * 3) probar. Abajo: las apps que han mandado movimientos (puedes apagar alguna) y lo último que pasó.
 */
class MainActivity : Activity() {

    private lateinit var contenido: LinearLayout
    private val azul = Color.parseColor("#3647E0")
    private val verde = Color.parseColor("#16803C")
    private val rojo = Color.parseColor("#C2272D")
    private val gris = Color.parseColor("#5B6475")

    override fun onCreate(estado: Bundle?) {
        super.onCreate(estado)
        window.statusBarColor = Color.parseColor("#EEF1FB")
        val scroll = ScrollView(this).apply { setBackgroundColor(Color.parseColor("#EEF1FB")) }
        contenido = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(18), dp(22), dp(18), dp(40))
        }
        scroll.addView(contenido)
        setContentView(scroll)
        manejarEnlace(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        manejarEnlace(intent)
    }

    override fun onResume() {
        super.onResume()
        dibujar()
        Envio.enviarPendientes(this) { runOnUiThread { dibujar() } }
    }

    /** "Abrir en la app Pilas" desde la web llega aquí con la dirección y la llave. */
    private fun manejarEnlace(i: Intent?) {
        val datos = i?.data?.toString() ?: return
        val r = Config.leerEnlace(datos)
        if (r == null) {
            aviso("Ese enlace no sirve. Créalo otra vez en Pilas → Plan → Conexiones.")
            return
        }
        conectar(r.first, r.second)
        setIntent(Intent(this, MainActivity::class.java))
    }

    private fun conectar(sitio: String, llave: String) {
        Config.guardar(this, sitio, llave)
        dibujar()
        Thread {
            val r = try { Envio.post(this, JSONObject()) } catch (_: Exception) { null }
            runOnUiThread {
                when {
                    r == null -> aviso("Guardado. No pude comprobarlo ahora (¿sin internet?).")
                    r.codigo == 401 -> { Config.marcarErrorLlave(this, "Esa llave no existe. Crea otra en Pilas."); aviso("Pilas no reconoció la llave.") }
                    r.codigo in 200..299 -> aviso("¡Conectado con tu Pilas!")
                    else -> aviso("Pilas respondió con un error (${r.codigo}).")
                }
                dibujar()
            }
        }.start()
    }

    private fun permisoActivo(): Boolean {
        val activos = Settings.Secure.getString(contentResolver, "enabled_notification_listeners").orEmpty()
        val yo = ComponentName(this, LectorService::class.java).flattenToString()
        return activos.split(":").any { it == yo }
    }

    // ---------------------------------------------------------------------------

    private fun dibujar() {
        contenido.removeAllViews()
        contenido.addView(texto("Pilas", 30f, negrita = true, color = Color.parseColor("#141A2E")))
        contenido.addView(texto("Tus compras se registran solas leyendo las notificaciones de tus bancos. Solo salen del celular las que tienen plata, y van directo a TU Pilas.", 15f, color = gris).margen(abajo = 14))

        // 1) Conectar
        val conectado = Config.conectado(this)
        val error = Config.errorLlave(this)
        tarjeta("1. Conectar con tu Pilas", listOfNotNull(
            if (conectado && error.isBlank()) estado("Conectado a ${Uri.parse(Config.sitio(this)).host}", true)
            else if (error.isNotBlank()) estado(error, false)
            else estado("Sin conectar", false),
            texto(
                if (conectado) "Para cambiarlo, pega otro enlace."
                else "En Pilas (en la web) ve a Plan → Conexiones → Registro automático → Conectar mi celular, y toca \"Abrir en la app Pilas\". O copia el enlace y pégalo aquí:",
                14f, color = gris,
            ),
            campoEnlace(),
        ))

        // 2) Permiso
        val permiso = permisoActivo()
        tarjeta("2. Permiso para leer notificaciones", listOfNotNull(
            estado(if (permiso) "Activado" else "Falta activarlo", permiso),
            if (!permiso) texto("Toca el botón y activa Pilas en la lista. Si Android dice \"Configuración restringida\", toca \"Abrir ajustes de la app\", luego ⋮ (arriba a la derecha) → \"Permitir configuración restringida\", y vuelve a intentar.", 14f, color = gris) else null,
            boton(if (permiso) "Ver el permiso" else "Dar permiso") {
                startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))
            },
            if (!permiso) boton("Abrir ajustes de la app", secundario = true) {
                startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName")))
            } else null,
        ))

        // 3) Probar
        tarjeta("3. Probar", listOf(
            texto("Manda una compra de mentiras para ver cómo la lee tu Pilas. No se guarda nada.", 14f, color = gris),
            boton("Enviar prueba") { probar() },
            texto("Si alguna vez deja de registrar, quita la optimización de batería para Pilas.", 13f, color = gris).margen(arriba = 6),
            boton("Ajustes de batería", secundario = true) {
                startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))
            },
        ))

        // Apps detectadas
        val apps = Config.appsVistas(this)
        tarjeta("Apps que mandan movimientos", if (apps.isEmpty()) {
            listOf(texto("Aparecen aquí cuando llegue la primera notificación con plata (Nequi, Bancolombia, Nu, SMS, correo…).", 14f, color = gris))
        } else {
            apps.entries.sortedBy { it.value.lowercase() }.map { (paquete, nombre) -> interruptor(paquete, nombre) } +
                texto("Apaga las que no sean de tus bancos.", 13f, color = gris).margen(arriba = 4)
        })

        // Historial
        val pend = Envio.pendientes(this)
        val hist = Config.historial(this)
        val filas = mutableListOf<View>()
        if (pend > 0) {
            filas += texto("$pend sin mandar (sin internet). Se mandan solas cuando vuelva la señal.", 14f, color = rojo)
            filas += boton("Reintentar ahora", secundario = true) { Envio.enviarPendientes(this) { runOnUiThread { dibujar() } } }
        }
        if (hist.isEmpty()) filas += texto("Todavía nada.", 14f, color = gris)
        val hora = SimpleDateFormat("d MMM, h:mm a", Locale("es", "CO"))
        hist.take(15).forEach { h ->
            val est = h.optString("estado")
            val etiqueta = when (est) {
                "registrado" -> "Registrado"
                "repetida" -> "Ya había llegado por otro lado (no se duplicó)"
                "ya_registrado" -> "Ya lo habías anotado (no se duplicó)"
                "no_es_movimiento" -> "No era un movimiento"
                "ignorada" -> "Ignorada"
                "limite" -> "Demasiadas en una hora"
                else -> est
            }
            filas += texto("${hora.format(Date(h.optLong("fecha")))} · ${h.optString("app")}\n${h.optString("resumen")}\n$etiqueta", 14f,
                color = if (est == "registrado") verde else gris).margen(arriba = 6)
        }
        tarjeta("Últimos avisos", filas)
    }

    private fun probar() {
        if (!Config.conectado(this)) { aviso("Primero conecta con tu Pilas (paso 1)."); return }
        Thread {
            val r = try {
                Envio.post(this, JSONObject().put("texto", "Pagaste \$1.000 en PRUEBA PILAS").put("app", "Prueba").put("prueba", true))
            } catch (_: Exception) { null }
            runOnUiThread {
                when {
                    r == null -> aviso("No pude llegar a tu Pilas. ¿Hay internet?")
                    r.codigo == 401 -> aviso("Pilas no reconoció la llave. Conecta otra vez.")
                    r.codigo in 200..299 -> aviso("✓ Funciona. Tu Pilas lo leyó así: ${r.json?.optString("resumen")}")
                    else -> aviso("Error ${r.codigo} en tu Pilas.")
                }
            }
        }.start()
    }

    // ---------------------------------------------------------------------------
    // Piezas de la pantalla (sin XML ni librerías)

    private fun campoEnlace(): View {
        val fila = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        val campo = EditText(this).apply {
            hint = "pilas://conectar?…"
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
            textSize = 14f
            setSingleLine()
        }
        fila.addView(campo)
        fila.addView(boton("Guardar enlace", secundario = true) {
            val r = Config.leerEnlace(campo.text.toString())
            if (r == null) aviso("Ese enlace no sirve. Debe empezar por pilas://conectar") else conectar(r.first, r.second)
        })
        return fila
    }

    private fun interruptor(paquete: String, nombre: String): View = Switch(this).apply {
        text = nombre
        textSize = 15f
        isChecked = !Config.apagada(this@MainActivity, paquete)
        setPadding(0, dp(6), 0, dp(6))
        setOnCheckedChangeListener { _, activa -> Config.cambiarApagada(this@MainActivity, paquete, !activa) }
    }

    private fun tarjeta(titulo: String, hijos: List<View>) {
        val caja = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(16), dp(14), dp(16), dp(16))
            background = GradientDrawable().apply { setColor(Color.WHITE); cornerRadius = dp(18).toFloat() }
            elevation = dp(1).toFloat()
        }
        caja.addView(texto(titulo, 17f, negrita = true, color = Color.parseColor("#141A2E")).margen(abajo = 6))
        hijos.forEach { caja.addView(it) }
        contenido.addView(caja, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(12) })
    }

    private fun estado(t: String, bien: Boolean) = texto((if (bien) "✓ " else "• ") + t, 15f, negrita = true, color = if (bien) verde else rojo).margen(abajo = 4)

    private fun texto(t: String, tam: Float, negrita: Boolean = false, color: Int = Color.BLACK) = TextView(this).apply {
        text = t
        textSize = tam
        setTextColor(color)
        if (negrita) typeface = Typeface.DEFAULT_BOLD
        setLineSpacing(0f, 1.15f)
    }

    private fun boton(t: String, secundario: Boolean = false, accion: () -> Unit) = Button(this).apply {
        text = t
        isAllCaps = false
        textSize = 15f
        setTextColor(if (secundario) azul else Color.WHITE)
        background = GradientDrawable().apply {
            cornerRadius = dp(14).toFloat()
            if (secundario) { setColor(Color.WHITE); setStroke(dp(1), Color.parseColor("#C9D0EA")) } else setColor(azul)
        }
        gravity = Gravity.CENTER
        setOnClickListener { accion() }
        layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(48)).apply { topMargin = dp(8) }
    }

    private fun <T : View> T.margen(arriba: Int = 0, abajo: Int = 0): T {
        layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
            topMargin = dp(arriba); bottomMargin = dp(abajo)
        }
        return this
    }

    private fun aviso(t: String) = Toast.makeText(this, t, Toast.LENGTH_LONG).show()
    private fun dp(v: Int): Int = (v * resources.displayMetrics.density).toInt()
}
