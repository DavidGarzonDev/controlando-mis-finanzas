import { bancoEnTexto } from './bancos';
import { montoEnDolares } from './trm';

/**
 * Lee el texto de una notificación, SMS o correo de un banco colombiano y dice qué pasó.
 * Ejemplos que entiende:
 *  - "Bancolombia: Compraste $45.000,00 en EXITO CALLE 80 con tu T.Deb *1234, el 22/11/2026"
 *  - "Bancolombia le informa Compra por $45.000,00 en RAPPI 12:30. 22/11/2026 T.Cred *1234"
 *  - "Pagaste $15.000 en D1 SAS" (Nequi) · "Enviaste $20.000 a Juan Perez"
 *  - "Recibiste $50.000 de Maria Lopez" · "Juan te envió $20.000"
 *  - "Compra aprobada por $12.500 en UBER TRIP con tu tarjeta Nu"
 *  - "Retiraste $100.000 en cajero" · "Transferiste $50.000 a la cuenta *5678"
 *  - "Recibimos tu pago de $200.000" (pago a la tarjeta) · "Te devolvimos $45.000 de RAPPI" (devolución)
 *  - Google Wallet: "EXITO: COP 69,480.00 con Nu Mastercard" · en dólares: "Compra por USD 15,99 en NETFLIX"
 * No registra códigos de verificación, compras rechazadas, solicitudes de plata, promociones ni avisos sin monto.
 */

export type Notificacion = {
  tipo: 'gasto' | 'ingreso' | 'retiro' | 'transferencia' | 'pago_tarjeta' | 'devolucion';
  /** En pesos. Si la compra fue en dólares, 0 hasta convertirla (ver usd). */
  monto: number;
  /** Monto en dólares (compras en USD): se pasa a pesos con la TRM del día. */
  usd?: number;
  /** Comercio o persona, ya en formato bonito ("Exito Calle 80", "Juan Perez"). */
  comercio: string | null;
  /** Banco que la mandó (id de lib/bancos), si se reconoce. */
  banco: string | null;
  /** Últimos 4 dígitos de la cuenta o tarjeta de origen ("*1234", "terminada en 1234"). */
  ultimos4: string | null;
  /** Últimos 4 de la cuenta destino en transferencias ("a la cuenta *5678"). */
  destino4: string | null;
  /** true si dice que fue con tarjeta de crédito. */
  credito: boolean;
  /** true si lo dice sin duda (un verbo en pasado o el formato del banco). Si es false, Pilas pregunta antes de anotar. */
  segura: boolean;
  /** Un verbo en pasado y nada raro: sirve hasta para apps que no son bancos ("Pagaste $18.000 por tu viaje"). */
  firme: boolean;
};

/** Palabra completa, con tildes: `\b` de JavaScript no las entiende. */
const palabra = (x: string, flags = 'iu') => new RegExp(`(?<![\\p{L}\\d])(?:${x})(?![\\p{L}\\d])`, flags);

/** Un código para aprobar algo ("Usa 493021 para…", "771203 es tu clave dinámica"): nunca es un movimiento, aunque traiga monto. */
const NUM = '\\d(?:[ -]?\\d){3,7}(?![\\d.,]*\\d)';
const OTP = [
  new RegExp(`(?<![\\d.,$*])${NUM}\\s+es\\s+(?:tu|el|su)\\s+(?:c[oó]digo|clave|token|otp|pin)`, 'iu'),
  new RegExp(`(?:usa|ingresa|digita|escribe)\\s+(?:el\\s+|tu\\s+)?(?:c[oó]digo\\s+|clave\\s+|token\\s+|pin\\s+)?${NUM}`, 'iu'),
  new RegExp(`(?:c[oó]digo|clave|token|otp|pin)(?:\\s+(?:de\\s+(?:verificaci[oó]n|seguridad|acceso|confirmaci[oó]n)|din[aá]mica|temporal|[uú]nic[oa]|otp|sms))*\\s*(?:es|:|-)?\\s*(?<![\\d.,$*])${NUM}`, 'iu'),
  palabra('para (?:aprobar|autorizar|confirmar|completar|finalizar) (?:tu|la|esta|el|una)'),
];
/** Palabras delicadas que también salen en compras de verdad ("con código QR", "si no fuiste tú, cambia tu clave"). */
const DELICADO = palabra('c[oó]digo|clave|otp|contrase[ñn]a|no (?:lo |los |las |la )?compartas|token|verificaci[oó]n');

