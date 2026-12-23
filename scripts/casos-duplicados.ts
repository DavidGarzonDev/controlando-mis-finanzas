// Prueba de punta a punta contra una base LOCAL y vacía (borra los datos de esa base): lo que llega solo + lo que escribes.
// NEON_LOCAL_ENDPOINT=http://localhost:4444/sql DATABASE_URL=... AUTH_SECRET=x npx tsx scripts/casos-duplicados.ts
import { manejarMensaje, procesarBoton } from '../lib/bot';
import { procesarNotificacion } from '../lib/automatico';
import * as db from '../lib/datos';
import { sql } from '../lib/db';
import { asegurarEsquema } from '../lib/esquema';

if (!/localhost|127\.0\.0\.1/.test(process.env.NEON_LOCAL_ENDPOINT ?? '')) throw new Error('Solo contra una base local');
const NU = { app: 'Nubank', paquete: 'com.nu.production' }, NEQUI = { app: 'Nequi Colombia', paquete: 'com.nequi.MobileApp' };
const SMS = { app: 'Mensajes', paquete: 'com.google.android.apps.messaging' }, WALLET = { app: 'Google Wallet', paquete: 'com.google.android.apps.walletnfcrel' };
const BANCO = { app: 'Bancolombia', paquete: 'com.todo1.mobile' };
let k = 0, bien = 0, mal = 0;
const llega = async (texto: string, de: { app: string; paquete: string }, minAntes = 0) =>
  procesarNotificacion(texto, { ...de, id: `t${++k}`, cuando: new Date(Date.now() - minAntes * 60_000) });
