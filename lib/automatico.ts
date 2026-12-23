import * as db from './datos';
import { asegurarEsquema } from './esquema';
import { bancoEnTexto } from './bancos';
import { interpretarConIA } from './ia';
import { tarjetaGasto, tarjetaIngreso, type Tarjeta } from './mensajes';
import { leerNotificacion, type Notificacion } from './notificaciones';
import { adivinarCategoria } from './parser';
import { huella } from './sesion';
import { alertasGasto } from './alertas';
import { enviarPush, sinHtml } from './push';
import { esc, pesos } from './telegram';

/**
 * Registra solo lo que dice una notificación del banco: llega de la app Pilas para Android
 * (/api/notificacion) o la pegas/reenvías al bot. Devuelve lo que el bot te responde: la tarjeta
 * del movimiento con sus botones, para que corrijas categoría o cuenta si hace falta.
 *
 * Nunca duplica:
 *  1. La misma notificación dos veces (Android la vuelve a mostrar, o el celular reintenta) → por su id.
 *  2. La misma compra por varios canales (la app del banco + el SMS + el correo) → mismo monto, otro canal, pocos minutos.
 *  3. Algo que ya anotaste a mano (gasto, préstamo, transferencia, pago…) → mismo monto hace poco.
 *  4. Plata que pasaste entre TUS cuentas (sale de Nequi y entra a Bancolombia) → se vuelve una transferencia.
 */
export type ResultadoAuto =
  | { ok: true; resumen: string; respuesta: string | Tarjeta; prueba?: boolean }
  | { ok: false; motivo: 'no_es_movimiento' | 'repetida' | 'ya_registrado' | 'limite'; resumen?: string; respuesta?: string };

export type OpcionesAuto = {
  /** Nombre de la app que mostró la notificación ("Nequi", "Mensajes"). */
  app?: string | null;
  /** Paquete de Android ("com.nequi.MobileApp"): identifica el canal. */
  paquete?: string | null;
  /** Id único de esa notificación en el celular: si llega dos veces, cuenta una. */
  id?: string | null;
  /** Cuándo apareció en el celular (si llega tarde, se registra con esa hora). */
  cuando?: Date | null;
  /** Solo dice cómo la leería, sin guardar nada (botón "Probar" de la app). */
  prueba?: boolean;
};

const NOTA = 'Lo registré solo desde la notificación del banco.';

export function describir(n: Notificacion): string {
  const tipo = { gasto: 'Gasto', ingreso: 'Ingreso', retiro: 'Retiro', transferencia: 'Transferencia' }[n.tipo];
  return `${tipo} de ${pesos(n.monto)}${n.comercio ? ` en ${n.comercio}` : ''}${n.ultimos4 ? ` (*${n.ultimos4})` : ''}`;
}