/** Verbos de algo que YA pasó. */
const HECHO = palabra('compraste|pagaste|enviaste|recibiste(?! (?:una? |el |tu )?(?:nuev[ao] )?(?:solicitud|c[oó]digo|mensaje|bono|cup[oó]n|descuento|beneficio|notificaci|factura|oferta|regalo|cr[eé]dito|[\\d.]+ puntos))|retiraste|transferiste|sacaste|pasaste|recargaste|abonaste|realizaste|hiciste|recibimos tu pago|te (?:envi[oó]|enviaron|transfiri[oó]|transfirieron|consign[oó]|consignaron|abonaron|abon[oó]|lleg[oó]|devolvimos|pagaron)');
/** O dicho como aviso del banco: "le informa Compra por…", "Compra aprobada…". */
const AVISO = palabra('le informa|(?:compra|transacci[oó]n|transferencia|pago) (?:aprobad[ao]|exitos[ao]|realizad[ao]|recibid[ao])|(?:compra|pago|retiro|transferencia|consignaci[oó]n) por');
/** Lo dice sin duda: un verbo en pasado, o "le informa / exitosa / aprobada". */
const firme = (t: string) => HECHO.test(t) || palabra('le informa|exitos[ao]|aprobad[ao]').test(t);
const paso = (t: string) => HECHO.test(t) || AVISO.test(t);

/** No pasó la plata: nunca se registra. */
const RECHAZADO = palabra('rechazad[ao]|declinad[ao]|cancelad[ao]|no (?:fue|ha sido) (?:aprobad|exitos|posible|autorizad)[\\p{L}]*|no se (?:pudo|realiz)[\\p{L}]*|fallid[ao]|fondos insuficientes|saldo insuficiente');
/** Todavía no ha pasado (cobros que te piden, recordatorios): solo cuenta si además dice que ya lo hiciste. */
const PENDIENTE = palabra('te (?:est[aá] )?(?:pidi[oó]|cobrando|solicit[\\p{L}]*)|solicitud de (?:plata|dinero|pago|cobro)|recuerda pagar|pago m[ií]nimo|tu extracto|fecha l[ií]mite|vence|programad[ao]|agendad[ao]|antes del|realiza tu pago|paga (?:tu|aqu[ií]|ya|en|f[aá]cil)|factura');
/** Informativo o promoción: se ignora si no hay un movimiento de verdad en el texto. */
const INFORMATIVO = palabra('preaprobad[\\p{L}]*|cupo disponible|recuerda que');
const PROMO = palabra('promo[\\p{L}]*|descuento|sorteo|oferta|gana(?:r|s)?|participa|cashback|beneficio');

