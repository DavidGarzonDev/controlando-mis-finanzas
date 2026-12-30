import { BANCOS, bancoEnTexto } from './bancos';

/**
 * ¿Quién mandó la notificación? Solo se registra sola la plata que avisa un banco, una billetera,
 * o un SMS/correo DEL banco. El sistema del celular (batería, almacenamiento, actualizaciones) nunca.
 * De cualquier otra app (Uber, Rappi, una tienda) Pilas pregunta antes de anotar.
 *
 * El celular aplica las mismas reglas antes de mandar algo: si cambias una lista, cambia también
 * android/app/src/main/java/co/pilas/lector/Filtro.kt
 */
export type ClaseFuente = 'banco' | 'wallet' | 'sms' | 'correo' | 'otra' | 'nunca';
export type Fuente = {
  clase: ClaseFuente;
  /** En SMS y correos: ¿quien escribe es un banco? null si no aplica. */
  remitente: 'banco' | 'numero' | 'otro' | null;
  /** Con qué se recuerda "confiar" o "no leer más": la app, o en SMS y correos, quien escribe. */
  clave: string;
  /** Cómo se le dice al usuario ("Uber", "Netflix"). */
  nombre: string;
  /** true si `clave` es toda la app (se puede apagar en el celular). */
  todaLaApp: boolean;
};

const SMS = /(^|[._])(mms|sms|messaging|textra|truecaller)([._]|$)|apps\.messaging/i;
const WALLET = /walletnfcrel|samsungpay|\.spay|[._]wallet([._]|$)/i;
const CORREO = /^com\.google\.android\.gm(\.lite)?$|outlook|[._]mail([._]|$)|[._]email([._]|$)|protonmail|readdle|fsck\.k9/i;
const BANCO = /bancolombia|todo1|nequi|(^|[._])nu([._]|$)|nubank|davivienda|daviplata|bbva|banco|avvillas|occidente|cajasocial|colpatria|scotiabank|(^|[._])itau|rappi[._]?(pay|card|cuenta)|(^|[._])lulo|serfinanza|(^|[._])tuya([._]|$)|(^|[._])dale([._]|$)|movii|(^|[._])uala|pibank|global66|sudameris|pichincha|finandina|bancamia|coopcentral|codensa|(^|[._])addi([._]|$)|sistecredito|powwi|coink|mercadopago|paypal|transfiya|littio/i;
/** El sistema del celular y las apps de fábrica: nunca hablan de tu plata. */
const SISTEMA = /^android$|^com\.android\.|^com\.google\.android\.|^com\.(miui|sec|coloros|oplus|oppo|heytap|vivo|iqoo|transsion|motorola|lge|oneplus|hihonor|huawei|xiaomi|sonyericsson|asus|qualcomm|mediatek)\.|^com\.samsung\.|systemui|securitycenter|powerkeeper|launcher|batter?[yi]|bater[ií]a|cleaner|antivirus|vpn|keyboard|weather|clima/i;
const NOMBRE_SISTEMA = /^(android|(ui|interfaz|servicios|aplicaci[oó]n)? ?(del? )?sistema( android)?|system ui|seguridad|security|bater[ií]a|battery|ajustes|settings|cuidado del dispositivo|device care|administrador de (archivos|tel[eé]fono)|servicios de google.*|google play.*|reloj|tel[eé]fono|calendario|c[aá]mara|galer[ií]a)$/i;
/** Alias de banco que también son palabras o nombres de otras cosas: con ellos solos no basta. */
const AMBIGUOS = new Set(['nu', 'dale', 'tuya', 'villas', 'occidente', 'popular', 'rappi', 'falabella', 'olimpica', 'cash', 'efectivo', 'agrario', 'addi', 'gnb', 'cmr', 'scotia', 'lulo', 'itau']);

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const NOMBRES_BANCO = new Set(
  BANCOS.filter((b) => b.id !== 'otro' && b.id !== 'efectivo').flatMap((b) => [norm(b.nombre), ...b.alias.map(norm)])
    .concat(['redeban', 'credibanco', 'pse', 'visa', 'mastercard', 'rappipay', 'nubank', 'nu colombia', 'todo1', 'paypal', 'mercado pago']),
);
/** "Bancolombia", "BANCO DAVIVIENDA", "Nequi Colombia": el nombre completo es un banco ("Daniela Villas" no). */
export function esNombreDeBanco(s: string): boolean {
  const t = norm(s);
  if (!t) return false;
  if (NOMBRES_BANCO.has(t)) return true;
  const corto = t.replace(/\b(banco|colombia|col|sa|app|mi|alertas?|notificaciones|info|servicio|personas|movil|co)\b/g, ' ').replace(/\s+/g, ' ').trim();
  return NOMBRES_BANCO.has(corto);
}

