// Preguntar, confirmar, borrar y aprender. Contra una base LOCAL (borra sus datos):
// NEON_LOCAL_ENDPOINT=http://localhost:4444/sql DATABASE_URL=... AUTH_SECRET=x npx tsx scripts/casos-avisos.ts
import { procesarBoton } from '../lib/bot';
import { procesarNotificacion, type ResultadoAuto } from '../lib/automatico';
import * as db from '../lib/datos';
import { sql } from '../lib/db';
import { asegurarEsquema } from '../lib/esquema';

if (!/localhost|127\.0\.0\.1/.test(process.env.NEON_LOCAL_ENDPOINT ?? '')) throw new Error('Solo contra una base local');
const NEQUI = { app: 'Nequi', paquete: 'com.nequi.MobileApp' }, UBER = { app: 'Uber', paquete: 'com.ubercab' }, NU = { app: 'Nu', paquete: 'com.nu.production' };
const SIS = { app: 'Interfaz del sistema', paquete: 'com.android.systemui' };
let k = 0, bien = 0, mal = 0;
const llega = (texto: string, de: { app: string; paquete: string }, x = {}) => procesarNotificacion(texto, { ...de, id: `a${++k}-${Date.now()}`, cuando: new Date(), ...x });
const estado = (r: ResultadoAuto) => (r.ok ? 'registrado' : r.motivo);
const boton = (r: { respuesta?: unknown }, re: RegExp) => {
  const b = (r.respuesta as { botones: { texto: string; dato: string }[][] })?.botones?.flat().find((x) => re.test(x.texto));
  if (!b) throw new Error(`No hay botón ${re}`);
  return b.dato;
};
const igual = (que: string, a: unknown, b: unknown) => { if (JSON.stringify(a) === JSON.stringify(b)) bien++; else { mal++; console.log(`✗ ${que}: ${JSON.stringify(a)} (esperaba ${JSON.stringify(b)})`); } };
const nequi = async () => (await db.cuentas()).find((c) => c.nombre === 'Nequi')!.saldo / 1000;
const total = async () => { const [r] = await sql()`SELECT (SELECT count(*) FROM gastos) g, (SELECT count(*) FROM ingresos) i, (SELECT count(*) FROM transferencias) t`; return [+r.g, +r.i, +r.t]; };
async function caso(nombre: string, f: () => Promise<void>) {
  await sql()`TRUNCATE gastos, ingresos, transferencias, movimientos_auto, notificaciones_vistas, abonos, compras_credito, prestamos, pagos_prestamo, mensajes_bot, palabras, avisos_dudosos, reglas_fuente, avisos_ignorados`;
  await sql()`UPDATE cuentas SET saldo = 1000000`;
  try { await f(); } catch (e) { mal++; console.log(`✗ ${nombre}: ${(e as Error).message}`); }
}
(async () => {
  await asegurarEsquema();
  if (!(await db.cuentas()).length) for (const [nombre, banco] of [['Nequi', 'nequi'], ['Nu', 'nu'], ['Efectivo', 'efectivo']])
    await db.guardarCuenta(null, { nombre, banco, saldo: 1000000, ultimos4: null, franquicia: null, color: null });

  await caso('batería', async () => {
    const r = await llega('Batería baja: Te queda $20. Pagaste $20.000', SIS);
    igual('batería', [estado(r), await total()], ['ignorada', [0, 0, 0]]);
  });
  await caso('otra app: pregunta y sí', async () => {
    const r = await llega('Uber: Pagaste $18.000 por tu viaje', UBER);
    igual('pregunta sin anotar', [estado(r), await total(), (await db.avisosDudosos()).length], ['por_confirmar', [0, 0, 0], 1]);
    const dato = boton(r, /^Sí, anótalo/);
    const a = await procesarBoton(dato);
    igual('sí lo anota', [a.aviso, await total(), (await db.avisosDudosos()).length], ['Anotado', [1, 0, 0], 0]);
    await procesarBoton(dato);
    igual('dos toques no duplican', await total(), [1, 0, 0]);
    igual('con el nombre de la app', (await sql()`SELECT concepto FROM gastos`)[0].concepto, 'Uber');
  });
  await caso('dos toques a la vez', async () => {
    const dato = boton(await llega('Uber: Pagaste $18.000 por tu viaje', UBER), /^Sí, anótalo/);
    await Promise.all([procesarBoton(dato), procesarBoton(dato)]);
    igual('a la vez', await total(), [1, 0, 0]);
  });
  await caso('pregunta, luego avisa el banco, luego digo sí', async () => {
    const r = await llega('Uber: Pagaste $18.000 por tu viaje', UBER);
    igual('banco', estado(await llega('Pagaste $18.000 en UBER', NEQUI)), 'registrado');
    const a = await procesarBoton(boton(r, /^Sí, anótalo/));
    igual('no duplica', [a.aviso, await total(), await nequi()], ['Ya lo tenías', [1, 0, 0], 982]);
  });
  await caso('el banco avisa primero: no pregunta', async () => {
    await llega('Pagaste $18.000 en UBER', NEQUI);
    igual('repetida', estado(await llega('Uber: Pagaste $18.000 por tu viaje', UBER)), 'repetida');
  });
  await caso('no era → no pregunta otra vez', async () => {
    await procesarBoton(boton(await llega('Uber: Pagaste $18.000 por tu viaje', UBER), /^No era/));
    igual('igual con otro monto', [estado(await llega('Uber: Pagaste $21.500 por tu viaje', UBER)), await total()], ['ignorada', [0, 0, 0]]);
    igual('otro texto sí pregunta', estado(await llega('Uber: Recibiste $9.000 de tu viaje', UBER)), 'por_confirmar');
  });
  await caso('no leer más y volver a prender', async () => {
    const antes = new Date(Date.now() - 60_000);
    await procesarBoton(boton(await llega('Uber: Pagaste $18.000 por tu viaje', UBER), /^No leer más/));
    const r = await llega('Uber: Recibiste $9.000 de tu viaje', UBER, { permitidaDesde: antes });
    igual('silencio', [estado(r), !r.ok && r.motivo === 'ignorada' && r.silenciar], ['ignorada', true]);
    igual('la prendo otra vez', estado(await llega('Uber: Recibiste $9.000 de tu viaje', UBER, { permitidaDesde: new Date(Date.now() + 1000) })), 'por_confirmar');
  });
  await caso('siempre de aquí', async () => {
    await procesarBoton(boton(await llega('Uber: Pagaste $18.000 por tu viaje', UBER), /siempre/));
    igual('se registra solo', [estado(await llega('Uber: Pagaste $7.500 por tu viaje', UBER)), await total()], ['registrado', [2, 0, 0]]);
  });
  await caso('no era un gasto (banco)', async () => {
    const r = await llega('Pagaste $15.000 en D1', NEQUI);
    await procesarBoton(boton(r, /^No era un gasto/));
    igual('devuelve la plata', [await total(), await nequi()], [[0, 0, 0], 1000]);
    igual('la próxima en D1 sí', [estado(await llega('Pagaste $16.000 en D1', NEQUI)), await nequi()], ['registrado', 984]);
  });
  await caso('no era un ingreso', async () => {
    const r = await llega('Recibiste $15.000 de ANA', NEQUI);
    await procesarBoton(boton(r, /^No era un ingreso/));
    igual('ingreso', [await total(), await nequi()], [[0, 0, 0], 1000]);
  });
  await caso('retiro que no era', async () => {
    const r = await llega('Sacaste $100.000 del cajero', NEQUI);
    igual('retiro', await nequi(), 900);
    await procesarBoton(boton(r, /^No era/));
    igual('retiro borrado', [await total(), await nequi()], [[0, 0, 0], 1000]);
  });
  await caso('banco con duda', async () => {
    const r = await llega('¿Reconoces esta compra? Compra por $320.000 en AMAZON', NU);
    igual('pregunta', [estado(r), await total()], ['por_confirmar', [0, 0, 0]]);
    let hay = true; try { boton(r, /No leer más/); } catch { hay = false; }
    igual('del banco no se ofrece "no leer más"', hay, false);
    await procesarBoton(boton(r, /^Sí/));
    igual('confirmada', await total(), [1, 0, 0]);
  });
  await caso('dos preguntas iguales', async () => {
    await llega('Uber: Pagaste $18.000 por tu viaje', UBER); await llega('Uber: Pagaste $18.000 por tu viaje', UBER);
    igual('una sola', (await db.avisosDudosos()).length, 1);
  });
  console.log(`\n${bien}/${bien + mal} bien`);
  process.exit(mal ? 1 : 0);
})();
