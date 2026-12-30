import { procesarNotificacion } from '../../lib/automatico';
import { procesarBoton, type Respuesta } from '../../lib/bot';
import { marcarSemana, registrarPatrimonio, resumenSemana, categoriasPropias } from '../../lib/datos';
import { marcarEnviado, mensajeDelDia } from '../../lib/recordatorios';
import { exportar } from '../../lib/respaldo';
import { textoSemana } from '../../lib/semanal';
import { sinHtml } from '../reemplazos/servidor';
import { alCambiar, avisarCambio } from './cambios';
import { yaEmpezo } from './copias';
import { anotar } from './charla';
import { asegurarEsquema, guardarYa } from './motor';
import * as nativo from './nativo';

/**
 * Lo que Pilas hace sola en el celular, con la app abierta o cerrada:
 * leer las notificaciones que dejó Android en la fila, avisar por la mañana y guardar la copia de seguridad.
 */

const ESTADOS_CON_AVISO = new Set(['registrado', 'por_confirmar']);
let leyendo: Promise<void> | null = null;
let otraVez = false;

/** Lee todo lo que está en la fila, de a una y en orden. Si llega algo mientras tanto, da otra vuelta. */
export function leerCola(): Promise<void> {
  // Antes de terminar la bienvenida la fila espera: si traes tus datos, reemplazan todo lo que haya
  if (!yaEmpezo()) return Promise.resolve();
  if (leyendo) { otraVez = true; return leyendo; }
  leyendo = (async () => {
    do {
      otraVez = false;
      for (const n of nativo.cola()) if (!(await leerUna(n))) return;
    } while (otraVez);
  })().finally(() => { leyendo = null; });
  return leyendo;
}

/** false = parar por ahora (la base no abre o van demasiadas en una hora); la fila queda guardada. */
async function leerUna(n: nativo.EnCola): Promise<boolean> {
  const inicio = performance.now();
  const espero = n.llego ? Date.now() - n.llego : 0;
  try {
    await asegurarEsquema();
  } catch (e) {
    console.error('La base no abrió', e);
    return false;
  }
  try {
    const abierta = performance.now();
    const r = await procesarNotificacion(n.texto, {
      app: n.app ?? null, paquete: n.paquete ?? null, id: n.id,
      cuando: n.cuando ? new Date(n.cuando) : null,
      permitidaDesde: n.permitidaDesde ? new Date(n.permitidaDesde) : null,
    });
    if (!r.ok && r.motivo === 'limite') return false;
    const procesada = performance.now();
    const estado = r.ok ? 'registrado' : r.motivo;
    if (r.respuesta && ESTADOS_CON_AVISO.has(estado)) {
      await anotar(false, r.respuesta);
      nativo.avisar(avisoDe(n.id, estado, r.respuesta));
    }
    const anotada = performance.now();
    await guardarYa(); // primero queda escrito; solo entonces sale de la fila
    nativo.leida(n.id, estado, r.resumen ?? '', !r.ok && r.motivo === 'ignorada' && Boolean(r.silenciar));
    const ms = (a: number, b: number) => Math.round(b - a);
    performance.measure('pilas-leer', { start: inicio, detail: { android: n.llego && n.cuando ? n.llego - n.cuando : 0, espero, base: ms(inicio, abierta), leer: ms(abierta, procesada), avisar: ms(procesada, anotada), guardar: ms(anotada, performance.now()) } });
    if (r.ok || r.motivo === 'por_confirmar') avisarCambio();
  } catch (e) {
    console.error('No pude leer una notificación', e);
    nativo.fallo(n.id); // se intenta otra vez después; una sola no tranca la fila
  }
  return true;
}

/** La tarjeta del chat convertida en notificación: título, detalle y los botones que se responden sin abrir la app. */
function avisoDe(clave: string, estado: string, r: Respuesta): nativo.Aviso {
  const [titulo, ...resto] = sinHtml(typeof r === 'string' ? r : r.texto).split('\n').filter((l) => l.trim() && !l.startsWith('Lo registré solo'));
  const botones = typeof r === 'string' ? [] : r.botones.flat();
  const directos = botones.filter((b) => (estado === 'por_confirmar' ? /^pr:[sn]:/ : /^(na|c|m):/).test(b.dato)).slice(0, 3);
  return { clave, titulo, texto: resto.join('\n'), botones: directos };
}

/** Tocaste un botón en la notificación ("Sí, anótalo", "No era un gasto"). */
export async function boton(clave: string, dato: string) {
  const r = await procesarBoton(dato);
  if (r.texto) {
    const t = { texto: r.texto, botones: r.botones ?? [] };
    await anotar(false, t);
    nativo.avisar({ ...avisoDe(clave, 'registrado', t), discreto: true });
  }
  await guardarYa();
  avisarCambio();
}

/** Una vez al día (lo despierta Android en la mañana): pagos que vencen, quincena, cómo vas y el resumen del domingo. */
export async function dia() {
  if (!yaEmpezo()) return;
  await asegurarEsquema();
  await registrarPatrimonio();
  if (localStorage.getItem('avisos-dia') !== 'no') await avisosDeLaManana();
  await copiar();
  await guardarYa();
}

async function avisosDeLaManana() {
  const f = (o: Intl.DateTimeFormatOptions, idioma = 'en-CA') => new Intl.DateTimeFormat(idioma, { timeZone: 'America/Bogota', ...o }).format(new Date());
  if (f({ weekday: 'short' }, 'en-US') === 'Sun' && (await marcarSemana(f({ year: 'numeric', month: '2-digit', day: '2-digit' })))) {
    const s = await resumenSemana();
    if (s.veces) {
      const t = await textoSemana(s, await categoriasPropias());
      await anotar(false, t);
      nativo.avisar(avisoDe('semana', 'registrado', t));
    }
  }
  const t = await mensajeDelDia();
  if (t && (await marcarEnviado())) {
    await anotar(false, t);
    nativo.avisar({ clave: 'dia', titulo: 'Tu día en Pilas', texto: sinHtml(t) });
  }
}

/** Copia automática en el celular (Android la sube a tu cuenta de Google con sus copias). Nunca pisa la buena con una vacía. */
export async function copiar(): Promise<boolean> {
  const r = await exportar();
  if (!r.tablas.cuentas.length && !r.tablas.gastos.length && !r.tablas.ingresos.length) return false;
  return nativo.guardarRespaldo(JSON.stringify(r));
}

let espera: ReturnType<typeof setTimeout> | undefined;
export function cuidarCopias() {
  const ya = () => { clearTimeout(espera); espera = undefined; copiar().catch((e) => console.error('No pude guardar la copia', e)); };
  alCambiar(() => { clearTimeout(espera); espera = setTimeout(ya, 15_000); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && espera) ya(); });
}

/** "Probar": lee una compra de mentiras sin guardar nada. */
export async function probar() {
  const r = await procesarNotificacion('Pagaste $1.000 en PRUEBA PILAS', { app: 'Prueba', prueba: true });
  window.dispatchEvent(new CustomEvent('pilas-prueba', { detail: { ok: r.ok, codigo: 200, resumen: r.resumen ?? '' } }));
}
