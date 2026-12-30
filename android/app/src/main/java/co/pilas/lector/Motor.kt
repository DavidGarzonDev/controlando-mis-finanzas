package co.pilas.lector

import android.annotation.SuppressLint
import android.content.Context
import android.content.MutableContextWrapper
import android.content.pm.ApplicationInfo
import android.graphics.Bitmap
import android.graphics.Color
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.view.ViewGroup
import android.webkit.RenderProcessGoneDetail
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout

/**
 * El motor de Pilas: una sola página (pantallas + base de datos) para toda la app.
 * Con la app abierta se ve en pantalla; con la app cerrada se prende sin pantalla para leer una compra
 * o mandar el aviso de la mañana, y se apaga sola a los dos minutos para no gastar memoria.
 * Nunca hay dos a la vez: las dos escribirían la misma base.
 */
object Motor {
    private const val LIMITE = 60_000L
    private const val OCIO = 120_000L

    private val ui = Handler(Looper.getMainLooper())

    // Todo esto se toca solo en el hilo principal
    @SuppressLint("StaticFieldLeak") // el contexto de fondo es el de la aplicación; el de la pantalla se suelta al salir
    private var web: WebView? = null
    private var contexto: MutableContextWrapper? = null
    @SuppressLint("StaticFieldLeak")
    private var pantalla: MainActivity? = null
    private var lista = false

    /** true mientras la página abierta es la de Pilas (el puente solo le responde a ella). */
    @Volatile
    var paginaPropia = false
        private set

    private class Tarea(val js: String, val fin: ((Boolean) -> Unit)?) { var lanzada = false }

    private val tareas = LinkedHashMap<Int, Tarea>()
    private var numero = 0
    private var ultimaRespuesta = 0L

    private val apagado = Runnable { if (pantalla == null && tareas.isEmpty()) apagar() }

    /**
     * Le pide algo a Pilas (una expresión que devuelve una promesa) y avisa si salió bien.
     * unica: si ya hay una igual esperando su turno, no se repite.
     */
    fun pedir(c: Context, js: String, unica: Boolean = false, fin: ((Boolean) -> Unit)? = null) {
        val app = c.applicationContext
        ui.post {
            if (unica && tareas.values.any { it.js == js && !it.lanzada }) return@post
            val n = ++numero
            tareas[n] = Tarea(js, fin)
            ui.postDelayed({ if (tareas.containsKey(n)) vencio(n) }, LIMITE)
            if (!prender(app)) return@post terminar(n, false)
            if (lista) lanzar(n) else comprobar()
        }
    }

    /** Algo rápido para la página, solo si ya está prendida. */
    fun decir(js: String) = ui.post { if (lista) web?.evaluateJavascript(js, null) }

    /** La página avisa que ya puede recibir pedidos. */
    fun paginaLista() = ui.post {
        if (lista || web == null) return@post
        lista = true
        Log.i("Pilas", "página lista, ${tareas.size} pedidos esperando")
        tareas.keys.toList().forEach { if (tareas[it]?.lanzada == false) lanzar(it) }
        web?.context?.applicationContext?.let { Cola.procesar(it) } // lo que haya quedado en la fila
    }

    /**
     * El aviso de la página puede cruzarse con el "empezó a cargar" de Android si el celular está ocupado,
     * y entonces parecería que nunca estuvo lista. Por eso también se le pregunta.
     */
    private fun comprobar() { web?.evaluateJavascript("!!window.PilasLocal") { if (it == "true") paginaLista() } }

    /** La página terminó un pedido. */
    fun hecho(n: Int, bien: Boolean) = ui.post {
        ultimaRespuesta = System.currentTimeMillis()
        terminar(n, bien)
    }

    private fun lanzar(n: Int) {
        val t = tareas[n] ?: return
        t.lanzada = true
        web?.evaluateJavascript(
            "Promise.resolve().then(()=>${t.js}).then(()=>PilasApp.hecho($n,true),(e)=>{console.error(e);PilasApp.hecho($n,false)})", null,
        )
    }

    /** Pasó un minuto sin respuesta. Si la página no contesta nada, está pegada: se abre otra vez (la fila sigue guardada). */
    private fun vencio(n: Int) {
        val pegada = tareas[n]?.lanzada == true && System.currentTimeMillis() - ultimaRespuesta >= LIMITE
        terminar(n, false)
        if (pegada) reiniciar()
    }

