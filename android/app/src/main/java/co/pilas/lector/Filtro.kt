package co.pilas.lector

/**
 * Qué notificaciones salen del celular. Solo las que parecen un movimiento de plata
 * (un monto en pesos + una palabra como "compra", "pagaste", "recibiste").
 * Nunca se mandan códigos de verificación, mensajes de chats ni avisos del propio celular (batería, almacenamiento…).
 * De quien no es un banco solo sale si dice claro que pagaste o recibiste, y Pilas pregunta antes de anotar.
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

    /** Un monto de verdad: "$20.000", "20.000 pesos". No cuenta "20 %", "$20 GB" ni "20 puntos". */
    private val MONTO = Regex(
        """(\$|(?<!\p{L})(COP|USD))\s?\d[\d.,]*(?![\d.,]*\s?(%|por ciento|[KMGT]i?B\b|mAh\b|kWh\b|km\b|kg\b|puntos|monedas|minutos|horas|d[ií]as))|\d\s?(mil(lones|l[oó]n)?( de)?\s?)?(COP|USD|pesos|d[oó]lares)(?!\p{L})""",
        RegexOption.IGNORE_CASE,
    )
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

    private const val BANCOS_PAQUETE = """bancolombia|todo1|nequi|(^|[._])nu([._]|$)|nubank|davivienda|daviplata|bbva|banco|avvillas|occidente|cajasocial|colpatria|scotiabank|(^|[._])itau|rappi[._]?(pay|card|cuenta)|(^|[._])lulo|serfinanza|(^|[._])tuya([._]|$)|(^|[._])dale([._]|$)|movii|(^|[._])uala|pibank|global66|sudameris|pichincha|finandina|bancamia|coopcentral|codensa|(^|[._])addi([._]|$)|sistecredito|powwi|coink|mercadopago|paypal|transfiya|littio"""
    private const val SISTEMA_PAQUETE = """^android$|^com\.android\.|^com\.google\.android\.|^com\.(miui|sec|coloros|oplus|oppo|heytap|vivo|iqoo|transsion|motorola|lge|oneplus|hihonor|huawei|xiaomi|sonyericsson|asus|qualcomm|mediatek)\.|^com\.samsung\.|systemui|securitycenter|powerkeeper|launcher|batter?[yi]|bater[ií]a|cleaner|antivirus|vpn|keyboard|weather|clima"""

    // ---- ¿Quién avisa? Mismas listas que lib/fuentes.ts (si cambias una, cambia la otra).
    private fun rx(s: String) = Regex(s, RegexOption.IGNORE_CASE)
    private val SMS = rx("""(^|[._])(mms|sms|messaging|textra|truecaller)([._]|$)|apps\.messaging""")
    private val WALLET = rx("""walletnfcrel|samsungpay|\.spay|[._]wallet([._]|$)""")
    private val CORREO = rx("""^com\.google\.android\.gm(\.lite)?$|outlook|[._]mail([._]|$)|[._]email([._]|$)|protonmail|readdle|fsck\.k9""")
    private val BANCO = rx(BANCOS_PAQUETE)
    private val SISTEMA = rx(SISTEMA_PAQUETE)
    private val BANCO_NOMBRE = rx("""(?<!\p{L})(bancolombia|davivienda|bbva|banco|av villas|avvillas|caja social|colpatria|scotiabank|ita[uú]|falabella|nubank|nu|rappi ?(card|pay)|lulo|serfinanza|tuya|nequi|daviplata|dale|movii|ual[aá]|pibank|global ?66|sudameris|pichincha|finandina|mibanco|bancam[ií]a|coopcentral|codensa|addi|sistecr[eé]dito|redeban|credibanco|pse|visa|mastercard|paypal|mercado pago)(?!\p{L})""")
    private val LE_INFORMA = rx("""^[^:]{0,30}le informa""")

    enum class Clase { BANCO, WALLET, SMS, CORREO, OTRA, NUNCA }

    fun claseDe(paquete: String, app: String): Clase = when {
        WALLET.containsMatchIn(paquete) -> Clase.WALLET
        SMS.containsMatchIn(paquete) -> Clase.SMS
        CORREO.containsMatchIn(paquete) -> Clase.CORREO
        SISTEMA.containsMatchIn(paquete) -> Clase.NUNCA
        BANCO.containsMatchIn(paquete) || BANCO_NOMBRE.containsMatchIn(app) -> Clase.BANCO
        else -> Clase.OTRA
    }

    /**
     * ¿Esta notificación sale del celular? null = sí. Si no, por qué no ("sin_plata", "sistema", "no_es_banco").
     * `permitida`: la prendiste a mano en la lista de apps.
     */
    fun motivoParaNoMandar(paquete: String, app: String, texto: String, permitida: Boolean = false): String? {
        if (esChat(paquete)) return "chat"
        val clase = claseDe(paquete, app)
        if (clase == Clase.NUNCA && !permitida) return "sistema"
        if (!pareceMovimiento(texto)) return "sin_plata"
        if (permitida || clase == Clase.BANCO || clase == Clase.WALLET) return null
        if (clase == Clase.SMS || clase == Clase.CORREO) {
            // El título es quien escribe: un banco, un código corto (85540) o un celular que habla de un banco. Un amigo, no.
            val quien = texto.substringBefore(": ", "")
            val numero = quien.replace(Regex("""[\s+()-]"""), "")
            val delBanco = BANCO_NOMBRE.containsMatchIn(quien) || LE_INFORMA.containsMatchIn(texto) || numero.matches(Regex("""\d{3,6}""")) ||
                (numero.matches(Regex("""\d{7,15}""")) && BANCO_NOMBRE.containsMatchIn(texto.substringAfter(": ").take(60)))
            if (delBanco) return null
            if (clase == Clase.SMS) return "no_es_banco"
        }
        return if (HECHO.containsMatchIn(texto)) null else "no_es_banco"
    }

    /** Un código para entrar o aprobar algo. "Compraste en ARA. Código de aprobación 8842" no lo es: es el recibo. */
    fun esCodigo(texto: String): Boolean =
        (CODIGO.any { it.containsMatchIn(texto) } && !HECHO.containsMatchIn(DESDE_CODIGO.replace(texto, "$1"))) ||
            (DELICADO.containsMatchIn(texto) && !HECHO.containsMatchIn(texto) && !AVISO.containsMatchIn(texto))

    fun pareceMovimiento(texto: String): Boolean =
        texto.length in 12..1500 && MONTO.containsMatchIn(texto) && MOVIMIENTO.containsMatchIn(texto) && !esCodigo(texto)
}