export async function procesarNotificacion(texto: string, opciones?: string | null | OpcionesAuto): Promise<ResultadoAuto> {
  await asegurarEsquema();
  const o: OpcionesAuto = typeof opciones === 'object' && opciones ? opciones : { app: (opciones as string | null | undefined) ?? null };
  const n = leerNotificacion(texto);
  if (!n) return { ok: false, motivo: 'no_es_movimiento' };
  if (o.prueba) return { ok: true, prueba: true, resumen: describir(n), respuesta: '' };
  if ((await db.notificacionesUltimaHora()) > 120) return { ok: false, motivo: 'limite' };

  const ahora = Date.now();
  const cuando = o.cuando && !Number.isNaN(o.cuando.getTime()) && o.cuando.getTime() <= ahora + 60_000 && ahora - o.cuando.getTime() < 3 * 86_400_000
    ? o.cuando
    : new Date();

  // 1) La misma notificación otra vez. Con id (del celular) se compara el id; pegada al bot, el texto.
  const firma = await huella(o.id ? `notif-id:${o.id}` : `notif:${texto.replace(/\s+/g, ' ').trim().toLowerCase()}`);
  if (!(await db.notificacionNueva(firma))) return { ok: false, motivo: 'repetida', resumen: describir(n) };

  const fuente = o.paquete || o.app || 'telegram';
  // Si la notificación es de la app de un banco (Nubank, Nequi…), ese es el banco; si es del SMS o del correo, el que diga el texto.
  const banco = (o.app ? bancoEnTexto(o.app)?.id ?? null : null) ?? n.banco;
  const dir: 'sale' | 'entra' = n.tipo === 'ingreso' ? 'entra' : 'sale';

  // 2) La misma plata ya llegó por otro canal (push + SMS + correo)
  if (await db.autoDeOtroCanal(dir, n.monto, fuente, banco, cuando)) return { ok: false, motivo: 'repetida', resumen: describir(n) };

  const anotar = (clase: string, ref: string | null, cuentaId: number | null = null) =>
    db.anotarAuto({ dir, clase, monto: n.monto, fuente, banco, comercio: n.comercio, ref, cuentaId, fecha: cuando });

  // 3) Ya lo anotaste a mano hace poco
  const manual = await db.manualReciente(dir, n.monto, cuando);
  if (manual) {
    await anotar('manual', null);
    return {
      ok: false, motivo: 'ya_registrado', resumen: describir(n),
      respuesta: `Vi ${dir === 'sale' ? 'una salida' : 'una entrada'} de ${pesos(n.monto)}${n.comercio ? ` (${esc(n.comercio)})` : ''}, pero ya la tenías: <b>${esc(manual)}</b>. No la anoté otra vez.`,
    };
  }

  const [cuentas, deudas] = await Promise.all([db.cuentas(), db.deudas()]);
  const tarjetas = deudas.filter((d) => d.tipo === 'tarjeta');

  // ¿De qué cuenta o tarjeta? Primero por los últimos 4 dígitos, luego por el banco.
  const tarjeta =
    (n.ultimos4 ? tarjetas.find((t) => t.ultimos4 === n.ultimos4) : undefined) ??
    (n.credito && banco ? tarjetas.find((t) => t.banco === banco) : undefined) ??
    // Si en ese banco solo tienes tarjeta de crédito (no cuenta), la compra es con la tarjeta
    (banco && !cuentas.some((c) => c.banco === banco || (n.ultimos4 && c.ultimos4 === n.ultimos4)) ? tarjetas.find((t) => t.banco === banco) : undefined);
  const cuenta =
    (n.ultimos4 ? cuentas.find((c) => c.ultimos4 === n.ultimos4) : undefined) ??
    (!tarjeta && banco ? cuentas.find((c) => c.banco === banco) : undefined);

  // 4) Plata entre tus cuentas: salió de un banco y entró a otro (dos notificaciones) → transferencia
  const esEnvio = n.tipo === 'transferencia' || (n.tipo === 'gasto' && conceptoDe(n, texto).startsWith('Envío a'));
  if ((n.tipo === 'ingreso' || esEnvio) && cuenta) {
    const otro = await db.autoContrario(dir === 'sale' ? 'entra' : 'sale', n.monto, banco, cuando);
    if (otro) {
      const [tipoRef, idRef] = otro.ref.split(':');
      const otraCuenta = cuentas.find((c) => c.id === otro.cuentaId);
      if (otraCuenta && otraCuenta.id !== cuenta.id) {
        if (tipoRef === 'g') await db.borrarGasto(Number(idRef));
        if (tipoRef === 'i') await db.borrarIngreso(Number(idRef));
        const desde = dir === 'sale' ? cuenta : otraCuenta;
        const hacia = dir === 'sale' ? otraCuenta : cuenta;
        const t = await db.transferir({ desdeId: desde.id, haciaId: hacia.id, monto: n.monto, nota: 'Entre tus cuentas', origen: 'auto' });
        if (t) await db.fecharMovimiento('transferencias', t, cuando);
        await db.cambiarRefAuto(otro.id, `t:${t}`);
        await anotar('transferencia', `t:${t}`, cuenta.id);
        const despues = await db.cuentas();
        const d2 = despues.find((c) => c.id === desde.id);
        const h2 = despues.find((c) => c.id === hacia.id);
        return {
          ok: true, resumen: `Pasaste ${pesos(n.monto)} de ${desde.nombre} a ${hacia.nombre}`,
          respuesta: `🔁 Pasaste ${pesos(n.monto)} de <b>${esc(desde.nombre)}</b> (${pesos(d2?.saldo ?? 0)}) a <b>${esc(hacia.nombre)}</b> (${pesos(h2?.saldo ?? 0)}).\nVi las dos notificaciones: no es gasto ni ingreso, solo cambiaste de bolsillo.`,
        };
      }
    }
  }

  if (n.tipo === 'gasto') {
    if (tarjeta) {
      const r = await db.registrarCompraCredito(tarjeta.id, { concepto: n.comercio ?? 'Compra', monto: n.monto, cuotas: 1, origen: 'auto' });
      if (r) await db.fecharMovimiento('compras_credito', r.compraId, cuando);
      await anotar('compra', r ? `c:${r.compraId}` : null);
      const disponible = tarjeta.cupo ? tarjeta.cupo - tarjeta.saldo - n.monto : null;
      return {
        ok: true, resumen: `Compra con ${tarjeta.nombre}: ${n.comercio ?? ''} ${pesos(n.monto)}`,
        respuesta: `💳 <b>${esc(n.comercio ?? 'Compra')}</b> · ${pesos(n.monto)} con <b>${esc(tarjeta.nombre)}</b>${disponible !== null ? `\nCupo disponible: ${pesos(disponible)}` : ''}\n<i>${NOTA} Si fue a cuotas, corrígelo en Billetera.</i>`,
      };
    }
    const concepto = conceptoDe(n, texto);
    const categoria = await categoriaDe(concepto, n);
    const id = await db.insertarGasto({ concepto, monto: n.monto, categoria, origen: 'auto', texto, cuentaId: cuenta?.id ?? null });
    await db.fecharMovimiento('gastos', id, cuando);
    await anotar(esEnvio ? 'envio' : 'gasto', `g:${id}`, cuenta?.id ?? null);
    const g = await db.gastoPorId(id);
    const alertas = g ? await alertasGasto(g) : [];
    // Si hay algo raro, también te llega como notificación de la app
    if (alertas.length) await enviarPush({ titulo: `Pilas · ${concepto} ${pesos(n.monto)}`, cuerpo: sinHtml(alertas.join('\n')), url: '/#movimientos', etiqueta: 'alerta' });
    const extra = [...alertas, `<i>${NOTA} Si quieres otro nombre, escríbelo (ej. <code>almuerzo ${milesTexto(n.monto)}</code>) y lo cambio sin duplicar.</i>`];
    const t = await tarjetaGasto(id, { extra });
    return { ok: true, resumen: `${concepto} ${pesos(n.monto)}`, respuesta: t ?? `✅ ${esc(concepto)} ${pesos(n.monto)}` };
  }

  if (n.tipo === 'ingreso') {
    const id = await db.insertarIngreso({ concepto: n.comercio ?? 'Ingreso', monto: n.monto, cuentaId: cuenta?.id ?? null, origen: 'auto' });
    await db.fecharMovimiento('ingresos', id, cuando);
    await anotar('ingreso', `i:${id}`, cuenta?.id ?? null);
    const t = await tarjetaIngreso(id);
    return { ok: true, resumen: `Ingreso ${pesos(n.monto)}`, respuesta: t ? { ...t, texto: `${t.texto}\n<i>${NOTA}</i>` } : `💰 ${pesos(n.monto)}` };
  }

  if (n.tipo === 'retiro') {
    const efectivo = await db.cuentaEfectivo();
    const desde = cuenta && cuenta.id !== efectivo.id ? cuenta : undefined;
    const t = await db.transferir({ desdeId: desde?.id ?? null, haciaId: efectivo.id, monto: n.monto, nota: 'Retiro', origen: 'auto' });
    if (t) await db.fecharMovimiento('transferencias', t, cuando);
    await anotar('retiro', t ? `t:${t}` : null, desde?.id ?? null);
    return {
      ok: true, resumen: `Retiro ${pesos(n.monto)}`,
      respuesta: `🏧 Retiraste ${pesos(n.monto)}${desde ? ` de <b>${esc(desde.nombre)}</b>` : ''}. Pasó a tu <b>Efectivo</b> (${pesos(efectivo.saldo + n.monto)}).\n<i>${NOTA}</i>`,
    };
  }

  // Transferencia: si la cuenta destino es tuya, es solo cambiar de bolsillo; si no, es un envío (gasto).
  const destino = n.destino4 ? cuentas.find((c) => c.ultimos4 === n.destino4) : undefined;
  if (destino && cuenta && destino.id !== cuenta.id) {
    const t = await db.transferir({ desdeId: cuenta.id, haciaId: destino.id, monto: n.monto, origen: 'auto' });
    if (t) await db.fecharMovimiento('transferencias', t, cuando);
    await anotar('transferencia', t ? `t:${t}` : null, cuenta.id);
    return {
      ok: true, resumen: `Transferencia ${pesos(n.monto)}`,
      respuesta: `🔁 Pasaste ${pesos(n.monto)} de <b>${esc(cuenta.nombre)}</b> a <b>${esc(destino.nombre)}</b>.\n<i>${NOTA}</i>`,
    };
  }
  const concepto = n.destino4 ? `Transferencia a cuenta *${n.destino4}` : 'Transferencia';
  const id = await db.insertarGasto({ concepto, monto: n.monto, categoria: 'Otros', origen: 'auto', texto, cuentaId: cuenta?.id ?? null });
  await db.fecharMovimiento('gastos', id, cuando);
  await anotar('envio', `g:${id}`, cuenta?.id ?? null);
  const t = await tarjetaGasto(id, { extra: [`<i>${NOTA}</i>`] });
  return { ok: true, resumen: `${concepto} ${pesos(n.monto)}`, respuesta: t ?? concepto };
}

