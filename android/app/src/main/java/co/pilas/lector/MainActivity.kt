package co.pilas.lector

import android.Manifest
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.ComponentName
import android.content.Intent
import android.content.res.Configuration
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.hardware.biometrics.BiometricManager
import android.hardware.biometrics.BiometricPrompt
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.CancellationSignal
import android.os.SystemClock
import android.service.notification.NotificationListenerService
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.widget.Button
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import android.widget.Toast

/**
 * La app Pilas: resumen, movimientos, billetera, plan y chat, protegida con tu huella.
 * Todo vive en el celular; la página la maneja Motor y aquí solo se muestra.
 */
class MainActivity : Activity() {

    companion object {
        /** La pantalla de Pilas mientras está a la vista (null si la app está en segundo plano). */
        @Volatile
        var visible: MainActivity? = null
            private set

        private const val ELEGIR = 7
        private const val AVISAR = 8
        /** Con un WebView más viejo la base de datos y las pantallas no funcionan. */
        private const val WEBVIEW_MINIMO = 111
    }

    private val oscuro get() = resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES
    val fondo get() = Color.parseColor(if (oscuro) "#0D111C" else "#EEF1FB")
    private val tinta get() = Color.parseColor(if (oscuro) "#EEF1FB" else "#141A2E")
    private val gris get() = Color.parseColor(if (oscuro) "#A9B2C8" else "#5B6475")
    private val azul = Color.parseColor("#3647E0")

    private lateinit var raiz: FrameLayout
    private var carga: View? = null
    private var candado: View? = null
    private var desbloqueada = false
    private var salioEn = 0L
    private var archivoElegido: ValueCallback<Array<Uri>>? = null

    override fun onCreate(estado: Bundle?) {
        super.onCreate(estado)
        raiz = FrameLayout(this).apply { setBackgroundColor(fondo) }
        setContentView(raiz)
        window.statusBarColor = fondo
        window.navigationBarColor = fondo
        barrasClaras(!oscuro)
        // Girar el celular o cambiar de tema no vuelve a pedir la huella
        desbloqueada = estado?.getBoolean("desbloqueada") == true
        reabrir()
        if (estado == null) mirarIntent(intent)
        Tareas.programarDia(this)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        mirarIntent(intent)
    }

    /** Tocaste una notificación de Pilas: se abre el chat. */
    private fun mirarIntent(i: Intent?) {
        if (i?.getBooleanExtra("chat", false) == true) Motor.pedir(this, "PilasLocal.abrirChat()")
    }

    override fun onResume() {
        super.onResume()
        visible = this
        // Volver de Ajustes (permiso de notificaciones) → la página se actualiza sola
        Motor.decir("window.__pilasTema&&__pilasTema();window.dispatchEvent(new CustomEvent('pilas-volvio'))")
        pintarBarras()
        pedirHuellaSiToca()
        if (Puente.permisoActivo(this)) {
            if (LectorService.activo == null) {
                try { NotificationListenerService.requestRebind(ComponentName(this, LectorService::class.java)) } catch (_: Exception) {}
            }
            Cola.procesar(this)
        }
        // Actualizaciones: revisa (cada 6 horas) y deja descargada la versión nueva; se instala al salir de la app
        Actualizador.programar(this)
        val app = applicationContext
        Thread {
            Actualizador.buscar(app)
            // La primera vez Android pide confirmar: se muestra con la app abierta
            if (Config.prefs(app).getBoolean("confirmar_actualizacion", false)) {
                if (Actualizador.confirmacion != null) mostrarConfirmacionActualizacion() else Actualizador.instalar(app)
            }
        }.start()
    }

    override fun onPause() {
        super.onPause()
        if (visible === this) visible = null
        salioEn = SystemClock.elapsedRealtime()
        Motor.decir("window.PilasLocal&&PilasLocal.guardar()")
    }

    override fun onStop() {
        super.onStop()
        // Saliste de la app: buen momento para instalar la versión nueva sin cerrártela mientras la usas
        if (archivoElegido == null && Actualizador.descargada(this) && !Config.prefs(this).getBoolean("confirmar_actualizacion", false)) {
            val app = applicationContext
            Motor.pedir(app, "PilasLocal.guardar()") { Thread { if (visible == null) Actualizador.instalar(app) }.start() }
        }
    }

    override fun onDestroy() {
        super.onDestroy()
        archivoElegido?.onReceiveValue(null)
        archivoElegido = null
        Motor.soltar(this)
    }

    override fun onSaveInstanceState(estado: Bundle) {
        super.onSaveInstanceState(estado)
        if (isChangingConfigurations) estado.putBoolean("desbloqueada", desbloqueada)
    }

