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
};

/** Códigos y claves: nunca son un movimiento (y aunque traigan un monto, no se registran). */
const SECRETO = /\b(c[oó]digo|clave din[aá]mica|clave|otp|contrase[ñn]a|no (lo )?compartas|token|verificaci[oó]n)\b/i;
/** No pasó la plata: rechazada, fallida, una solicitud de cobro, una promoción o un recordatorio. */
const NO_PASO = /(?<![\p{L}\d])(rechazad[ao]|declinad[ao]|no (fue|ha sido) (aprobad|exitos)\w*|no se (pudo|realiz)\w*|fallid[ao]|fondos insuficientes|saldo insuficiente|te (est[aá] )?(pidi[oó]|cobrando|solicit\w*)|solicitud de (plata|dinero|pago)|preaprobad\w*|cupo disponible|recuerda (pagar|que)|tu extracto|fecha l[ií]mite|vence (el|ma[ñn]ana|hoy)|programad[ao] para)(?![\p{L}\d])/iu;
/** Promociones: solo se descartan si además no dicen que pasó algo ("Compraste … con 10% de descuento" sí cuenta). */
const PROMO = /(?<![\p{L}\d])(promo\w*|descuento|sorteo|oferta|gana(?:r|s)?|participa|cashback de|beneficio)(?![\p{L}\d])/iu;
const HECHO = /(?<![\p{L}\d])(compraste|pagaste|enviaste|recibiste|retiraste|transferiste|compra aprobada|te enviaron|sacaste)(?![\p{L}\d])/iu;
const PAGO_TARJETA = /(?<![\p{L}\d])(recibimos tu pago|(pago|abono|pagaste|abonaste)( de)?( \$ ?[\d.,]+)? (a|de|en|para) (tu |la )?(tarjeta|t\.? ?cr[eé]d\w*|cr[eé]dito)|pago (de|a) tu (tarjeta|cr[eé]dito|obligaci[oó]n))(?![\p{L}\d])/iu;
const DEVOLUCION = /(?<![\p{L}\d])(te devolvimos|devoluci[oó]n|reembolso|reverso|reversi[oó]n|reintegro|anulaci[oó]n de (la )?compra)(?![\p{L}\d])/iu;
const INGRESO = /\b(recibiste|te lleg[oó]|te envi(?:[oó]|aron)|te transfiri(?:[oó]|eron)|te consign\w*|te giraron|te lleg[oó] plata|abono a tu cuenta|consignaci[oó]n recibida|transferencia recibida|recibes|ingres[oó] (dinero|plata)|te pagaron)(?![\p{L}\d])/iu;
const RETIRO = /\b(retiraste|retiro (en|por|de)|sacaste)(?![\p{L}\d])/iu;
const TRANSFERENCIA = /\b(transferiste|transferencia (de|por|exitosa|enviada)|env[ií]o exitoso)(?![\p{L}\d])/iu;
const GASTO = /\b(compraste|compra( aprobada| exitosa)?( por| de| en)?|pagaste|pasaste|pago (exitoso|por|de|en|a)|enviaste|env[ií]o (de|por|a)|debitamos|d[eé]bito (autom[aá]tico|por|de)|cargo (por|de)|cobro (de|por)|cuota de manejo|comisi[oó]n (de|por)|pagos? pse|transacci[oó]n (aprobada|exitosa|por))(?![\p{L}\d])/iu;
/** Nómina y abonos a tu cuenta también son ingresos. */
const NOMINA = /(?<![\p{L}\d])(n[oó]mina|abono (a|en) tu cuenta|pago de (tu )?salario)(?![\p{L}\d])/iu;

/** "…en su cuenta de Nequi", "…a la cuenta Bancolombia *5678", "…a la llave @juan": el banco de quien recibe. */
const DESTINO = /\b(?:en su cuenta|a (?:la|su) cuenta|a la llave|hacia|cuenta destino|con destino a)\b[^.;]*/gi;

