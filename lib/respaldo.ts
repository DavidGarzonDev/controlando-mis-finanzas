import { sql } from './db';
import { asegurarEsquema } from './esquema';

/**
 * Copia de seguridad: todos tus datos en un solo archivo JSON, y cómo volver a ponerlos.
 * Sirve para pasar de la Pilas web a la app, cambiar de celular o recuperarte de un daño.
 * No lleva claves, sesiones, códigos ni llaves de acceso.
 */

/** En este orden se pueden volver a crear (primero lo que otras tablas necesitan). */
const TABLAS = [
  'cuentas', 'deudas', 'fijos', 'metas', 'categorias_propias', 'palabras', 'presupuestos',
  'gastos', 'ingresos', 'transferencias', 'compras_credito', 'abonos', 'pagos_fijos', 'cuotas_marcadas', 'aportes_meta', 'ajustes_saldo',
  'prestamos', 'pagos_prestamo', 'deudas_personas', 'pagos_deuda_persona',
  'retos', 'patrimonio_diario', 'recordatorios_enviados', 'resumenes_semanales',
  'movimientos_auto', 'avisos_dudosos', 'reglas_fuente', 'avisos_ignorados', 'migraciones',
] as const;

export type Respaldo = { pilas: 1; fecha: string; tablas: Record<string, Record<string, unknown>[]> };

export async function exportar(): Promise<Respaldo> {
  await asegurarEsquema();
  const q = sql();
  // Una sola foto: si algo cambia mientras se copia, la copia no queda a medias
  const r = await q.transaction(TABLAS.map((t) => q.query(`SELECT COALESCE(json_agg(t), '[]'::json) AS filas FROM ${t} t`)));
  return {
    pilas: 1,
    fecha: new Date().toISOString(),
    tablas: Object.fromEntries(TABLAS.map((t, i) => [t, (r[i] as { filas: Record<string, unknown>[] }[])[0].filas])),
  };
}

/** Revisa que un archivo sea una copia de Pilas. Devuelve null si no lo es. */
export function leerRespaldo(texto: string): Respaldo | null {
  try {
    const r = JSON.parse(texto) as Respaldo;
    const ok = r?.pilas === 1 && r.tablas && Array.isArray(r.tablas.cuentas) && Array.isArray(r.tablas.gastos)
      && Object.values(r.tablas).every((f) => Array.isArray(f));
    return ok ? r : null;
  } catch {
    return null;
  }
}

/** Para mostrar antes de restaurar: "3 cuentas, 214 gastos…". */
export function contenido(r: Respaldo) {
  const n = (t: string) => r.tablas[t]?.length ?? 0;
  return { cuentas: n('cuentas'), gastos: n('gastos'), ingresos: n('ingresos'), tarjetas: n('deudas'), metas: n('metas'), fecha: r.fecha };
}

/** Cambia todo lo que hay por lo que trae la copia. O queda todo, o no cambia nada. */
export async function importar(r: Respaldo): Promise<void> {
  await asegurarEsquema();
  const q = sql();
  const columnas = (await q.query(
    `SELECT table_name AS t, column_name AS c FROM information_schema.columns WHERE table_schema = 'public' AND table_name = ANY($1)`, [[...TABLAS]],
  )) as { t: string; c: string }[];
  const pasos = [q.query(`TRUNCATE ${TABLAS.join(', ')} RESTART IDENTITY CASCADE`)];
  for (const t of TABLAS) {
    const filas = r.tablas[t] ?? [];
    if (!filas.length) continue;
    const enCopia = new Set(filas.flatMap((f) => Object.keys(f)));
    // Solo las columnas que existen en las dos: una copia vieja o más nueva también entra
    const cols = columnas.filter((x) => x.t === t && enCopia.has(x.c)).map((x) => `"${x.c}"`);
    if (!cols.length) continue;
    pasos.push(q.query(`INSERT INTO ${t} (${cols.join(', ')}) SELECT ${cols.join(', ')} FROM json_populate_recordset(NULL::${t}, $1::json)`, [JSON.stringify(filas)]));
    // Los próximos ids siguen después del último
    if (columnas.some((x) => x.t === t && x.c === 'id') && typeof filas[0].id === 'number') {
      pasos.push(q.query(`SELECT setval(pg_get_serial_sequence('${t}', 'id'), (SELECT MAX(id) FROM ${t}))`));
    }
  }
  pasos.push(q.query(`INSERT INTO migraciones (id) VALUES ('cuota_sin_compras'), ('registro_ajustes') ON CONFLICT DO NOTHING`));
  await q.transaction(pasos);
}
