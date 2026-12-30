package co.pilas.lector

import android.content.Context
import android.webkit.WebResourceResponse
import java.io.ByteArrayInputStream

/**
 * La página de Pilas viaja dentro de la app (assets/app) y se abre como https://pilas.localhost:
 * una dirección que no existe en internet, así que nada de tu plata pasa por un servidor.
 */
object PaginaLocal {
    const val HOST = "pilas.localhost"
    const val INICIO = "https://$HOST/"

    /**
     * A dónde puede conectarse la página: a sí misma, al dólar oficial (datos.gov.co), a los logos de los bancos
     * y, solo si activas la inteligencia artificial, a Gemini.
     */
    private const val CSP = """
        default-src 'self';
        script-src 'self' 'wasm-unsafe-eval';
        style-src 'self' 'unsafe-inline';
        img-src 'self' data: blob: https://www.google.com https://*.gstatic.com;
        connect-src 'self' data: blob: https://www.datos.gov.co https://generativelanguage.googleapis.com;
        frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'self'
    """

    private val TIPOS = mapOf(
        "html" to "text/html", "js" to "text/javascript", "css" to "text/css", "wasm" to "application/wasm",
        "png" to "image/png", "woff2" to "font/woff2", "svg" to "image/svg+xml", "data" to "application/octet-stream", "bin" to "application/octet-stream",
    )

    fun responder(c: Context, ruta: String?): WebResourceResponse {
        val archivo = (ruta ?: "/").trimStart('/').ifEmpty { "index.html" }
        val tipo = TIPOS[archivo.substringAfterLast('.')]
        val flujo = if (tipo == null || archivo.contains("..")) null else try { c.assets.open("app/$archivo") } catch (_: Exception) { null }
        if (flujo == null) return WebResourceResponse("text/plain", "utf-8", 404, "No existe", emptyMap(), ByteArrayInputStream(ByteArray(0)))
        val cabeceras = mapOf(
            "Content-Security-Policy" to CSP.replace(Regex("\\s+"), " ").trim(),
            "Cache-Control" to if (archivo == "index.html") "no-store" else "max-age=31536000",
            "X-Content-Type-Options" to "nosniff",
        )
        return WebResourceResponse(tipo, if (tipo!!.startsWith("text/")) "utf-8" else null, 200, "OK", cabeceras, flujo)
    }
}