const escribo = (t: string) => manejarMensaje(t);
const toca = async (r: any, texto: RegExp) => {
  const b = r.botones.flat().find((x: any) => texto.test(x.texto));
  if (!b) throw new Error(`No hay botón ${texto} en: ${r.botones.flat().map((x: any) => x.texto).join(' | ')}`);
  return procesarBoton(b.dato);
};
const foto = async () => {
  const cs = Object.fromEntries((await db.cuentas()).map((c) => [c.nombre, c.saldo]));
  const [t] = await sql()`SELECT (SELECT count(*) FROM gastos) g, (SELECT count(*) FROM ingresos) i, (SELECT count(*) FROM transferencias) t,
    (SELECT count(*) FROM compras_credito) c, (SELECT count(*) FROM abonos) a, (SELECT count(*) FROM prestamos) p, (SELECT saldo FROM deudas WHERE nombre = 'Tarjeta Nu') d`;
  return { nu: cs.Nu, nequi: cs.Nequi, banco: cs.Bancolombia, efe: cs.Efectivo, gastos: +t.g, ingresos: +t.i, transf: +t.t, compras: +t.c, abonos: +t.a, prestamos: +t.p, tarjeta: +t.d };
};
const BASE = { nu: 1000, nequi: 1000, banco: 1000, efe: 1000, gastos: 0, ingresos: 0, transf: 0, compras: 0, abonos: 0, prestamos: 0, tarjeta: 800 };
type Esp = Partial<typeof BASE>;
async function caso(nombre: string, pasos: () => Promise<unknown>, esp: Esp) {
  await sql()`TRUNCATE gastos, ingresos, transferencias, movimientos_auto, notificaciones_vistas, abonos, compras_credito, prestamos, pagos_prestamo, deudas_personas, pagos_deuda_persona, pagos_fijos, mensajes_bot, palabras`;
  await sql()`UPDATE cuentas SET saldo = 1000000`;
  await sql()`UPDATE deudas SET saldo = 800000`;
  try {
    await pasos();
    const f = await foto();
    const e: Record<string, number> = { ...BASE, ...esp };
    for (const c of ['nu', 'nequi', 'banco', 'efe', 'tarjeta']) e[c] *= 1000;
    const difs = Object.entries(f).filter(([c, v]) => v !== e[c]).map(([c, v]) => `${c}=${v} (esperaba ${e[c]})`);
    if (difs.length) { mal++; console.log(`✗ ${nombre}\n    ${difs.join(', ')}`); } else bien++;
  } catch (x) { mal++; console.log(`✗ ${nombre}\n    ${(x as Error).message}`); }
}
(async () => {
  await asegurarEsquema();
  if (!(await db.cuentas()).length) {
    for (const [nombre, banco, u4] of [['Nu', 'nu', null], ['Nequi', 'nequi', null], ['Bancolombia', 'bancolombia', '4821'], ['Efectivo', 'efectivo', null]] as const)
      await db.guardarCuenta(null, { nombre, banco, saldo: 1000000, ultimos4: u4, franquicia: null, color: null });
    await db.guardarDeuda(null, { nombre: 'Tarjeta Nu', tipo: 'tarjeta', saldo: 800000, cuota: 200000, tasa: null, prioridad: 1, cupo: 2000000, banco: 'nu', franquicia: 'mastercard', ultimos4: '7712', color: null, diaPago: 10, diaCorte: 25 });
    await db.guardarFijo(null, { concepto: 'Arriendo', monto: 700000, diaPago: 5 });
    await db.guardarFijo(null, { concepto: 'Energía', monto: 90000, diaPago: 15 });
  }
  // --- primero llega solo, después lo escribo
  await caso('gasto: llega y lo escribo', async () => { await llega('Pagaste $22.000 en RAPPI', NEQUI); await escribo('domicilio 22 mil'); }, { nequi: 978, gastos: 1 });
  await caso('cuenta dividida: llega y digo entre 3', async () => { await llega('Pagaste $120.000 en CREPES', NEQUI); await escribo('cena 120 mil entre 3'); }, { nequi: 880, gastos: 1, prestamos: 1 });
  await caso('ingreso: llega y lo escribo', async () => { await llega('Recibiste $500.000 de EMPRESA SAS', NEQUI); await escribo('me pagaron 500 mil'); }, { nequi: 1500, ingresos: 1 });
  await caso('transferencia propia: llegan los dos avisos y la escribo', async () => { await llega('Enviaste $50.000 a DAVID', NU); await llega('Te enviaron $50.000', NEQUI); await escribo('pasé 50 mil de nu a nequi'); }, { nu: 950, nequi: 1050, transf: 1 });
  await caso('transferencia propia: llega solo un aviso y la escribo', async () => { await llega('Enviaste $50.000 a DAVID', NU); await escribo('pasé 50 mil de nu a nequi'); }, { nu: 950, nequi: 1050, transf: 1 });
  await caso('retiro: llega y lo escribo', async () => { await llega('Sacaste $100.000 del cajero', NEQUI); await escribo('retiré 100 mil de nequi'); }, { nequi: 900, efe: 1100, transf: 1 });
  await caso('pago tarjeta: llega y lo escribo', async () => { await llega('Pagaste $200.000 a tu tarjeta Nu', NEQUI); await escribo('pagué 200 mil a la tarjeta nu'); }, { nequi: 800, tarjeta: 600, abonos: 1 });
  await caso('pago de la cuota: llega y lo escribo con monto', async () => { await llega('Pagaste $200.000 a tu tarjeta Nu', NEQUI); await escribo('pagué la cuota de la tarjeta nu 200 mil'); }, { nequi: 800, tarjeta: 600, abonos: 1 });
  await caso('envío: llega y lo escribo', async () => { await llega('Enviaste $30.000 a PEDRO PEREZ', NEQUI); await escribo('le mandé 30 mil a pedro por nequi'); }, { nequi: 970, gastos: 1 });
  await caso('préstamo: llega el envío y digo que presté', async () => { await llega('Enviaste $30.000 a PEDRO PEREZ', NEQUI); await escribo('le presté 30 mil a pedro por nequi'); }, { nequi: 970, prestamos: 1 });
  await caso('me devolvieron: llega y lo escribo', async () => { await escribo('le presté 30 mil a pedro por nu'); await llega('Recibiste $30.000 de PEDRO PEREZ', NEQUI); const r: any = await escribo('me devolvió pedro 30 mil'); if (typeof r !== 'string') await toca(r, /Nequi/); }, { nu: 970, nequi: 1030, prestamos: 1 });
  await caso('me prestaron: llega y lo escribo', async () => { await llega('Recibiste $80.000 de JUAN', NEQUI); await escribo('juan me prestó 80 mil'); }, { nequi: 1080 });
  await caso('pago a quien le debo: llega y lo escribo', async () => { await escribo('juan me prestó 80 mil en nequi'); await llega('Enviaste $80.000 a JUAN', NU); await escribo('le pagué 80 mil a juan'); }, { nequi: 1080, nu: 920 });
  await caso('compra con tarjeta: llega y la escribo', async () => { await llega('Compra por $100.000 en ADIDAS con tu tarjeta de crédito *7712', NU); await escribo('compré tenis con la tarjeta nu 100 mil'); }, { tarjeta: 900, compras: 1 });
  await caso('gasto fijo: llega y digo que lo pagué', async () => { await llega('Enviaste $700.000 a INMOBILIARIA', NU); await escribo('pagué el arriendo'); }, { nu: 300 });
  await caso('gasto fijo: toco "Es mi Arriendo"', async () => { const r: any = await llega('Enviaste $700.000 a INMOBILIARIA', NU); await toca(r.respuesta, /Arriendo/); }, { nu: 300 });
  await caso('la luz llega por otro valor: "Es mi Energía"', async () => { const r: any = await llega('Pagaste $104.300 en EPM ENERGIA', NEQUI); await toca(r.respuesta, /Energía/); }, { nequi: 895.7 });
  // --- mismo valor pero OTRA cosa: no se puede tragar lo que ya estaba
  await caso('compra en D1 y retiro del mismo valor', async () => { await llega('Pagaste $20.000 en D1', NEQUI); await escribo('retiré 20 mil de nequi'); }, { nequi: 960, efe: 1020, gastos: 1, transf: 1 });
  await caso('compra en Rappi y envío a Pedro del mismo valor', async () => { await llega('Pagaste $30.000 en RAPPI', NEQUI); await escribo('le mandé 30 mil a pedro por nequi'); }, { nequi: 940, gastos: 2 });
  await caso('compra y préstamo del mismo valor', async () => { await llega('Pagaste $30.000 en RAPPI', NEQUI); await escribo('le presté 30 mil a pedro por nequi'); }, { nequi: 940, gastos: 1, prestamos: 1 });
  await caso('sueldo en Bancolombia y transferencia entre otras dos', async () => { await llega('Bancolombia: Recibiste $50.000 de EMPRESA en tu cuenta *4821', BANCO); await escribo('pasé 50 mil de nu a nequi'); }, { banco: 1050, nu: 950, nequi: 1050, ingresos: 1, transf: 1 });
  await caso('devolución y luego un ingreso del mismo valor', async () => { await llega('Te devolvimos $45.000 de RAPPI', NU); await escribo('me pagaron 45 mil en nequi'); }, { nu: 1045, nequi: 1045, ingresos: 2 });
  // --- primero lo escribo, después llega
  await caso('lo escribo y llega por dos canales', async () => { await escribo('almuerzo 18 mil con nequi'); await llega('Pagaste $18.000 en CORRAL', NEQUI); await llega('Nequi: Pagaste $18.000 en CORRAL', SMS); }, { nequi: 982, gastos: 1 });
  await caso('dos pasajes iguales y solo escribí uno', async () => { await escribo('bus 2950 con nequi'); await llega('Pagaste $2.950 en MIO', NEQUI); await llega('Pagaste $2.950 en MIO', NEQUI); }, { nequi: 994.1, gastos: 2 });
  await caso('dividida: escribo entre 3 y llega el total', async () => { await escribo('cena 120 mil entre 3 con nequi'); await llega('Pagaste $120.000 en CREPES', NEQUI); }, { nequi: 880, gastos: 1, prestamos: 1 });
  // --- solo notificaciones
  await caso('Bancolombia a mi otra cuenta por número + aviso del que recibe', async () => { await llega('Bancolombia: Transferiste $60.000 desde tu cuenta *4821 a la llave de DAVID', BANCO); await llega('Te enviaron $60.000', NEQUI); }, { banco: 940, nequi: 1060, transf: 1 });
  await caso('Nu no dice con cuál; Wallet dice crédito', async () => { await llega('Compra aprobada por $45.000: Compra en EXITO', NU); await llega('EXITO: COP 45,000.00 con Nu Mastercard Crédito', WALLET); }, { tarjeta: 845, compras: 1 });
  await caso('Nu no dice con cuál y toco crédito', async () => { const r: any = await llega('Compra aprobada por $45.000: Compra en EXITO', NU); await toca(r.respuesta, /crédito/); }, { tarjeta: 845, compras: 1 });
  await caso('la misma por push, SMS y Wallet', async () => { await llega('Compra aprobada por $45.000: Compra en EXITO', NU); await llega('Nu: compra aprobada por $45.000 en EXITO', SMS); await llega('EXITO: COP 45,000.00 con Nu Mastercard Débito', WALLET); }, { nu: 955, gastos: 1 });
  await caso('hace 3 horas llegó y ahora la escribo: botón "Es el mismo"', async () => { await llega('Pagaste $15.000 en CORRIENTAZO', NEQUI, 180); const r: any = await escribo('almuerzo 15 mil con nequi'); await toca(r, /Es el mismo/); }, { nequi: 985, gastos: 1 });
  await caso('borro el automático y llega el SMS tarde', async () => { const r: any = await llega('Pagaste $9.000 en TIENDA', NEQUI); await toca(r.respuesta, /Deshacer/); await llega('Nequi: Pagaste $9.000 en TIENDA', SMS); }, {});
  await caso('la base falla a mitad: el reintento del celular sí la registra', async () => {
    const mandar = () => procesarNotificacion('Pagaste $9.000 en TIENDA', { ...NEQUI, id: 'falla', cuando: new Date() });
    await sql()`ALTER TABLE gastos ADD CONSTRAINT prueba_falla CHECK (monto <> 9000) NOT VALID`;
    let fallo = false;
    try { await mandar(); } catch { fallo = true; } finally { await sql()`ALTER TABLE gastos DROP CONSTRAINT prueba_falla`; }
    if (!fallo) throw new Error('debía fallar');
    await mandar();
    const otra = await mandar();
    if (otra.ok) throw new Error('la registró dos veces');
  }, { nequi: 991, gastos: 1 });
  // --- editar, cambiar de cuenta y borrar: la plata siempre cuadra
  const cta = async (nombre: string) => (await db.cuentas()).find((c) => c.nombre === nombre)!.id;
  await caso('gasto: cambio monto en la misma cuenta', async () => { const id = await db.insertarGasto({ concepto: 'a', monto: 10000, categoria: 'Otros', origen: 'web', cuentaId: await cta('Nu') }); await db.actualizarGasto(id, { concepto: 'b', monto: 15000, categoria: 'Comida' }); const g = await db.gastoPorId(id); if (g?.concepto !== 'b' || g.categoria !== 'Comida') throw new Error('no cambió'); }, { nu: 985, gastos: 1 });
  await caso('gasto: cambio monto y cuenta', async () => { const id = await db.insertarGasto({ concepto: 'a', monto: 10000, categoria: 'Otros', origen: 'web', cuentaId: await cta('Nu') }); await db.actualizarGasto(id, { concepto: 'a', monto: 15000, categoria: 'Otros', cuentaId: await cta('Nequi') }); }, { nequi: 985, gastos: 1 });
  await caso('gasto: le quito la cuenta', async () => { const id = await db.insertarGasto({ concepto: 'a', monto: 10000, categoria: 'Otros', origen: 'web', cuentaId: await cta('Nu') }); await db.actualizarGasto(id, { concepto: 'a', monto: 10000, categoria: 'Otros', cuentaId: null }); }, { gastos: 1 });
  await caso('gasto: asigno, cambio de cuenta y borro', async () => { const id = await db.insertarGasto({ concepto: 'a', monto: 10000, categoria: 'Otros', origen: 'web', cuentaId: null }); const r = await db.asignarCuenta('gasto', id, await cta('Nu')); if (r?.saldo !== 990000 || r.cuenta !== 'Nu') throw new Error(`asignar: ${JSON.stringify(r)}`); if (await db.asignarCuenta('gasto', id, await cta('Nu'))) throw new Error('asignó dos veces'); await db.cambiarCuenta('gasto', id, await cta('Nequi')); if (!(await db.cambiarCuenta('gasto', id, await cta('Nequi')))?.mismo) throw new Error('mismo'); await db.borrarGasto(id); await db.borrarGasto(id); }, {});
  await caso('ingreso: edito, cambio de cuenta y borro otro', async () => { const id = await db.insertarIngreso({ concepto: 'a', monto: 10000, cuentaId: await cta('Nu') }); await db.actualizarIngreso(id, { concepto: 'a', monto: 30000 }); await db.cambiarCuenta('ingreso', id, await cta('Bancolombia')); const otro = await db.insertarIngreso({ concepto: 'b', monto: 5000, cuentaId: await cta('Nu') }); await db.borrarIngreso(otro); await db.borrarIngreso(otro); }, { banco: 1030, ingresos: 1 });
  console.log(`\n${bien}/${bien + mal} bien`);
  process.exit(mal ? 1 : 0);
})();