    private fun reiniciar() {
        val a = pantalla
        apagar()
        tareas.keys.toList().forEach { terminar(it, false) }
        a?.reabrir()
    }

    private fun terminar(n: Int, bien: Boolean) {
        val t = tareas.remove(n) ?: return
        try { t.fin?.invoke(bien) } catch (_: Exception) {}
        // Sin pantalla y sin haber abierto nunca: se apaga para empezar limpia la próxima vez
        if (!bien && !lista && pantalla == null && tareas.isEmpty()) apagar() else programarApagado()
    }

    private fun programarApagado() {
        ui.removeCallbacks(apagado)
        if (pantalla == null && web != null) ui.postDelayed(apagado, OCIO)
    }

    private fun apagar() {
        ui.removeCallbacks(apagado)
        val w = web ?: return
        web = null
        contexto = null
        lista = false
        paginaPropia = false
        (w.parent as? ViewGroup)?.removeView(w)
        w.destroy()
    }

    // ---------------------------------------------------------------------------
    // La pantalla

    fun mostrarEn(a: MainActivity, donde: FrameLayout): Boolean {
        if (!prender(a.applicationContext)) return false
        val w = web ?: return false
        ui.removeCallbacks(apagado)
        pantalla = a
        contexto?.baseContext = a // los menús y diálogos de la página necesitan la pantalla
        (w.parent as? ViewGroup)?.removeView(w)
        w.setBackgroundColor(a.fondo)
        donde.addView(w, 0, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        if (lista) a.paginaVisible()
        return true
    }

    fun soltar(a: MainActivity) {
        if (pantalla !== a) return
        pantalla = null
        val w = web ?: return
        (w.parent as? ViewGroup)?.removeView(w)
        contexto?.baseContext = a.applicationContext
        programarApagado()
    }

    /** Atrás dentro de Pilas. false = ya no hay más atrás. */
    fun atras(): Boolean {
        val w = web ?: return false
        if (!w.canGoBack()) return false
        w.goBack()
        return true
    }

    fun preguntar(js: String, respuesta: (String) -> Unit) { web?.evaluateJavascript(js) { respuesta(it ?: "") } }

    // ---------------------------------------------------------------------------

    @SuppressLint("SetJavaScriptEnabled", "JavascriptInterface")
    private fun prender(app: Context): Boolean {
        if (web != null) return true
        return try {
            if (app.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0) WebView.setWebContentsDebuggingEnabled(true)
            val ctx = MutableContextWrapper(app)
            val w = WebView(ctx)
            contexto = ctx
            web = w
            w.setBackgroundColor(Color.TRANSPARENT)
            w.settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                allowFileAccess = false
                setSupportZoom(false)
                builtInZoomControls = false
                textZoom = 100
            }
            // Con la app cerrada también tiene que alcanzar a leer la compra
            w.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false)
            w.addJavascriptInterface(Puente(app), "PilasApp")
            w.webViewClient = Cliente(app)
            w.webChromeClient = object : WebChromeClient() {
                override fun onShowFileChooser(v: WebView, recibir: ValueCallback<Array<Uri>>, p: FileChooserParams): Boolean =
                    pantalla?.elegirArchivo(recibir, p) ?: false
            }
            paginaPropia = true // lo único que se carga aquí es la página de Pilas
            w.loadUrl(PaginaLocal.INICIO)
            true
        } catch (_: Exception) { // sin WebView, o actualizándose en este momento
            web = null
            contexto = null
            false
        }
    }

    private class Cliente(private val app: Context) : WebViewClient() {
        private fun propia(url: String?) = Uri.parse(url ?: "").let { it.scheme == "https" && it.host == PaginaLocal.HOST }

        override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
            if (request.url.host == PaginaLocal.HOST) PaginaLocal.responder(app, request.url.path) else null

        /** La única página que se abre aquí es la de Pilas; lo demás (GitHub, PayPal…) se abre en su app. */
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            if (propia(request.url.toString())) return false
            if (request.url.scheme in setOf("https", "mailto", "tel")) pantalla?.abrirAfuera(request.url)
            return true
        }

        override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) {
            paginaPropia = propia(url)
            lista = false
        }

        override fun onPageFinished(view: WebView, url: String?) {
            paginaPropia = propia(url)
            if (!lista) comprobar()
            pantalla?.paginaVisible()
        }

        /** Android cerró la página por falta de memoria: se abre otra vez (lo guardado no se pierde). */
        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            if (view !== web) return true
            reiniciar()
            return true
        }
    }
}