/** Habla de algo que podría pasar: "Haz tu primera compra de $50.000", "Con un pago de $30.000 obtén…", "Tu próximo cobro". */
const CONDICIONAL = palabra('haz|realiza|obt[eé]n|aprovecha|solicita|puedes|podr[aá]s|pr[oó]xim[ao]s?|ser[aá]|ser[aá]n|se (?:har[aá]|cobrar[aá]|debitar[aá])|te (?:cobraremos|debitaremos|descontaremos)|vamos a|por cada|si (?:compras|pagas|recibes|env[ií]as|recargas)|cuando (?:compres|pagues|recibas)|hasta (?:por )?(?=\\$)|desde (?=\\$)|a partir de|o m[aá]s|mayor(?:es)? (?:a|de)|m[ií]nim[ao]s? de|ll[eé]vate|disfruta|invita|refiere|con[oó]ce|descubre|ma[ñn]ana|cotiza|simula');
/** Plata que no es plata: bonos, puntos, cupones, monedas de juegos. */
const NO_ES_PLATA = /(?:\$|COP)\s?\d[\d.,]*\s*(?:mil\s*)?(?:de|en|para)\s+(?:descuentos?|bonos?|cup[oó]n(?:es)?|cr[eé]ditos?|puntos|regalo|monedas|premios?|tu pr[oó]xim[ao])(?!\p{L})/iu;
const COMPRASTE = palabra('compraste|pagaste|compra (?:aprobada|exitosa|por)');
/** Del celular, no de la plata: batería, almacenamiento, datos… */
const DEL_CELULAR = palabra('bater[ií]a|cargador|cargando|ahorro de energ[ií]a|almacenamiento|actualizaci[oó]n (?:disponible|del sistema)|datos m[oó]viles|bluetooth|wi-?fi|usb|temperatura|pasos|calor[ií]as');
/** "¿Fuiste tú?", "¿Reconoces esta compra?": puede que no la hayas hecho. */
const PREGUNTA = /¿[^?]{0,80}(?:fuiste|reconoces|hiciste|realizaste|pagaste|compraste|autorizas)[^?]{0,80}\?/iu;
/** Cobros del banco que no traen verbo: "Cuota de manejo por $18.900", "Débito automático por…". */
const CARGO_BANCO = palabra('cuota de manejo|d[eé]bito autom[aá]tico|debitamos|debitad[ao]|comisi[oó]n|cobro de|cargo (?:por|de)|transacci[oó]n por|recepci[oó]n');
/** "Envío de $20.000 a Juan", "Nequi: Pago en D1 por…": el aviso EMPIEZA por el movimiento, no lo menciona de paso. */
const TITULAR = /(?:^|[:.!]\s*)(?:compra|pago|env[ií]o|transferencia|retiro|consignaci[oó]n|recarga|dep[oó]sito|abono)\s+(?:pse\s+)?(?:de|a|en|con|por|desde|\$|COP)/iu;

const PAGO_TARJETA = /(?<![\p{L}\d])(recibimos tu pago|(pago|abono|pagaste|abonaste)( de)?( \$ ?[\d.,]+)? (a|de|en|para) (tu |la )?(tarjeta|t\.? ?cr[eé]d\w*|cr[eé]dito)|pago (de|a) tu (tarjeta|cr[eé]dito|obligaci[oó]n))(?![\p{L}\d])/iu;
const DEVOLUCION = palabra('te devolvimos|devoluci[oó]n|reembolso|reverso|reversi[oó]n|reintegro|anulaci[oó]n de (?:la )?compra');
/** Nómina y salario: siempre entran, aunque digan "pago de". */
const NOMINA = palabra('n[oó]mina|abono (?:a|en) tu cuenta|pago de (?:tu )?salario');
const INGRESO = palabra('recibiste(?! (?:una? |el |tu )?(?:nuev[ao] )?(?:solicitud|c[oó]digo|mensaje|bono|cup[oó]n|descuento|beneficio|notificaci|factura|oferta|regalo|cr[eé]dito|[\\d.]+ puntos))|recibes|te lleg[oó]|te envi(?:[oó]|aron)|te transfiri(?:[oó]|eron)|te consign[\\p{L}]*|te abon[\\p{L}]*|te deposit[\\p{L}]*|te giraron|te pagaron|abonamos|recepci[oó]n (?:de )?(?:una )?transferencia|consignaci[oó]n (?:recibida|por|de|en)|transferencia (?:por [^.]{0,30})?recibida|dep[oó]sito (?:por|de|en|recibido)|ingres[oó] (?:dinero|plata|a tu cuenta)');
const RETIRO = palabra('retiraste|retiro (?:en|por|de)|sacaste');
const TRANSFERENCIA = palabra('transferiste|transferencia (?:de|desde|por|exitosa|enviada)|env[ií]o exitoso');
const RECARGA = palabra('recargaste|recarga (?:exitosa|por|de|a)');
const GASTO = palabra('compraste|compra (?:aprobada|exitosa|realizada|por|de|en)|compra(?= (?:\\$|COP))|pagaste|pasaste|pago (?:exitoso|por|de|en|a)|enviaste|env[ií]o (?:de|por|a)|debitamos|d[eé]bito (?:autom[aá]tico|por|de)|cargo (?:por|de)|cobro (?:de|por)|cuota de manejo|comisi[oó]n (?:de|por)|pagos? pse|transacci[oó]n (?:aprobada|exitosa|por)|recargaste|recarga (?:exitosa|por|de|a)');