/** "$45.000,00" → 45000 · "$45,000.00" → 45000 · "$ 1.250.000" → 1250000 · "COP 15000" → 15000 */
export function montoDe(texto: string): number | null {
  const m = texto.match(/(?:\$|COP|cop)\s?([\d][\d.,]*)/);
  if (!m) return null;
  // Si termina en dos dígitos después del último punto o coma, son centavos: fuera. El resto son miles.
  const t = m[1].replace(/[.,]$/, '').replace(/[.,]\d{2}$/, '');
  const n = Number(t.replace(/[.,]/g, ''));
  return Number.isFinite(n) && n > 0 ? n : null;
}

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
  const corte = /\s+en\s+(?:tu|su)\b|\s+(?:con|desde|el|a las|por valor|por \$|t\.?\s?(?:deb|cred)|tarjeta|cuenta|cta|ref|referencia|aprobad[ao])\b|[,.;]\s|\s\d{1,2}:\d{2}|\s\d{1,2}\/\d{1,2}|$/i;
  const tomar = (re: RegExp) => {
    const m = texto.match(re);
    if (!m) return null;
    const resto = m[1];
    const fin = resto.search(corte);
    const s = (fin >= 0 ? resto.slice(0, fin) : resto).replace(/\*\d+/g, '').replace(/\*/g, ' ').replace(/\s\d{1,2}:\d{2}$/, '').trim();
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
 * @param app Nombre de la app que la mostró ("Google Wallet", "Nequi"…): Wallet solo pone el comercio y el monto.
 */
export function leerNotificacion(texto: string, app?: string | null): Notificacion | null {
  const t = texto.replace(/\s+/g, ' ').trim();
  if (!t || SECRETO.test(t) || NO_PASO.test(t)) return null;
  if (PROMO.test(t) && !HECHO.test(t)) return null;
  // En dólares ("USD 15,99", "US$ 9.99"): se convierte después con la TRM
  const enDolares = /\b(usd|us\$|d[oó]lares?)\b/i.test(t) && !/\bCOP\b/.test(t) ? montoEnDolares(t) : null;
  const monto = enDolares ? 0 : montoDe(t);
  if (!enDolares && !monto) return null;

  const esWallet = /wallet/i.test(app ?? '');
  const tipo: Notificacion['tipo'] | null = PAGO_TARJETA.test(t)
    ? 'pago_tarjeta'
    : DEVOLUCION.test(t)
      ? 'devolucion'
      : INGRESO.test(t) || NOMINA.test(t)
        ? 'ingreso'
        : RETIRO.test(t)
          ? 'retiro'
          : TRANSFERENCIA.test(t) && /\ba\s+(?:la\s+|tu\s+)?(?:cuenta|cta)\b/i.test(t)
            ? 'transferencia'
            : GASTO.test(t) || TRANSFERENCIA.test(t) || esWallet
              ? 'gasto'
              : null;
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
    comercio: tipo === 'devolucion' && !comercio ? (comercioDe(t, 'gasto') ?? null) : comercio,
    // El banco que avisa es el tuyo; el de destino ("…en su cuenta de Nequi") no cuenta, salvo si la plata te llegó a ti.
    banco: bancoEnTexto(tipo === 'ingreso' ? t : t.replace(DESTINO, ' '))?.id ?? null,
    ultimos4,
    destino4,
    credito: /\b(t\.?\s?cred|tarjeta de cr[eé]dito|cr[eé]dito)\b/i.test(t) && !/\b(d[eé]bito)\b/i.test(t),
  };
}

/** ¿El texto parece una notificación de banco (y no un gasto escrito a mano)? */
export function pareceNotificacion(texto: string): boolean {
  // Lo que escribes tú va en primera persona ("compré", "pagué", "le mandé"): eso no es una notificación.
  if (/\b(compr[eé]|pagu[eé]|gast[eé]|mand[eé]|pas[eé]|retir[eé]|consign[eé]|le di|me pagaron|tengo)(?![\p{L}\d])/iu.test(texto)) return false;
  return /\$\s?\d/.test(texto) && (GASTO.test(texto) || INGRESO.test(texto) || RETIRO.test(texto) || TRANSFERENCIA.test(texto) || PAGO_TARJETA.test(texto) || DEVOLUCION.test(texto)) && texto.length > 18;
}