function appDeBanco(app: string): boolean {
  if (esNombreDeBanco(app)) return true;
  const b = bancoEnTexto(app);
  return Boolean(b && b.alias.some((a) => !AMBIGUOS.has(a) && ` ${norm(app)} `.includes(` ${norm(a)} `)));
}

/** El título de la notificación (quién escribe) va antes de los primeros dos puntos: "85540: Bancolombia le informa…". */
function remitenteDe(texto: string): { quien: string; tipo: 'banco' | 'numero' | 'otro' } {
  const m = texto.match(/^([^:]{1,60}):\s/);
  const quien = (m?.[1] ?? '').trim();
  const cuerpo = m ? texto.slice(m[0].length) : texto;
  const solo = quien.replace(/[\s+()-]/g, '');
  if (esNombreDeBanco(quien)) return { quien, tipo: 'banco' };
  // Sin título, el SMS empieza por el banco: "Bancolombia le informa Compra por…"
  if (/le informa/i.test(quien) || (!m && /le informa/i.test(texto))) return { quien: texto.split(' ')[0], tipo: bancoEnTexto(texto.slice(0, 40)) ? 'banco' : 'otro' };
  if (/^\d{3,6}$/.test(solo)) return { quien, tipo: 'banco' }; // código corto: solo lo usan empresas
  // Un celular cualquiera que dice ser el banco: puede ser estafa → se pregunta
  if (/^\d{7,15}$/.test(solo)) return { quien, tipo: bancoEnTexto(cuerpo.slice(0, 60)) ? 'numero' : 'otro' };
  return { quien, tipo: 'otro' };
}

export function fuenteDe(paquete: string | null | undefined, app: string | null | undefined, texto: string): Fuente {
  const p = paquete ?? '', a = (app ?? '').trim();
  const nombre = a || p || 'esa app';
  const entera = (clase: ClaseFuente): Fuente => ({ clase, remitente: null, clave: p || a.toLowerCase(), nombre, todaLaApp: true });
  const escrita = (clase: 'sms' | 'correo'): Fuente => {
    const r = remitenteDe(texto);
    return { clase, remitente: r.tipo, clave: `${p || a.toLowerCase()}|${norm(r.quien)}`, nombre: r.quien || nombre, todaLaApp: false };
  };
  if (p ? WALLET.test(p) : /wallet|samsung pay/i.test(a)) return entera('wallet');
  if (p ? SMS.test(p) : /^(mensajes?|messages?|sms|mensajer[ií]a)$/i.test(a)) return escrita('sms');
  if (p ? CORREO.test(p) : /^(gmail|outlook|correo|mail|e-?mail|yahoo mail)$/i.test(a)) return escrita('correo');
  if (p && SISTEMA.test(p)) return entera('nunca');
  if (NOMBRE_SISTEMA.test(a)) return entera('nunca');
  // Con paquete, el paquete manda: "Rappi" (domicilios) no es RappiPay, "Falabella" (tienda) no es el banco
  if (p && BANCO.test(p)) return entera('banco');
  if (a && (p ? appDeBanco(a) && !AMBIGUOS.has(norm(a)) : appDeBanco(a))) return entera('banco');
  return entera('otra');
}

/** El aviso sin sus números: para reconocer "otro igual" cuando me dices que no era un movimiento. */
export const plantilla = (texto: string) => norm(texto.replace(/\d[\d.,:/]*/g, ' 0 ')).slice(0, 300);

/** Banco, billetera, o un SMS/correo que escribió el banco. */
export const esDeBanco = (f: Fuente) => f.clase === 'banco' || f.clase === 'wallet' || f.remitente === 'banco';
