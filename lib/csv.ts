import { mesValido, movimientosParaExportar } from './datos';

/** Los movimientos como CSV para Excel (separado por ; y con tildes bien). */
export async function csvMovimientos(desdeMes: string | null, hastaMes: string | null = null): Promise<{ nombre: string; texto: string }> {
  const desde = mesValido(desdeMes);
  const hasta = mesValido(hastaMes ?? desde);
  const filas = await movimientosParaExportar(desde, hasta);
  const celda = (v: string | number) => {
    const t = String(v);
    return /[;"\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  const csv = [
    ['Fecha', 'Tipo', 'Concepto', 'Categoría', 'Monto', 'Cuenta'].join(';'),
    ...filas.map((f) => [f.fecha, f.tipo, f.concepto, f.categoria, f.monto, f.cuenta].map(celda).join(';')),
  ].join('\r\n');
  return { nombre: desde === hasta ? `movimientos-${desde}.csv` : `movimientos-${desde}-a-${hasta}.csv`, texto: '\uFEFF' + csv };
}
