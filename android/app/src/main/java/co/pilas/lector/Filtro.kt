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

    private val MONTO = Regex("""(\$|COP|cop)\s?\d""")
    private val MOVIMIENTO = Regex(
        """(compra|compraste|pag(o|aste|aron)|envi(o|ó|aste)|recib(iste|es|ió)|retir(o|aste)|transfer|d[eé]bito|abono|consign|cargo|aprobad|movimiento|te (lleg|envi|transfiri))""",
        RegexOption.IGNORE_CASE,
    )
    private val SECRETO = Regex("""(c[oó]digo|clave|otp|contrase[ñn]a|token|no (lo )?compartas)""", RegexOption.IGNORE_CASE)

    fun esChat(paquete: String): Boolean = paquete in CHATS

    fun pareceMovimiento(texto: String): Boolean =
        texto.length in 12..1500 && MONTO.containsMatchIn(texto) && MOVIMIENTO.containsMatchIn(texto) && !SECRETO.containsMatchIn(texto)
}
