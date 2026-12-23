package co.pilas.lector

import android.annotation.SuppressLint
import android.app.Activity
import android.app.DownloadManager
import android.content.ActivityNotFoundException
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.hardware.biometrics.BiometricManager
import android.hardware.biometrics.BiometricPrompt
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.CancellationSignal
import android.os.Environment
import android.os.SystemClock
import android.text.InputType
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.inputmethod.EditorInfo
import android.webkit.CookieManager
import android.webkit.URLUtil
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import android.widget.Toast
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

/**
 * La app Pilas: tu Pilas completa (resumen, movimientos, billetera, plan) a pantalla completa,
 * protegida con tu huella, y el registro automático de compras leyendo las notificaciones del banco.
 * La primera vez pide la dirección de tu Pilas (la misma que abres en el navegador).
 */
class MainActivity : Activity() {

    companion object {
        /** La pantalla de Pilas mientras está a la vista (null si la app está en segundo plano). */
        @Volatile
        var visible: MainActivity? = null
            private set
    }

    private val fondo = Color.parseColor("#EEF1FB")
    private val tinta = Color.parseColor("#141A2E")
    private val gris = Color.parseColor("#5B6475")
    private val azul = Color.parseColor("#3647E0")

    private lateinit var raiz: FrameLayout
    private var web: WebView? = null
    private var carga: View? = null
    private var sinInternet: View? = null
    private var candado: View? = null

    /** true mientras la página abierta es TU Pilas (el puente solo le responde a ella). */
    @Volatile
    var paginaPropia = false
        private set

    private var hostPilas = ""
    private var desbloqueada = false
    private var salioEn = 0L

    override fun onCreate(estado: Bundle?) {
        super.onCreate(estado)
        raiz = FrameLayout(this).apply { setBackgroundColor(fondo) }
        setContentView(raiz)
        window.statusBarColor = fondo
        window.navigationBarColor = fondo
        barrasClaras(true)
        manejarEnlace(intent)
        if (Config.tieneSitio(this)) abrirPilas(estado) else mostrarBienvenida()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        manejarEnlace(intent)
    }

    override fun onResume() {
        super.onResume()
        // Volver de Ajustes (permiso de notificaciones) → la página se actualiza sola
        avisarPagina("pilas-volvio", JSONObject())
        pedirHuellaSiToca()
        Envio.enviarPendientes(this)
        if (LectorService.activo == null && Puente.permisoActivo(this)) {
            try { android.service.notification.NotificationListenerService.requestRebind(android.content.ComponentName(this, LectorService::class.java)) } catch (_: Exception) {}
        }
        visible = this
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
        CookieManager.getInstance().flush()
    }

    override fun onStop() {
        super.onStop()
        // Saliste de la app: buen momento para instalar la versión nueva sin cerrártela mientras la usas
        if (Actualizador.descargada(this) && !Config.prefs(this).getBoolean("confirmar_actualizacion", false)) {
            val app = applicationContext
            Thread { Actualizador.instalar(app) }.start()
        }
    }

    /** "¿Quieres actualizar esta app?" de Android (solo la primera vez, o en celulares que siempre lo piden). */
    fun mostrarConfirmacionActualizacion() {
        runOnUiThread {
            val i = Actualizador.confirmacion ?: return@runOnUiThread
            Actualizador.guardarConfirmacion(this, null)
            try { startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } catch (_: Exception) {}
        }
    }

    override fun onSaveInstanceState(estado: Bundle) {
        super.onSaveInstanceState(estado)
        web?.saveState(estado)
    }

    @Deprecated("Atrás navega dentro de Pilas antes de cerrar la app")
    override fun onBackPressed() {
        val w = web
        if (w != null && w.canGoBack() && candado == null) w.goBack() else super.onBackPressed()
    }

    fun version(): String = try {
        @Suppress("DEPRECATION")
        packageManager.getPackageInfo(packageName, 0).versionName ?: "1.0"
    } catch (_: Exception) { "1.0" }

    fun abrir(i: Intent) {
        try { startActivity(i) } catch (_: ActivityNotFoundException) { aviso("Este celular no tiene esa opción.") }
    }

