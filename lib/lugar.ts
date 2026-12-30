/**
 * Dónde está corriendo Pilas. Aquí: la página web con servidor y bot de Telegram.
 * La app con todo en el celular cambia este archivo por movil/src/lugar.ts.
 */
export const LOCAL: boolean = false;
/** Cómo se llama el lugar donde se escriben los gastos. */
export const CHAT = 'Telegram';
export const DESDE_CHAT = 'Desde Telegram';

export function descargarExcel(mes: string) {
  window.location.href = `/api/exportar?desde=${mes}`;
}
