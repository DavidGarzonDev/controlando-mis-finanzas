import type { ComponentProps } from 'react';
import type App from '../../components/App';
import { cargarTodo } from '../../lib/cargar';
import { asegurarEsquema } from './motor';

export type Datos = ComponentProps<typeof App>;
const FOTO = 'pilas-foto';

/** Todo lo que muestra la app para el mes de la dirección (?mes=2026-11) o el actual. */
export async function cargar(): Promise<Datos> {
  await asegurarEsquema();
  const mes = new URLSearchParams(location.search).get('mes') ?? undefined;
  const d = await cargarTodo(mes);
  if (!mes) {
    try { localStorage.setItem(FOTO, JSON.stringify(d)); } catch { /* sin espacio: la próxima abre un poco más lento */ }
  }
  return d;
}

/** Lo último que se vio: se pinta al instante mientras la base de datos termina de abrir. */
export function ultimaFoto(): Datos | null {
  if (location.search) return null;
  try {
    const d = JSON.parse(localStorage.getItem(FOTO) ?? 'null') as Datos | null;
    // Si cambió el mes, la foto ya no sirve
    return d && d.mes === new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota', year: 'numeric', month: '2-digit' }).format(new Date()).slice(0, 7) ? d : null;
  } catch {
    return null;
  }
}