/** "…en su cuenta de Nequi", "…a la cuenta Bancolombia *5678", "…a la llave @juan": el banco de quien recibe. */
const DESTINO = /\b(?:en su cuenta|a (?:la|su) cuenta|a la llave|hacia|cuenta destino|con destino a)\b[^.;]*/gi;
/** "Saldo disponible $480.000", "Cupo: $1.200.000": montos que no son el del movimiento. */
const OTRO_MONTO = /(?:saldo|cupo|disponible|l[ií]mite|pago m[ií]nimo|te quedan?|4x1000)[^$\d.;]{0,30}(?:\$|COP)\s?\d[\d.,]*/giu;

/** Lo que va después de un número que NO es plata: "20 %", "$20 GB", "500 puntos". */
const UNIDAD = String.raw`(?![\d.,]*\s?(?:%|por ciento|[KMGT]i?B\b|mAh\b|kWh\b|km\b|kg\b|puntos|monedas|minutos|horas|d[ií]as))`;
const RE_MONTO = new RegExp(String.raw`(?:\$|(?<!\p{L})COP)\s?(\d[\d.,]*)${UNIDAD}(\s?mil(?:lones|l[oó]n)?(?!\p{L}))?|(?<![\d.,$])(\d[\d.,]*)(\s?mil(?:lones|l[oó]n)?)?(?:\s?de)?\s?(?:COP|pesos)(?!\p{L})`, 'giu');

function aNumero(crudo: string, escala = ''): number | null {
  let t = crudo.replace(/[.,]$/, '');
  const e = Number(t.replace(/[.,]/g, '')) >= 1000 ? '' : escala.trim().toLowerCase(); // "$20.000 mil" es un error de quien escribe
  let n: number;
  if (e) {
    // "$20 mil", "$1,5 millones"
    n = (/^\d+[.,]\d{1,2}$/.test(t) ? Number(t.replace(',', '.')) : Number(t.replace(/[.,]/g, ''))) * (e === 'mil' ? 1000 : 1_000_000);
  } else {
    // Si termina en dos dígitos después del último punto o coma, son centavos: fuera. El resto son miles.
    t = t.replace(/[.,]\d{2}$/, '');
    n = Number(t.replace(/[.,]/g, ''));
  }
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
}

function montosDe(texto: string): { valor: number; en: number }[] {
  return [...texto.matchAll(RE_MONTO)]
    .map((m) => ({ valor: aNumero(m[1] ?? m[3], m[2] ?? m[4]), en: m.index }))
    .filter((x): x is { valor: number; en: number } => x.valor !== null);
}

/** "$45.000,00" → 45000 · "$45,000.00" → 45000 · "$ 1.250.000" → 1250000 · "COP 15000" · "45.000 pesos" · "$20 mil" → 20000 */
export function montoDe(texto: string): number | null {
  return montosDe(texto)[0]?.valor ?? null;
}