    // ---------------------------------------------------------------------------
    // Enlace pilas://conectar (desde la web en otro navegador)

    private fun manejarEnlace(i: Intent?) {
        val datos = i?.data?.toString() ?: return
        val r = Config.leerEnlace(datos) ?: return aviso("Ese enlace no sirve. Créalo otra vez en Pilas.")
        val cambioSitio = r.first != Config.sitio(this)
        Config.guardar(this, r.first, r.second)
        aviso("Registro automático conectado")
        setIntent(Intent(this, MainActivity::class.java))
        if (cambioSitio || web == null) abrirPilas(null)
    }

    // ---------------------------------------------------------------------------
    // Primera vez: ¿cuál es tu Pilas?

    private fun mostrarBienvenida() {
        web?.destroy(); web = null
        raiz.removeAllViews()
        val caja = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            setPadding(dp(28), dp(72), dp(28), dp(28))
        }
        caja.addView(ImageView(this).apply {
            setImageResource(R.mipmap.ic_launcher)
            layoutParams = LinearLayout.LayoutParams(dp(84), dp(84))
        })
        caja.addView(texto("Pilas", 32f, negrita = true).centrado().margen(arriba = 16))
        caja.addView(texto("Tu plata, bajo control.", 17f, color = gris).centrado().margen(arriba = 2, abajo = 28))
        caja.addView(texto("¿Cuál es la dirección de tu Pilas? Es la misma que abres en el navegador.", 15f, color = tinta).margen(abajo = 8))
        val campo = EditText(this).apply {
            hint = "tu-pilas.vercel.app"
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
            imeOptions = EditorInfo.IME_ACTION_GO
            setSingleLine()
            textSize = 17f
            setPadding(dp(16), dp(14), dp(16), dp(14))
            background = GradientDrawable().apply { setColor(Color.WHITE); cornerRadius = dp(14).toFloat(); setStroke(dp(1), Color.parseColor("#C9D0EA")) }
        }
        caja.addView(campo, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        val estado = texto("", 14f, color = Color.parseColor("#C2272D")).margen(arriba = 8)
        caja.addView(estado)
        val continuar = boton("Continuar") {}
        caja.addView(continuar)
        caja.addView(texto("¿Aún no tienes tu Pilas? Es gratis: mira cómo crearla en github.com/DavidGarzonDev/controlando-mis-finanzas", 13f, color = gris).centrado().margen(arriba = 24))

        val probar = {
            val sitio = Config.normalizarSitio(campo.text.toString())
            if (sitio == null) {
                estado.text = "Escribe la dirección, por ejemplo tu-pilas.vercel.app"
            } else {
                continuar.isEnabled = false
                continuar.text = "Buscando tu Pilas…"
                estado.text = ""
                Thread {
                    val ok = esPilas(sitio)
                    runOnUiThread {
                        continuar.isEnabled = true
                        continuar.text = "Continuar"
                        if (ok) { Config.guardarSitio(this, sitio); abrirPilas(null) }
                        else estado.text = "No encontré una Pilas en $sitio. Revisa la dirección y tu internet."
                    }
                }.start()
            }
        }
        continuar.setOnClickListener { probar() }
        campo.setOnEditorActionListener { _, _, _ -> probar(); true }
        raiz.addView(caja)
    }

    /** ¿En esa dirección hay una Pilas? (su manifiesto dice "Pilas") */
    private fun esPilas(sitio: String): Boolean = try {
        val con = URL("$sitio/manifest.webmanifest").openConnection() as HttpURLConnection
        con.connectTimeout = 10_000
        con.readTimeout = 10_000
        val ok = con.responseCode == 200 && con.inputStream.bufferedReader().use { it.readText() }.contains("Pilas")
        con.disconnect()
        ok
    } catch (_: Exception) { false }

    // ---------------------------------------------------------------------------
    // Tu Pilas a pantalla completa

