import { contenido, exportar, importar, leerRespaldo, type Respaldo } from '../../lib/respaldo';
import { avisarCambio } from './cambios';
import { guardarYa } from './motor';
import { guardarArchivo } from './nativo';

const LISTA = 'pilas-lista';
/** ¿Ya pasaste la pantalla de bienvenida? */
export const yaEmpezo = () => localStorage.getItem(LISTA) === '1';
export const empezar = () => { localStorage.setItem(LISTA, '1'); };
/** Dijiste "empezar de cero": no se te vuelve a ofrecer la copia vieja. */
const DE_CERO = 'pilas-de-cero';
export const deCero = () => localStorage.getItem(DE_CERO) === '1';
export const empezarDeCero = () => { localStorage.setItem(DE_CERO, '1'); };

export function describir(r: Respaldo): string {
  const c = contenido(r);
  const n = (v: number, uno: string, varios: string) => (v ? `${v} ${v === 1 ? uno : varios}` : '');
  const partes = [n(c.cuentas, 'cuenta', 'cuentas'), n(c.gastos, 'gasto', 'gastos'), n(c.ingresos, 'ingreso', 'ingresos'), n(c.tarjetas, 'tarjeta o crédito', 'tarjetas o créditos'), n(c.metas, 'meta', 'metas')].filter(Boolean);
  return `${partes.join(', ') || 'Sin movimientos'} · del ${new Date(c.fecha).toLocaleDateString('es-CO', { timeZone: 'America/Bogota', day: 'numeric', month: 'long', year: 'numeric' })}`;
}

export async function abrirArchivo(f: File): Promise<Respaldo> {
  const r = leerRespaldo(await f.text());
  if (!r) throw new Error('Ese archivo no es una copia de Pilas.');
  return r;
}

export async function restaurar(r: Respaldo) {
  await importar(r);
  await guardarYa();
  empezar();
  avisarCambio();
}

export async function guardarCopiaEnArchivo(): Promise<boolean> {
  const r = await exportar();
  const dia = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date());
  return guardarArchivo(`pilas-copia-${dia}.json`, 'application/json', JSON.stringify(r));
}