/** Con varios montos en el texto, el del movimiento es el que va justo después del verbo ("Llevas $300.000 este mes. Compraste $20.000 en D1"). */
function montoDelMovimiento(t: string): number | null {
  const limpio = t.replace(OTRO_MONTO, (x) => ' '.repeat(x.length));
  const ms = montosDe(limpio);
  if (ms.length < 2) return ms[0]?.valor ?? null;
  const verbo = limpio.search(HECHO) >= 0 ? limpio.search(HECHO) : limpio.search(AVISO);
  return (verbo >= 0 ? ms.find((m) => m.en > verbo && m.en - verbo < 90) : undefined)?.valor ?? ms[0].valor;
}

/** Por debajo de esto no es una compra: es un porcentaje, una cantidad o un centavo de rendimientos. */
const MINIMO = 100;
/** Por encima de esto se pregunta: casi siempre es otra cosa (un cupo, un número de producto). */
const MUY_ALTO = 50_000_000;

const CON_TARJETA = /(?<!\p{L})(?:con|with)\s.*(?:visa|master|amex|american|diners|nu\b|d[eé]bito|cr[eé]dito|banc|nequi|davi|rappi|[•*·]{1,4}\s?\d{4}|\d{4}$)/iu;
const SIGLAS = new Set(['SAS', 'KFC', 'EPM', 'ETB', 'UNE', 'PSE', 'SA', 'BBVA', 'GNB', 'TV', 'PC', 'LTDA', 'BBQ', 'DIAN', 'SOAT', 'EDS']);

/** "EXITO CALLE 80" → "Exito Calle 80" (deja siglas como D1, KFC, SAS). */
function bonito(s: string): string {
  return s
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .map((w) => (/\d/.test(w) || SIGLAS.has(w.toUpperCase()) ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1).toLowerCase()))
    .join(' ')
    .slice(0, 40);
}