    @SuppressLint("SetJavaScriptEnabled")
    private fun abrirPilas(estado: Bundle?) {
        raiz.removeAllViews()
        web?.destroy()
        hostPilas = Uri.parse(Config.sitio(this)).host.orEmpty()
        val w = WebView(this)
        web = w
        w.setBackgroundColor(fondo)
        w.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            setSupportZoom(false)
            builtInZoomControls = false
            textZoom = 100
            userAgentString = "$userAgentString PilasAndroid/${version()}"
        }
        CookieManager.getInstance().apply { setAcceptCookie(true); setAcceptThirdPartyCookies(w, false) }
        w.addJavascriptInterface(Puente(this), "PilasApp")
        w.webChromeClient = WebChromeClient()
        w.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean = desvio(request.url)

            override fun onPageStarted(view: WebView, url: String?, favicon: android.graphics.Bitmap?) {
                paginaPropia = Uri.parse(url ?: "").let { it.scheme == "https" && it.host == hostPilas }
            }

            override fun onPageFinished(view: WebView, url: String?) {
                paginaPropia = Uri.parse(url ?: "").let { it.scheme == "https" && it.host == hostPilas }
                carga?.let { raiz.removeView(it) }
                carga = null
                pintarBarras()
                CookieManager.getInstance().flush()
            }

