package co.pilas.lector

/**
 * Qué notificaciones salen del celular. Solo las que parecen un movimiento de plata
 * (un monto en pesos + una palabra como "compra", "pagaste", "recibiste").
 * Nunca se mandan códigos de verificación ni mensajes de chats.
 */
object Filtro {
    /** Apps de chat: un amigo (o el propio bot de Pilas) puede escribir "$20.000" y no es tu banco. */
    private val CHATS = setOf(
        "org.telegram.messenger", "org.telegram.messenger.web", "org.telegram.plus", "org.thunderdog.challegram",
        "com.whatsapp", "com.whatsapp.w4b", "com.facebook.orca", "com.facebook.katana", "com.instagram.android",
        "org.thoughtcrime.securesms", "com.discord", "com.Slack", "com.google.android.apps.dynamite",
        "com.microsoft.teams", "jp.naver.line.android", "com.viber.voip", "com.snapchat.android",
        "com.zhiliaoapp.musically", "com.twitter.android", "com.linkedin.android",
    )

    private val MONTO = Regex("""(\$|COP|USD)\s?\d|\d\s?(COP|USD|pesos|d[oó]lares)(?!\p{L})""", RegexOption.IGNORE_CASE)
    private val MOVIMIENTO = Regex(
        """(compra|pag(o|aste|aron)|envi(o|ó|aste)|env[ií]o|recib(iste|es|ió|imos)|recep|retir(o|aste)|sacaste|pasaste|transfer|transfir|transacci|d[eé]bit|abon|consign|dep[oó]sit|recarg|cargo|cobro|cuota|comisi[oó]n|devoluci|devolvi|reembols|revers|reintegr|anulaci|n[oó]mina|aprobad|movimiento|te (lleg|envi|gir)|\bcon (nu|visa|mastercard|.*(d[eé]bito|cr[eé]dito)))""",
        RegexOption.IGNORE_CASE,
    )

    // ---- Códigos: esto NUNCA sale del celular. Mismas reglas que lib/notificaciones.ts (si cambias una, cambia la otra).
    private const val NUM = """\d(?:[ -]?\d){3,7}(?![\d.,]*\d)"""
    private val CODIGO = listOf(
        """(?<![\d.,${'$'}*])$NUM\s+es\s+(?:tu|el|su)\s+(?:c[oó]digo|clave|token|otp|pin)""",
        """(?:usa|ingresa|digita|escribe)\s+(?:el\s+|tu\s+)?(?:c[oó]digo\s+|clave\s+|token\s+|pin\s+)?$NUM""",
        """(?:c[oó]digo|clave|token|otp|pin)(?:\s+(?:de\s+(?:verificaci[oó]n|seguridad|acceso|confirmaci[oó]n)|din[aá]mica|temporal|[uú]nic[oa]|otp|sms))*\s*(?:es|:|-)?\s*(?<![\d.,${'$'}*])$NUM""",
        """(?<!\p{L})para (?:aprobar|autorizar|confirmar|completar|finalizar) (?:tu|la|esta|el|una)(?!\p{L})""",
    ).map { Regex(it, RegexOption.IGNORE_CASE) }

    /** Palabras de códigos que también salen en compras de verdad ("con código QR", "no compartas tu clave"). */
    private val DELICADO = Regex("""(?<!\p{L})(c[oó]digo|clave|otp|contrase[ñn]a|token|verificaci[oó]n|no (lo |los |las |la )?compartas)(?!\p{L})""", RegexOption.IGNORE_CASE)

    /** Un verbo en pasado: la plata YA se movió ("recibiste un código" no cuenta). */
    private val HECHO = Regex(
        """(?<!\p{L})(compraste|pagaste|enviaste|recibiste(?! (?:una? |el |tu )?(?:nuev[ao] )?(?:solicitud|c[oó]digo|clave|token|mensaje))|retiraste|transferiste|sacaste|pasaste|recargaste|abonaste|realizaste|hiciste|recibimos tu pago|te (envi(ó|o|aron)|transfiri(ó|o|eron)|consign(ó|o|aron)|abon(ó|o|aron)|lleg(ó|o)|devolvimos|pagaron))(?!\p{L})""",
        RegexOption.IGNORE_CASE,
    )
    /** O dicho como aviso del banco ("le informa Compra por…"). No basta si el texto trae un código. */
    private val AVISO = Regex(
        """(?<!\p{L})(le informa|(compra|transacci[oó]n|transferencia|pago) (aprobad[ao]|exitos[ao]|realizad[ao]|recibid[ao])|(compra|pago|retiro|transferencia|consignaci[oó]n) por)(?!\p{L})""",
        RegexOption.IGNORE_CASE,
    )
    private val DESDE_CODIGO = Regex("""(?<!\p{L})(c[oó]digo|clave|token|otp|pin)(?!\p{L}).*$""", RegexOption.IGNORE_CASE)

    fun esChat(paquete: String): Boolean = paquete in CHATS

    /** Un código para entrar o aprobar algo. "Compraste en ARA. Código de aprobación 8842" no lo es: es el recibo. */
    fun esCodigo(texto: String): Boolean =
        (CODIGO.any { it.containsMatchIn(texto) } && !HECHO.containsMatchIn(DESDE_CODIGO.replace(texto, "$1"))) ||
            (DELICADO.containsMatchIn(texto) && !HECHO.containsMatchIn(texto) && !AVISO.containsMatchIn(texto))

    fun pareceMovimiento(texto: String): Boolean =
        texto.length in 12..1500 && MONTO.containsMatchIn(texto) && MOVIMIENTO.containsMatchIn(texto) && !esCodigo(texto)
}