const milesTexto = (v: number) => (v >= 1000 && v % 1000 === 0 ? `${v / 1000} mil` : String(v));

/** ¿La notificación dice que le mandaste plata a alguien? ("Enviaste $20.000 a Juan Perez") */
const DICE_ENVIO = /(?<![\p{L}\d])(enviaste|env[ií]o (de|por|a)|transferiste|le (enviaste|transferiste)|giro (a|de))(?![\p{L}\d])/iu;

function conceptoDe(n: Notificacion, texto: string): string {
  if (!n.comercio) return 'Compra';
  // "Enviaste $20.000 a Juan Perez" → "Envío a Juan Perez". "Pagaste $22.000 en RAPPI COLOMBIA" sigue siendo una compra.
  return DICE_ENVIO.test(texto) && !/\b(sas|ltda|s\.a)\b/i.test(n.comercio) ? `Envío a ${n.comercio}` : n.comercio;
}

async function categoriaDe(concepto: string, n: Notificacion): Promise<string> {
  if (concepto.startsWith('Envío a')) return 'Otros';
  const aprendidas = await db.palabrasAprendidas();
  const directa = adivinarCategoria(concepto, aprendidas);
  if (directa) return directa;
  const ia = await interpretarConIA(`${concepto} ${n.monto}`, await db.nombresPropios());
  return ia.ok && ia.dato.categoria ? ia.dato.categoria : 'Otros';
}
