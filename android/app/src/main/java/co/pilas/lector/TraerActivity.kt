package co.pilas.lector

import android.annotation.SuppressLint
import android.app.Activity
import android.net.Uri
import android.os.Bundle
import android.view.Gravity
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

/**
 * Trae tus datos de la Pilas de internet que ya usabas: entras como siempre (clave y código) y la app
 * descarga una copia. Allá no se borra ni se cambia nada. Si ya tenías la sesión abierta, ni pregunta.
 */
class TraerActivity : Activity() {
    companion object {
        fun archivo(c: android.content.Context) = File(c.filesDir, "traido.json")
    }

    private val hilo = Executors.newSingleThreadExecutor()
    private lateinit var sitio: String
    private lateinit var aviso: TextView
    private var web: WebView? = null
    private var listo = false

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(estado: Bundle?) {
        super.onCreate(estado)
        sitio = Config.normalizarSitio(intent.getStringExtra("sitio").orEmpty()) ?: return terminar(false, "Escribe la dirección, por ejemplo tu-pilas.vercel.app")
        val dp = resources.displayMetrics.density
        aviso = TextView(this).apply { text = "Entra a tu Pilas de siempre. Apenas entres, traigo tus datos."; textSize = 15f; setPadding((16 * dp).toInt(), (12 * dp).toInt(), (8 * dp).toInt(), (12 * dp).toInt()) }
        val barra = LinearLayout(this).apply {
            gravity = Gravity.CENTER_VERTICAL
            addView(aviso, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
            addView(Button(this@TraerActivity).apply { text = "Cancelar"; isAllCaps = false; setOnClickListener { terminar(false, "") } })
        }
        val w = WebView(this)
        web = w
        w.settings.javaScriptEnabled = true
        w.settings.domStorageEnabled = true
        w.settings.allowFileAccess = false
        CookieManager.getInstance().apply { setAcceptCookie(true); setAcceptThirdPartyCookies(w, false) }
        val host = Uri.parse(sitio).host
        w.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = !(request.url.scheme == "https" && request.url.host == host)
            override fun onPageFinished(view: WebView, url: String?) = probar()
            override fun doUpdateVisitedHistory(view: WebView, url: String?, isReload: Boolean) = probar()
        }
        setContentView(LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            fitsSystemWindows = true
            addView(barra)
            addView(w, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))
        })
        w.loadUrl("$sitio/")
    }

    /** Intenta descargar la copia con tu sesión. 401 = todavía no has entrado: se sigue esperando. */
    private fun probar() {
        if (listo) return
        val cookie = CookieManager.getInstance().getCookie(sitio).orEmpty()
        hilo.execute {
            if (listo) return@execute
            try {
                val con = URL("$sitio/api/respaldo").openConnection() as HttpURLConnection
                con.instanceFollowRedirects = false
                con.connectTimeout = 15_000
                con.readTimeout = 60_000
                con.setRequestProperty("Cookie", cookie)
                con.setRequestProperty("Accept", "application/json")
                val codigo = con.responseCode
                if (codigo == 200) {
                    val texto = con.inputStream.bufferedReader().use { it.readText() }
                    if (texto.startsWith("{\"pilas\":1")) {
                        listo = true
                        archivo(this).writeText(texto)
                        runOnUiThread { terminar(true, "") }
                    }
                } else if (codigo == 404) {
                    runOnUiThread { terminar(false, "Esa Pilas no tiene todavía la opción de llevarse los datos. Actualízala y vuelve a intentar.") }
                }
                con.disconnect()
            } catch (_: Exception) {
                runOnUiThread { if (!listo) aviso.text = "No pude conectarme. Revisa el internet." }
            }
        }
    }

    private fun terminar(bien: Boolean, motivo: String) {
        if (isFinishing) return
        Motor.decir("window.dispatchEvent(new CustomEvent('pilas-traido',{detail:${JSONObject().put("ok", bien).put("motivo", motivo)}}))")
        finish()
    }

    override fun onDestroy() {
        super.onDestroy()
        hilo.shutdown()
        (web?.parent as? ViewGroup)?.removeView(web)
        web?.destroy()
        web = null
    }
}
