// La copia de seguridad ida y vuelta: npx tsx movil/pruebas/local.ts respaldo
import assert from 'node:assert/strict';
import { sql } from '../../lib/db';
import * as db from '../../lib/datos';
import { cargarTodo } from '../../lib/cargar';
import { csvMovimientos } from '../../lib/csv';
import { asegurarEsquema } from '../../lib/esquema';
import { contenido, exportar, importar, leerRespaldo } from '../../lib/respaldo';
import { manejarMensaje } from '../../lib/bot';

const MENSAJES = [
  'almuerzo 15 mil con nequi', 'me pagaron 1.100.000 en nu', 'pasé 100 mil de nu a nequi', 'retiré 50 mil de nequi', 'le presté 30 mil a juan por nequi',
  'me prestaron 100 mil en nu', 'cena 120 mil entre 3 con nu', 'me devolvió juan 10 mil', '/tope salidas 150000', '/categoria Mascotas 🐶', 'veterinario 80 mil con nu',
  '/hoy', '/resumen', '/pendientes', '/tarjetas', '/metas', '/deudas', '/debo', '/prestamos', '/cuenta nequi', '/hormiga', '/suscripciones', '/consejos', 'deshacer', 'compré tenis con la nu 250 mil a 6 cuotas',
];

async function main() {
  await asegurarEsquema();
  const cta = { ultimos4: null, franquicia: null, color: null, principal: false };
  await db.guardarCuenta(null, { nombre: 'Nu', banco: 'nu', saldo: 1_000_000, ...cta, principal: true });
  await db.guardarCuenta(null, { nombre: 'Nequi', banco: 'nequi', saldo: 200_000, ...cta });
  await db.guardarDeuda(null, { nombre: 'Tarjeta "Nu", 50%', tipo: 'tarjeta', cupo: 2_000_000, banco: 'nu', franquicia: null, ultimos4: '1234', color: null, saldo: 300_000, cuota: 50_000, tasa: '2,1', prioridad: 1, diaPago: 5, diaCorte: 20 });
  await db.guardarFijo(null, { concepto: 'Gimnasio', monto: 80_000, diaPago: 3 });
  await db.guardarMeta(null, { nombre: "Viaje a L'Isla \\ mar", objetivo: 3_000_000, fechaMeta: '2027-06-01', color: null });
  for (const m of MENSAJES) {
    const r = await manejarMensaje(m);
    const t = typeof r === 'string' ? r : r.texto;
    assert.ok(t && !/no conozco|error/i.test(t), `${m} → ${t}`);
  }

  const antes = await cargarTodo();
  const csv = await csvMovimientos(null);
  const copia = leerRespaldo(JSON.stringify(await exportar()));
  assert.ok(copia, 'la copia se puede leer');
  console.log('copia:', JSON.stringify(contenido(copia!)));

  await db.insertarGasto({ concepto: 'Después de la copia', monto: 5000, categoria: 'Otros', origen: 'web' });
  await importar(copia!);
  assert.deepEqual(JSON.parse(JSON.stringify(await cargarTodo())), JSON.parse(JSON.stringify(antes)), 'todo queda igual al restaurar');
  assert.equal((await csvMovimientos(null)).texto, csv.texto);
  const nuevo = await db.insertarGasto({ concepto: 'Nuevo', monto: 1000, categoria: 'Otros', origen: 'web' });
  const [m] = await sql()`SELECT max(id) AS m, count(*) AS n FROM gastos`;
  assert.equal(Number(nuevo), Number(m.m), 'los ids siguen después de restaurar');

  // Una copia dañada no toca nada
  const mala = structuredClone(copia!);
  mala.tablas.gastos[0].monto = 'no es un número';
  await assert.rejects(importar(mala));
  assert.equal(Number((await sql()`SELECT count(*) AS n FROM gastos`)[0].n), Number(m.n), 'si falla, no se pierde nada');
  assert.equal(leerRespaldo('{"hola":1}'), null);
  assert.equal(leerRespaldo('basura'), null);
  console.log('respaldo: todo bien');
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
