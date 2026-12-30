/** Pilas con todo en el celular: el chat está adentro y los archivos se guardan en Descargas. */
export const LOCAL: boolean = true;
export const CHAT = 'el chat';
export const DESDE_CHAT = 'Desde el chat';

export async function descargarExcel(mes: string) {
  const [{ csvMovimientos }, { guardarArchivo }] = await Promise.all([import('../../lib/csv'), import('./nativo')]);
  const { nombre, texto } = await csvMovimientos(mes);
  guardarArchivo(nombre, 'text/csv', texto);
}