            override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                if (request.isForMainFrame) mostrarSinInternet()
            }
        }
        w.setDownloadListener { url, agente, disposicion, tipo, _ -> descargar(url, agente, disposicion, tipo) }
        raiz.addView(w, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        mostrarCarga()
        if (estado == null || w.restoreState(estado) == null) w.loadUrl(Config.sitio(this))
        pedirHuellaSiToca()
    }

    /** Dentro de tu Pilas se navega en la app; lo de afuera (Telegram, GitHub, PayPal) se abre en su app. */
    private fun desvio(url: Uri): Boolean {
        if (url.scheme == "pilas") { manejarEnlace(Intent(Intent.ACTION_VIEW, url)); return true }
        if (url.scheme == "intent") {
            try {
                val i = Intent.parseUri(url.toString(), Intent.URI_INTENT_SCHEME)
                if (i.data?.scheme == "pilas") manejarEnlace(i) else abrir(Intent(Intent.ACTION_VIEW, i.data ?: return true))
            } catch (_: Exception) {}
            return true
        }
        if (url.scheme == "https" && url.host == hostPilas) return false
        abrir(Intent(Intent.ACTION_VIEW, url))
        return true
    }

    private fun mostrarCarga() {
        val c = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setBackgroundColor(fondo)
            addView(ImageView(this@MainActivity).apply { setImageResource(R.mipmap.ic_launcher); layoutParams = LinearLayout.LayoutParams(dp(76), dp(76)) })
            addView(ProgressBar(this@MainActivity).apply { isIndeterminate = true }, LinearLayout.LayoutParams(dp(28), dp(28)).apply { topMargin = dp(24) })
        }
        carga = c
        raiz.addView(c, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
    }

    private fun mostrarSinInternet() {
        carga?.let { raiz.removeView(it) }; carga = null
        sinInternet?.let { raiz.removeView(it) }
        val c = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setBackgroundColor(fondo)
            setPadding(dp(32), 0, dp(32), 0)
            addView(texto("Sin conexión", 22f, negrita = true).centrado())
            addView(texto("No pude abrir tu Pilas. Revisa el internet e inténtalo otra vez. Las compras que lleguen mientras tanto se guardan y se mandan después.", 15f, color = gris).centrado().margen(arriba = 8, abajo = 8))
            addView(boton("Reintentar") { sinInternet?.let { raiz.removeView(it) }; sinInternet = null; mostrarCarga(); web?.reload() })
            addView(boton("Cambiar la dirección de mi Pilas", secundario = true) { Config.desconectar(this@MainActivity); mostrarBienvenida() })
        }
        sinInternet = c
        raiz.addView(c, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
    }

    /** El Excel de movimientos (y cualquier descarga) se baja con tu sesión a la carpeta Descargas. */
    private fun descargar(url: String, agente: String, disposicion: String?, tipo: String?) {
        try {
            val nombre = URLUtil.guessFileName(url, disposicion, tipo)
            val pedido = DownloadManager.Request(Uri.parse(url))
                .addRequestHeader("Cookie", CookieManager.getInstance().getCookie(url).orEmpty())
                .addRequestHeader("User-Agent", agente)
                .setMimeType(tipo)
                .setTitle(nombre)
                .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
            if (Build.VERSION.SDK_INT >= 29) pedido.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, nombre)
            else pedido.setDestinationInExternalFilesDir(this, Environment.DIRECTORY_DOWNLOADS, nombre)
            getSystemService(DownloadManager::class.java)?.enqueue(pedido)
            aviso("Descargando $nombre")
        } catch (_: Exception) {
            aviso("No pude descargar el archivo.")
        }
    }

    // ---------------------------------------------------------------------------
    // Barras del celular del mismo color que la página (claro u oscuro)

    fun pintarBarras() {
        web?.evaluateJavascript("getComputedStyle(document.body).backgroundColor") { v ->
            val m = Regex("""rgba?\((\d+),\s*(\d+),\s*(\d+)""").find(v ?: "") ?: return@evaluateJavascript
            val (r, g, b) = m.destructured
            val color = Color.rgb(r.toInt(), g.toInt(), b.toInt())
            window.statusBarColor = color
            window.navigationBarColor = color
            barrasClaras((r.toInt() * 299 + g.toInt() * 587 + b.toInt() * 114) / 1000 > 140)
        }
    }

    @Suppress("DEPRECATION")
    private fun barrasClaras(claras: Boolean) {
        var f = window.decorView.systemUiVisibility
        f = if (claras) f or View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR or View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR
        else f and View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR.inv() and View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR.inv()
        window.decorView.systemUiVisibility = f
    }

    /** Le cuenta algo a la página (por ejemplo, el resultado de "Probar") como un evento de JavaScript. */
    fun avisarPagina(evento: String, detalle: JSONObject) {
        runOnUiThread {
            web?.evaluateJavascript("window.dispatchEvent(new CustomEvent('$evento', { detail: $detalle }))", null)
        }
    }

    // ---------------------------------------------------------------------------
    // Bloqueo con huella: al abrir la app y si estuvo cerrada más de 3 minutos

    private fun pedirHuellaSiToca() {
        if (web == null || !Config.bloqueo(this) || !Puente.bloqueoDisponible(this) || Build.VERSION.SDK_INT < 30) return
        val ausente = salioEn > 0 && SystemClock.elapsedRealtime() - salioEn > 3 * 60_000
        if (desbloqueada && !ausente) return
        desbloqueada = false
        mostrarCandado()
        pedirHuella()
    }

    private fun mostrarCandado() {
        if (candado != null) return
        val c = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setBackgroundColor(fondo)
            isClickable = true
            addView(ImageView(this@MainActivity).apply { setImageResource(R.mipmap.ic_launcher); layoutParams = LinearLayout.LayoutParams(dp(76), dp(76)) })
            addView(texto("Pilas está bloqueada", 20f, negrita = true).centrado().margen(arriba = 18))
            addView(boton("Desbloquear") { pedirHuella() }.apply { layoutParams = LinearLayout.LayoutParams(dp(220), dp(50)).apply { topMargin = dp(18) } })
        }
        candado = c
        raiz.addView(c, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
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
                candado?.let { raiz.removeView(it) }
                candado = null
            }
        })
    }

    // ---------------------------------------------------------------------------
    // Piezas (sin XML ni librerías)

    private fun texto(t: String, tam: Float, negrita: Boolean = false, color: Int = tinta) = TextView(this).apply {
        text = t
        textSize = tam
        setTextColor(color)
        if (negrita) typeface = Typeface.DEFAULT_BOLD
        setLineSpacing(0f, 1.15f)
    }

    private fun TextView.centrado(): TextView { gravity = Gravity.CENTER_HORIZONTAL; textAlignment = View.TEXT_ALIGNMENT_CENTER; return this }

    private fun boton(t: String, secundario: Boolean = false, accion: () -> Unit) = Button(this).apply {
        text = t
        isAllCaps = false
        textSize = 16f
        setTextColor(if (secundario) azul else Color.WHITE)
        background = GradientDrawable().apply {
            cornerRadius = dp(14).toFloat()
            if (secundario) { setColor(Color.WHITE); setStroke(dp(1), Color.parseColor("#C9D0EA")) } else setColor(azul)
        }
        setOnClickListener { accion() }
        layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(52)).apply { topMargin = dp(12) }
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