    @Deprecated("Atrás navega dentro de Pilas antes de cerrar la app")
    override fun onBackPressed() {
        if (candado != null || !Motor.atras()) @Suppress("DEPRECATION") super.onBackPressed()
    }

    /** "¿Quieres actualizar esta app?" de Android (solo la primera vez, o en celulares que siempre lo piden). */
    fun mostrarConfirmacionActualizacion() {
        runOnUiThread {
            val i = Actualizador.confirmacion ?: return@runOnUiThread
            Actualizador.guardarConfirmacion(this, null)
            try { startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } catch (_: Exception) {}
        }
    }

    fun abrir(i: Intent) {
        try { startActivity(i) } catch (_: ActivityNotFoundException) { aviso("Este celular no tiene esa opción.") }
    }

    /** Directo al interruptor de Pilas en "Acceso a notificaciones" (Android 11+), o a la lista. */
    fun abrirPermisoDeLeer() {
        if (Build.VERSION.SDK_INT >= 30) {
            val directo = Intent(android.provider.Settings.ACTION_NOTIFICATION_LISTENER_DETAIL_SETTINGS)
                .putExtra(android.provider.Settings.EXTRA_NOTIFICATION_LISTENER_COMPONENT_NAME, ComponentName(this, LectorService::class.java).flattenToString())
            try { startActivity(directo); return } catch (_: Exception) {}
        }
        abrir(Intent(android.provider.Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))
    }

    fun abrirAfuera(url: Uri) = abrir(Intent(Intent.ACTION_VIEW, url))

    // ---------------------------------------------------------------------------
    // La página de Pilas

    /** Muestra Pilas (también después de que Android cerró la página por falta de memoria). */
    fun reabrir() {
        raiz.removeAllViews()
        carga = null
        candado = null
        val version = try { WebView.getCurrentWebViewPackage()?.versionName } catch (_: Exception) { null }
        val numero = version?.substringBefore('.')?.toIntOrNull()
        if (numero != null && numero < WEBVIEW_MINIMO) return mostrarWebViewViejo()
        mostrarCarga()
        if (!Motor.mostrarEn(this, raiz)) return mostrarWebViewViejo()
        pedirHuellaSiToca()
    }

    /** La página ya se ve: se quita la pantalla de carga. */
    fun paginaVisible() {
        carga?.let { raiz.removeView(it) }
        carga = null
        pintarBarras()
    }

    private fun mostrarCarga() {
        val c = columna().apply {
            addView(logo())
            addView(ProgressBar(this@MainActivity).apply { isIndeterminate = true }, LinearLayout.LayoutParams(dp(28), dp(28)).apply { topMargin = dp(24) })
        }
        carga = c
        raiz.addView(c, llenar())
    }

    private fun mostrarWebViewViejo() {
        raiz.removeAllViews()
        carga = null
        raiz.addView(columna().apply {
            setPadding(dp(32), 0, dp(32), 0)
            addView(logo())
            addView(texto("Falta actualizar una pieza de Android", 20f, negrita = true).margen(arriba = 18))
            addView(texto("Pilas usa el \"WebView del sistema\" y el de este celular es muy viejo. Actualízalo en Play Store y vuelve a abrir Pilas. Tus datos siguen aquí.", 15f, color = gris).margen(arriba = 8))
            addView(boton("Actualizar en Play Store") { abrirAfuera(Uri.parse("https://play.google.com/store/apps/details?id=com.google.android.webview")) })
            addView(boton("Ya lo actualicé") { reabrir() })
        }, llenar())
    }

    // ---------------------------------------------------------------------------
    // Permiso de avisar y elegir archivos (abrir una copia, la foto de un recibo)