function comercioDe(texto: string, tipo: Notificacion['tipo']): string | null {
  // Dónde termina el nombre. "con" y "el" solo cortan si sigue algo del banco: "CREPES CON AMOR" y "RESTAURANTE EL CIELO" van completos.
  const corte = /\s+en\s+(?:tu|su|la\s+cuenta|cta)\b|\s+con\s+(?:tu|su|la\s+tarjeta|tarjeta|t\.|cargo|c[oó]digo|qr|visa|master|nu\b|cup[oó]n|\d|\*)|\s+el\s+(?:d[ií]a\b|\d)|\s+a\s+las\s+\d|\s+a\s+\d+\s+cuotas|\s+(?:desde|por\s+valor|t\.?\s?(?:deb|cred)|tarjeta|cuenta|cta|ref|referencia|aprobad[ao])\b|\s+por\s+(?:\$|COP)|[,.;]\s|[.;]$|\s\d{1,2}:\d{2}|\s\d{1,2}\/\d{1,2}|$/i;
  const tomar = (re: RegExp) => {
    const m = texto.match(re);
    if (!m) return null;
    const resto = m[1];
    const fin = resto.search(corte);
    // "MERCADO PAGO*TIENDA LUZ", "BOLD*CAFE": el comercio es lo que va después de la pasarela de pago
    const s = (fin >= 0 ? resto.slice(0, fin) : resto).replace(/^(?:mercado\s?pago|merpago|payu|dlo?|bold|wompi|epayco|sumup|paypal|pp|ebanx|sq)\s?\*\s?/i, '').replace(/\*\d+/g, '').replace(/\*/g, ' ').replace(/\s\d{1,2}:\d{2}$/, '').trim().replace(/\s+(?:por|en|de|con)$/i, '');
    return s.length >= 2 ? bonito(s) : null;
  };
  if (tipo === 'ingreso') {
    return tomar(/\b(?:de|desde)\s+(?!tu\b|la\b|su\b)([A-ZÁÉÍÓÚÑa-záéíóúñ][\wÁÉÍÓÚÑáéíóúñ .&'-]+)/) ?? tomar(/^([A-ZÁÉÍÓÚÑa-záéíóúñ][\wÁÉÍÓÚÑáéíóúñ .'-]+?)\s+te\s+(?:envi|transfiri|consign)/i);
  }
  return (
    tomar(/\b(?:en|a)\s+(?!tu\b|la cuenta\b|cuenta\b|cajero\b|tu cuenta\b)([A-Z0-9ÁÉÍÓÚÑa-záéíóúñ*][\w*ÁÉÍÓÚÑáéíóúñ .&'/:-]+)/) ??
    null
  );
}

/**
 * Qué pasó. Si el texto dice dos cosas ("Pagaste $20.000 en D1. Recibiste 50 puntos"), manda la primera.
 */
function tipoDe(t: string, esWallet: boolean): Notificacion['tipo'] | null {
  if (PAGO_TARJETA.test(t)) return 'pago_tarjeta';
  if (DEVOLUCION.test(t)) return 'devolucion';
  if (NOMINA.test(t)) return 'ingreso';
  if (RECARGA.test(t)) return /tu (nequi|daviplata|dale|movii|cuenta|billetera)/i.test(t) ? 'ingreso' : 'gasto';
  const donde = (r: RegExp) => { const i = t.search(r); return i < 0 ? Infinity : i; };
  const orden = ([['ingreso', donde(INGRESO)], ['retiro', donde(RETIRO)], ['transferencia', donde(TRANSFERENCIA)], ['gasto', donde(GASTO)]] as const)
    .filter(([, i]) => i !== Infinity)
    .sort((a, b) => a[1] - b[1]);
  const primero = orden[0]?.[0];
  if (!primero) return esWallet ? 'gasto' : null;
  // "Envío de Juan a tu cuenta": entra. (Si dice "desde", es tuya de las dos puntas.)
  if ((primero === 'gasto' || primero === 'transferencia') && !HECHO.test(t) && /\b(env[ií]o|transferencia) de\b.*\ba tu (cuenta|nequi|daviplata)\b/i.test(t) && !/\bdesde\b/i.test(t)) return 'ingreso';
  // A una cuenta con número puede ser tuya (se mira después); a una persona es un envío
  if (primero === 'transferencia') return /\ba\s+(?:la\s+|tu\s+)?(?:cuenta|cta)\b/i.test(t) ? 'transferencia' : 'gasto';
  return primero;
}

/**
 * @param app Nombre de la app que la mostró ("Google Wallet", "Nequi"…): Wallet solo pone el comercio y el monto.
 */
export function leerNotificacion(texto: string, app?: string | null): Notificacion | null {
  const t = texto.replace(/\s+/g, ' ').trim();
  if (!t || OTP.some((r) => r.test(t)) && !HECHO.test(t.replace(/(?<!\p{L})(c[oó]digo|clave|token|otp|pin)(?!\p{L}).*$/iu, '$1'))) return null;
  if (DELICADO.test(t) && !paso(t)) return null;
  if (RECHAZADO.test(t) && !/te devolvimos|reembols/i.test(t)) return null;
  if (PENDIENTE.test(t) && !firme(t)) return null;
  if (INFORMATIVO.test(t) && !paso(t)) return null;
  const talVez = (PROMO.test(t) || CONDICIONAL.test(t)) && !firme(t);
  if (talVez && !AVISO.test(t)) return null;
  if (NO_ES_PLATA.test(t) && !COMPRASTE.test(t)) return null;
  if (DEL_CELULAR.test(t) && !paso(t)) return null;
  // En dólares ("USD 15,99", "US$ 9.99"): se convierte después con la TRM
  const enDolares = /\b(usd|us\$|d[oó]lares?)\b/i.test(t) && !/\bCOP\b/.test(t) ? montoEnDolares(t) : null;
  const monto = enDolares ? 0 : montoDelMovimiento(t);
  if (enDolares ? enDolares.usd < 0.1 : !monto || monto < MINIMO) return null;

  const esWallet = /wallet/i.test(app ?? '');
  // Wallet solo muestra "COMERCIO: $18.500 con Visa Bancolombia". Un anuncio o un pase no dice con qué tarjeta.
  if (esWallet && !GASTO.test(t) && !CON_TARJETA.test(t)) return null;
  const tipo = tipoDe(t, esWallet);
  if (!tipo) return null;

  const cuatro = [...t.matchAll(/(?:\*|terminad[ao] en\s+|final(?:izada)? en\s+|No\.?\s?)(\d{4})\b/gi)].map((m) => m[1]);
  const destino4 = tipo === 'transferencia' ? t.match(/\ba\s+(?:la\s+|tu\s+)?(?:cuenta|cta)\s*(?:\w+\s+)?\*?(\d{4})\b/i)?.[1] ?? null : null;
  const ultimos4 = cuatro.find((x) => x !== destino4) ?? null;

  // Wallet: "EL TEMPLO DE LA MODA: COP 69,480.00 con Nu Mastercard Débito" → el comercio es el título
  const comercioWallet = esWallet && !GASTO.test(t) ? t.split(/:\s/)[0] : null;
  const comercio = tipo === 'retiro' || tipo === 'transferencia' || tipo === 'pago_tarjeta'
    ? null
    : comercioWallet ? bonito(comercioWallet) : comercioDe(t, tipo === 'devolucion' ? 'ingreso' : tipo);

  return {
    tipo,
    monto: monto ?? 0,
    ...(enDolares ? { usd: enDolares.usd } : {}),
    comercio: comercio
      ?? (tipo === 'devolucion' ? comercioDe(t, 'gasto') : RECARGA.test(t) && tipo === 'gasto' ? 'Recarga celular' : tipo === 'ingreso' && /consignaci/i.test(t) ? 'Consignación' : null),
    // El banco que avisa es el tuyo; el de destino ("…en su cuenta de Nequi") no cuenta, salvo si la plata te llegó a ti.
    banco: bancoEnTexto(tipo === 'ingreso' ? t : t.replace(DESTINO, ' '))?.id ?? null,
    ultimos4,
    destino4,
    segura: (firme(t) || AVISO.test(t) || NOMINA.test(t) || DEVOLUCION.test(t) || tipo === 'pago_tarjeta' || CARGO_BANCO.test(t) || TITULAR.test(t) || Boolean(comercioWallet))
      && !talVez && !PREGUNTA.test(t) && !(PROMO.test(t) && tipo === 'ingreso') && (monto ?? 0) < MUY_ALTO,
    firme: HECHO.test(t) && !PREGUNTA.test(t) && !PROMO.test(t) && !CONDICIONAL.test(t) && !DEL_CELULAR.test(t) && (Boolean(enDolares) || (monto ?? 0) >= 1000) && (monto ?? 0) < MUY_ALTO,
    credito: /\b(t\.?\s?cred|tarjeta de cr[eé]dito|cr[eé]dito)\b/i.test(t) && !/\b(d[eé]bito)\b/i.test(t),
  };
}

/** ¿El texto parece una notificación de banco (y no un gasto escrito a mano)? */
export function pareceNotificacion(texto: string): boolean {
  // Lo que escribes tú va en primera persona ("compré", "pagué", "le mandé"): eso no es una notificación.
  if (/\b(compr[eé]|pagu[eé]|gast[eé]|mand[eé]|pas[eé]|retir[eé]|consign[eé]|le di|me pagaron|tengo)(?![\p{L}\d])/iu.test(texto)) return false;
  return /\$\s?\d/.test(texto) && (GASTO.test(texto) || INGRESO.test(texto) || RETIRO.test(texto) || TRANSFERENCIA.test(texto) || PAGO_TARJETA.test(texto) || DEVOLUCION.test(texto)) && texto.length > 18;
}