    fun pedirPermisoDeAvisar() {
        if (Avisos.puede(this)) return
        val yaDijoNo = Config.prefs(this).getBoolean("pidio_avisar", false)
        if (Build.VERSION.SDK_INT >= 33 && (!yaDijoNo || shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS))) {
            Config.prefs(this).edit().putBoolean("pidio_avisar", true).apply()
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), AVISAR)
        } else {
            abrir(Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, packageName))
        }
    }

    override fun onRequestPermissionsResult(codigo: Int, permisos: Array<out String>, r: IntArray) {
        super.onRequestPermissionsResult(codigo, permisos, r)
        Motor.decir("window.dispatchEvent(new CustomEvent('pilas-volvio'))")
    }

    fun elegirArchivo(recibir: ValueCallback<Array<Uri>>, p: WebChromeClient.FileChooserParams): Boolean {
        archivoElegido?.onReceiveValue(null)
        archivoElegido = recibir
        val fotos = p.acceptTypes.any { it.startsWith("image/") }
        // Para las copias se dejan ver todos los archivos: muchas apps no saben que un .json es un .json
        val i = Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType(if (fotos) "image/*" else "*/*")
        return try {
            @Suppress("DEPRECATION")
            startActivityForResult(i, ELEGIR)
            true
        } catch (_: ActivityNotFoundException) {
            archivoElegido = null
            aviso("Este celular no tiene cómo elegir archivos.")
            false
        }
    }

    @Deprecated("Sin librerías: es la forma que trae Android")
    override fun onActivityResult(codigo: Int, resultado: Int, datos: Intent?) {
        @Suppress("DEPRECATION")
        super.onActivityResult(codigo, resultado, datos)
        if (codigo != ELEGIR) return
        archivoElegido?.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultado, datos))
        archivoElegido = null
    }

    // ---------------------------------------------------------------------------
    // Barras del celular del mismo color que la página (claro u oscuro)

    fun pintarBarras() = Motor.preguntar("getComputedStyle(document.body).backgroundColor") { v ->
        val m = Regex("""rgba?\((\d+),\s*(\d+),\s*(\d+)""").find(v) ?: return@preguntar
        val (r, g, b) = m.destructured
        val color = Color.rgb(r.toInt(), g.toInt(), b.toInt())
        window.statusBarColor = color
        window.navigationBarColor = color
        barrasClaras((r.toInt() * 299 + g.toInt() * 587 + b.toInt() * 114) / 1000 > 140)
    }

    @Suppress("DEPRECATION")
    private fun barrasClaras(claras: Boolean) {
        var f = window.decorView.systemUiVisibility
        f = if (claras) f or View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR or View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR
        else f and View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR.inv() and View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR.inv()
        window.decorView.systemUiVisibility = f
    }

    // ---------------------------------------------------------------------------
    // Bloqueo con huella: al abrir la app y si estuvo cerrada más de 3 minutos

    private fun pedirHuellaSiToca() {
        if (!Config.bloqueo(this) || !Puente.bloqueoDisponible(this) || Build.VERSION.SDK_INT < 30) return
        val ausente = salioEn > 0 && SystemClock.elapsedRealtime() - salioEn > 3 * 60_000
        if (desbloqueada && !ausente) return
        desbloqueada = false
        if (candado != null) return
        mostrarCandado()
        pedirHuella()
    }

    private fun mostrarCandado() {
        val c = columna().apply {
            isClickable = true
            addView(logo())
            addView(texto("Pilas está bloqueada", 20f, negrita = true).margen(arriba = 18))
            addView(boton("Desbloquear") { pedirHuella() }.apply { layoutParams = LinearLayout.LayoutParams(dp(220), dp(50)).apply { topMargin = dp(18) } })
        }
        candado = c
        raiz.addView(c, llenar())
    }

    private fun pedirHuella() {
        if (Build.VERSION.SDK_INT < 30) return
        val prompt = BiometricPrompt.Builder(this)
            .setTitle("Entrar a Pilas")
            .setSubtitle("Usa tu huella, tu rostro o el PIN del celular")
            .setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_WEAK or BiometricManager.Authenticators.DEVICE_CREDENTIAL)
            .build()
        prompt.authenticate(CancellationSignal(), mainExecutor, object : BiometricPrompt.AuthenticationCallback() {
            override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
                desbloqueada = true
                salioEn = 0
                candado?.let { raiz.removeView(it) }
                candado = null
            }
        })
    }

    // ---------------------------------------------------------------------------
    // Piezas (sin XML ni librerías)

    private fun llenar() = FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)

    private fun columna() = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        gravity = Gravity.CENTER
        setBackgroundColor(fondo)
    }

    private fun logo() = ImageView(this).apply { setImageResource(R.mipmap.ic_launcher); layoutParams = LinearLayout.LayoutParams(dp(76), dp(76)) }

    private fun texto(t: String, tam: Float, negrita: Boolean = false, color: Int = tinta) = TextView(this).apply {
        text = t
        textSize = tam
        setTextColor(color)
        if (negrita) typeface = Typeface.DEFAULT_BOLD
        setLineSpacing(0f, 1.15f)
        gravity = Gravity.CENTER_HORIZONTAL
        textAlignment = View.TEXT_ALIGNMENT_CENTER
    }

    private fun boton(t: String, accion: () -> Unit) = Button(this).apply {
        text = t
        isAllCaps = false
        textSize = 16f
        setTextColor(Color.WHITE)
        background = GradientDrawable().apply { cornerRadius = dp(14).toFloat(); setColor(azul) }
        setOnClickListener { accion() }
        layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(52)).apply { topMargin = dp(12) }
    }

    private fun <T : View> T.margen(arriba: Int = 0): T {
        layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(arriba) }
        return this
    }

    private fun aviso(t: String) = Toast.makeText(this, t, Toast.LENGTH_LONG).show()
    private fun dp(v: Int): Int = (v * resources.displayMetrics.density).toInt()
}
