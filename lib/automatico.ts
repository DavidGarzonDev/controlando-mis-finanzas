import * as db from './datos';
import { asegurarEsquema } from './esquema';
import { bancoEnTexto } from './bancos';
import { interpretarConIA } from './ia';
import { tarjetaGasto, tarjetaIngreso, type Tarjeta } from './mensajes';
import { esDeBanco, fuenteDe, plantilla, type Fuente } from './fuentes';
import { leerNotificacion, type Notificacion } from './notificaciones';
import { adivinarCategoria } from './parser';
import { huella } from './sesion';
import { alertasGasto } from './alertas';
import { enviarPush, sinHtml } from './push';
import { esc, pesos, type Boton } from './telegram';
import { trm } from './trm';
import { filas } from './mensajes';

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
  | { ok: false; motivo: 'no_es_movimiento' | 'repetida' | 'ya_registrado' | 'limite'; resumen?: string; respuesta?: string }
  /** Parece plata, pero no estoy seguro: te pregunto antes de anotar. */
  | { ok: false; motivo: 'por_confirmar'; resumen: string; respuesta: Tarjeta }
  /** No es de un banco, o me dijiste que no la leyera. `silenciar`: el celular puede dejar de mandar esa app. */
  | { ok: false; motivo: 'ignorada'; resumen: string; respuesta?: undefined; silenciar?: boolean };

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
  /** Tú dijiste que sí era un movimiento: se registra aunque no venga de un banco. */
  confirmada?: boolean;
  /** Cuándo prendiste esa app a mano en el celular: se olvida el "no leer más" que sea de antes. */
  permitidaDesde?: Date | null;
};

const NOTA = 'Lo registré solo desde la notificación del banco.';

export function describir(n: Notificacion): string {
  const tipo = { gasto: 'Gasto', ingreso: 'Ingreso', retiro: 'Retiro', transferencia: 'Transferencia', pago_tarjeta: 'Pago a la tarjeta', devolucion: 'Devolución' }[n.tipo];
  const valor = n.usd && !n.monto ? `USD ${n.usd}` : pesos(n.monto);
  return `${tipo} de ${valor}${n.comercio ? ` en ${n.comercio}` : ''}${n.ultimos4 ? ` (*${n.ultimos4})` : ''}`;
}

export async function procesarNotificacion(texto: string, opciones?: string | null | OpcionesAuto): Promise<ResultadoAuto> {
  await asegurarEsquema();
  const o: OpcionesAuto = typeof opciones === 'object' && opciones ? opciones : { app: (opciones as string | null | undefined) ?? null };
  const leida = leerNotificacion(texto, o.app);
  if (!leida) return { ok: false, motivo: 'no_es_movimiento' };
  if (o.prueba) return { ok: true, prueba: true, resumen: describir(leida), respuesta: '' };
  // Lo que pegas en el bot o confirmas tú se registra; lo que llega solo depende de quién lo avisa
  const origen = o.app || o.paquete ? fuenteDe(o.paquete, o.app, texto) : null;
  // "Pagaste $18.000 por tu viaje" (Uber): si no dice dónde, fue en la app que avisó
  if (origen && !leida.comercio && leida.tipo === 'gasto' && !esDeBanco(origen) && !/^[\d\s+]*$/.test(origen.nombre)) leida.comercio = origen.nombre.slice(0, 40);
  const fuente = o.confirmada ? null : origen;
  let preguntar = false;
  if (fuente) {
    if (o.permitidaDesde && !Number.isNaN(o.permitidaDesde.getTime())) await db.quitarIgnorarViejo(fuente.clave, o.permitidaDesde);
    const { regla, ignorado } = await db.reglaDe(fuente.clave, plantilla(texto));
    const que = decidir(leida, fuente, regla);
    if (ignorado) return { ok: false, motivo: 'ignorada', resumen: 'Me dijiste que uno igual no era un movimiento' };
    if (que === 'ignorar') {
      return {
        ok: false, motivo: 'ignorada', silenciar: regla === 'ignorar' && fuente.todaLaApp,
        resumen: regla === 'ignorar' ? `Me dijiste que no leyera ${fuente.nombre}` : fuente.clase === 'nunca' ? 'Es un aviso del celular, no de tu banco' : `${fuente.nombre} no es un banco`,
      };
    }
    preguntar = que === 'preguntar';
  }
  if ((await db.notificacionesUltimaHora()) > 120) return { ok: false, motivo: 'limite' };
  // En dólares: a pesos con la TRM del día
  const n: Notificacion = { ...leida };
  let notaUsd = '';
  if (n.usd && !n.monto) {
    const t = await trm();
    if (!t) return { ok: false, motivo: 'no_es_movimiento', resumen: describir(n) };
    n.monto = Math.round(n.usd * t.valor);
    notaUsd = `💵 USD ${n.usd.toLocaleString('es-CO', { maximumFractionDigits: 2 })} × ${pesos(Math.round(t.valor))} (TRM). El banco puede cobrar un poco más.`;
  }

  const ahora = Date.now();
  const cuando = o.cuando && !Number.isNaN(o.cuando.getTime()) && o.cuando.getTime() <= ahora + 60_000 && ahora - o.cuando.getTime() < (o.confirmada ? 15 : 3) * 86_400_000
    ? o.cuando
    : new Date();

  // 1) La misma notificación otra vez. Con id (del celular) se compara el id; pegada al bot, el texto.
  const firma = await huella(o.id ? `notif-id:${o.id}` : `notif:${texto.replace(/\s+/g, ' ').trim().toLowerCase()}`);
  if (!(await db.notificacionNueva(firma))) return { ok: false, motivo: 'repetida', resumen: describir(n) };
  const marca = { guardado: false };
  try {
    if (preguntar && fuente) return await preguntarAviso(n, texto, o, cuando, fuente);
    return await registrar(n, texto, o, cuando, notaUsd, marca);
  } catch (e) {
    // Falló antes de guardar (la base no respondió): se suelta, para que el reintento del celular sí la registre.
    // Si ya se había guardado y falló armando la respuesta, no se repite.
    if (marca.guardado) {
      console.error('Se registró, pero falló la respuesta', e);
      return { ok: true, resumen: describir(n), respuesta: `✅ ${esc(describir(n))}\n<i>${NOTA}</i>` };
    }
    await db.olvidarNotificacion(firma).catch(() => {});
    throw e;
  }
}

/**
 * Qué hacer con un aviso que parece plata:
 *  - Banco, billetera o SMS/correo del banco, y lo dice claro → se registra.
 *  - Lo mismo, pero dudoso ("¿Reconoces esta compra?", un monto enorme) → se pregunta.
 *  - Otra app (Uber, una tienda, un celular que dice ser el banco) → se pregunta, y solo si lo dice sin duda.
 *  - El sistema del celular, un amigo por SMS → se ignora.
 */
export function decidir(n: Notificacion, f: Fuente, regla: 'confiar' | 'ignorar' | null): 'registrar' | 'preguntar' | 'ignorar' {
  if (regla === 'ignorar') return 'ignorar';
  if (regla === 'confiar' || esDeBanco(f)) return n.segura ? 'registrar' : 'preguntar';
  if (f.clase === 'nunca' || (f.clase === 'sms' && f.remitente === 'otro')) return 'ignorar';
  return n.firme ? 'preguntar' : 'ignorar';
}

/** "¿Lo anoto?": queda esperando tu respuesta en Telegram y en el inicio de Pilas. */
async function preguntarAviso(n: Notificacion, texto: string, o: OpcionesAuto, cuando: Date, f: Fuente): Promise<ResultadoAuto> {
  const resumen = describir(n);
  const dir = n.tipo === 'ingreso' || n.tipo === 'devolucion' ? 'entra' : 'sale';
  // El banco ya lo avisó, o ya lo anotaste: no hay nada que preguntar
  if (await db.autoDeOtroCanal(dir, n.monto, o.paquete || o.app || '', bancoEnTexto(o.app ?? '')?.id ?? n.banco, cuando, 30)) return { ok: false, motivo: 'repetida', resumen };
  if (await db.manualReciente(dir, n.monto, cuando, o.paquete || o.app || '')) return { ok: false, motivo: 'ya_registrado', resumen };
  const id = await db.guardarDudoso({ texto, app: o.app ?? null, paquete: o.paquete ?? null, clave: f.clave, nombre: f.nombre, resumen, cuando });
  if (!id) return { ok: false, motivo: 'repetida', resumen };
  return { ok: false, motivo: 'por_confirmar', resumen, respuesta: tarjetaDudoso({ id, nombre: f.nombre, resumen, texto, deBanco: esDeBanco(f) }) };
}

export function tarjetaDudoso(a: { id: number; nombre: string; resumen: string; texto: string; deBanco?: boolean }): Tarjeta {
  return {
    texto: `🤔 <b>¿Lo anoto?</b> ${esc(a.resumen)}\nLo vi en <b>${esc(a.nombre)}</b> y no estoy seguro de que sea un movimiento:\n<i>${esc(a.texto.slice(0, 200))}</i>`,
    botones: [
      [{ texto: 'Sí, anótalo', dato: `pr:s:${a.id}` }, { texto: 'No era', dato: `pr:n:${a.id}` }],
      // De tu banco siempre se lee: ahí solo se responde esta
      ...(a.deBanco ? [] : [[{ texto: 'Sí, y siempre de aquí', dato: `pr:c:${a.id}` }, { texto: `No leer más ${a.nombre}`.slice(0, 40), dato: `pr:x:${a.id}` }]]),
    ],
  };
}

type RespuestaBoton = { aviso: string; texto?: string; botones?: Boton[][] };

/** Botones de "¿Lo anoto?" (pr:) y "No era un movimiento" (na:). Devuelve null si el dato no es de aquí. */
export async function botonAviso(dato: string): Promise<RespuestaBoton | null> {
  let m = dato.match(/^pr:([sncx]):(\d+)$/);
  if (m) {
    const accion = m[1], id = Number(m[2]);
    const a = await db.responderDudoso(id, accion === 's' || accion === 'c' ? 'si' : 'no');
    if (!a) return { aviso: 'Ya la habías respondido', texto: '<i>Esa ya la habías respondido.</i>', botones: [] };
    if (accion === 'x') {
      await db.guardarRegla(a.clave, a.nombre, 'ignorar');
      return { aviso: 'Listo', texto: `No vuelvo a leer <b>${esc(a.nombre)}</b>. No anoté nada.`, botones: [] };
    }
    if (accion === 'n') {
      await db.ignorarPlantilla(plantilla(a.texto));
      return { aviso: 'No lo anoté', texto: `No lo anoté: <i>${esc(a.resumen)}</i>. Si llega otro igual, no te pregunto.`, botones: [] };
    }
    if (accion === 'c') await db.guardarRegla(a.clave, a.nombre, 'confiar');
    try {
      const r = await procesarNotificacion(a.texto, { app: a.app, paquete: a.paquete, cuando: new Date(a.cuando), id: `confirmado:${id}`, confirmada: true });
      const nota = accion === 'c' ? `\n<i>Desde ahora anoto solo lo que avise ${esc(a.nombre)}.</i>` : '';
      if (r.ok) {
        const t = typeof r.respuesta === 'string' ? { texto: r.respuesta, botones: [] } : r.respuesta;
        return { aviso: 'Anotado', texto: t.texto + nota, botones: t.botones };
      }
      return { aviso: 'Ya lo tenías', texto: (r.motivo === 'ya_registrado' && r.respuesta) || `Ya lo tenías anotado: <i>${esc(a.resumen)}</i>. No lo dupliqué.${nota}`, botones: [] };
    } catch (e) {
      await db.reabrirDudoso(id); // la base falló: el botón sigue sirviendo
      throw e;
    }
  }
  m = dato.match(/^na:([gicta]):(\d+)$/);
  if (m) {
    const r = await db.borrarAuto(`${m[1]}:${m[2]}`);
    if (!r.borrado) return { aviso: 'Ya no existe', texto: '<i>Este movimiento ya no existe.</i>', botones: [] };
    const leida = r.texto ? leerNotificacion(r.texto, r.app) : null;
    const f = r.texto ? fuenteDe(r.paquete, r.app, r.texto) : null;
    // De un banco que dice "Pagaste $20.000 en D1" no se aprende: la próxima compra en D1 sí será de verdad.
    const aprende = Boolean(f && !(esDeBanco(f) && leida?.segura));
    if (aprende) await db.ignorarPlantilla(plantilla(r.texto!));
    return {
      aviso: 'Borrado',
      texto: `✓ Lo borré y la plata volvió a como estaba.${aprende ? ' Si llega otro aviso igual, no lo anoto.' : ''}`,
      botones: [],
    };
  }
  return null;
}

/** El botón para corregir algo que se registró solo y no era plata. */
const noEra = (ref: string): Boton => ({ texto: 'No era un movimiento', dato: `na:${ref}` });

const conNoEra = (texto: string, ref: string | null): string | Tarjeta => (ref ? { texto, botones: [[noEra(ref)]] } : texto);

async function registrar(n: Notificacion, texto: string, o: OpcionesAuto, cuando: Date, notaUsd: string, marca: { guardado: boolean }): Promise<ResultadoAuto> {

  const fuente = o.paquete || o.app || 'telegram';
  // Si la notificación es de la app de un banco (Nubank, Nequi…), ese es el banco; si es del SMS o del correo, el que diga el texto.
  const banco = (o.app ? bancoEnTexto(o.app)?.id ?? null : null) ?? n.banco;
  const dir: 'sale' | 'entra' = n.tipo === 'ingreso' || n.tipo === 'devolucion' ? 'entra' : 'sale';

  // Pago a una tarjeta o crédito: es un abono a la deuda, no un gasto
  if (n.tipo === 'pago_tarjeta') return pagoATarjeta(n, texto, { fuente, banco, bancoApp: o.app ? bancoEnTexto(o.app)?.id ?? null : null, cuando, marca, app: o.app ?? null });

  // 2) La misma plata ya llegó por otro canal (push + SMS + correo)
  const otroCanal = await db.autoDeOtroCanal(dir, n.monto, fuente, banco, cuando);
  if (otroCanal) {
    // El segundo aviso a veces dice algo que el primero no: que fue con la tarjeta de CRÉDITO y no con la cuenta
    if (n.credito && otroCanal.ref?.startsWith('g:')) {
      const tarjetaDelBanco = (await db.deudas()).find((d) => d.tipo === 'tarjeta' && (n.ultimos4 ? d.ultimos4 === n.ultimos4 : d.banco === banco));
      if (tarjetaDelBanco) await db.gastoACredito(Number(otroCanal.ref.slice(2)), tarjetaDelBanco.id);
    }
    return { ok: false, motivo: 'repetida', resumen: describir(n) };
  }

  const anotar = async (clase: string, ref: string | null, cuentaId: number | null = null) => {
    marca.guardado = true;
    await db.anotarAuto({ dir, clase, monto: n.monto, fuente, banco, comercio: n.comercio, ref, cuentaId, fecha: cuando, texto, app: o.app });
  };

  // 3) Ya lo anotaste a mano hace poco
  const manual = await db.manualReciente(dir, n.monto, cuando, fuente);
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
        marca.guardado = true;
        const t = await db.transferir({ desdeId: desde.id, haciaId: hacia.id, monto: n.monto, nota: 'Entre tus cuentas', origen: 'auto' });
        if (t) await db.fecharMovimiento('transferencias', t, cuando);
        await db.cambiarRefAuto(otro.id, `t:${t}`);
        await anotar('transferencia', `t:${t}`, cuenta.id);
        const despues = await db.cuentas();
        const d2 = despues.find((c) => c.id === desde.id);
        const h2 = despues.find((c) => c.id === hacia.id);
        return {
          ok: true, resumen: `Pasaste ${pesos(n.monto)} de ${desde.nombre} a ${hacia.nombre}`,
          respuesta: conNoEra(`🔁 Pasaste ${pesos(n.monto)} de <b>${esc(desde.nombre)}</b> (${pesos(d2?.saldo ?? 0)}) a <b>${esc(hacia.nombre)}</b> (${pesos(h2?.saldo ?? 0)}).\nVi las dos notificaciones: no es gasto ni ingreso, solo cambiaste de bolsillo.`, t ? `t:${t}` : null),
        };
      }
    }
  }

  if (n.tipo === 'gasto') {
    const bancoComercio = n.comercio ? bancoEnTexto(n.comercio)?.id ?? null : null;
    if (bancoComercio && deudas.some((d) => d.banco === bancoComercio)) {
      const pago = await db.autoReciente(['pago_tarjeta'], n.monto, cuando);
      if (pago?.ref?.startsWith('a:')) {
        if (cuenta && !pago.cuentaId) {
          await db.cuentaAbono(Number(pago.ref.slice(2)), cuenta.id);
          await db.cuentaAuto(pago.id, cuenta.id);
        }
        await anotar('manual', pago.ref);
        return { ok: false, motivo: 'repetida', resumen: `Pago a la tarjeta de ${pesos(n.monto)}${cuenta ? ` desde ${cuenta.nombre}` : ''}` };
      }
    }
    if (tarjeta) {
      const r = await db.registrarCompraCredito(tarjeta.id, { concepto: n.comercio ?? 'Compra', monto: n.monto, cuotas: 1, origen: 'auto' });
      await anotar('compra', r ? `c:${r.compraId}` : null);
      if (r) await db.fecharMovimiento('compras_credito', r.compraId, cuando);
      const disponible = tarjeta.cupo ? tarjeta.cupo - tarjeta.saldo - n.monto : null;
      return {
        ok: true, resumen: `Compra con ${tarjeta.nombre}: ${n.comercio ?? ''} ${pesos(n.monto)}`,
        respuesta: conNoEra(`💳 <b>${esc(n.comercio ?? 'Compra')}</b> · ${pesos(n.monto)} con <b>${esc(tarjeta.nombre)}</b>${disponible !== null ? `\nCupo disponible: ${pesos(disponible)}` : ''}\n<i>${NOTA} Si fue a cuotas, corrígelo en Billetera.</i>`, r ? `c:${r.compraId}` : null),
      };
    }
    const concepto = conceptoDe(n, texto);
    const categoria = await categoriaDe(concepto, n);
    const id = await db.insertarGasto({ concepto, monto: n.monto, categoria, origen: 'auto', texto, cuentaId: cuenta?.id ?? null });
    await anotar(esEnvio ? 'envio' : 'gasto', `g:${id}`, cuenta?.id ?? null);
    await db.fecharMovimiento('gastos', id, cuando);
    const g = await db.gastoPorId(id);
    const alertas = g ? await alertasGasto(g) : [];
    // Si hay algo raro, también te llega como notificación de la app
    if (alertas.length) await enviarPush({ titulo: `Pilas · ${concepto} ${pesos(n.monto)}`, cuerpo: sinHtml(alertas.join('\n')), url: '/#movimientos', etiqueta: 'alerta' });
    const extra = [...alertas, ...(notaUsd ? [notaUsd] : []), `<i>${NOTA} Si quieres otro nombre, escríbelo (ej. <code>almuerzo ${milesTexto(n.monto)}</code>) y lo cambio sin duplicar.</i>`];
    const t = await tarjetaGasto(id, { extra });
    // Tienes cuenta Y tarjeta de crédito en ese banco, y el aviso no dice con cuál fue: un toque lo corrige
    const deCredito = !esEnvio && cuenta && !/d[eé]bito|t\.?\s?deb/i.test(texto) ? tarjetas.find((x) => x.banco && x.banco === cuenta.banco) : undefined;
    if (t && deCredito) t.botones.push([{ texto: `Fue con la ${deCredito.nombre} (crédito)`.slice(0, 60), dato: `gc:${id}:${deCredito.id}` }]);
    return { ok: true, resumen: `${concepto} ${pesos(n.monto)}`, respuesta: t ?? `✅ ${esc(concepto)} ${pesos(n.monto)}` };
  }

  if (n.tipo === 'ingreso' || n.tipo === 'devolucion') {
    const concepto = n.tipo === 'devolucion' ? `Devolución${n.comercio ? ` de ${n.comercio}` : ''}` : n.comercio ?? 'Ingreso';
    const id = await db.insertarIngreso({ concepto, monto: n.monto, cuentaId: cuenta?.id ?? null, origen: 'auto' });
    await anotar(n.tipo === 'devolucion' ? 'devolucion' : 'ingreso', `i:${id}`, cuenta?.id ?? null);
    await db.fecharMovimiento('ingresos', id, cuando);
    const t = await tarjetaIngreso(id);
    return { ok: true, resumen: `${concepto} ${pesos(n.monto)}`, respuesta: t ? { ...t, texto: `${t.texto}\n<i>${NOTA}</i>` } : `💰 ${pesos(n.monto)}` };
  }

  if (n.tipo === 'retiro') {
    const efectivo = await db.cuentaEfectivo();
    const desde = cuenta && cuenta.id !== efectivo.id ? cuenta : undefined;
    const t = await db.transferir({ desdeId: desde?.id ?? null, haciaId: efectivo.id, monto: n.monto, nota: 'Retiro', origen: 'auto' });
    await anotar('retiro', t ? `t:${t}` : null, desde?.id ?? null);
    if (t) await db.fecharMovimiento('transferencias', t, cuando);
    return {
      ok: true, resumen: `Retiro ${pesos(n.monto)}`,
      respuesta: conNoEra(`🏧 Retiraste ${pesos(n.monto)}${desde ? ` de <b>${esc(desde.nombre)}</b>` : ''}. Pasó a tu <b>Efectivo</b> (${pesos(efectivo.saldo + n.monto)}).\n<i>${NOTA}</i>`, t ? `t:${t}` : null),
    };
  }

  // Transferencia: si la cuenta destino es tuya, es solo cambiar de bolsillo; si no, es un envío (gasto).
  const destino = n.destino4 ? cuentas.find((c) => c.ultimos4 === n.destino4) : undefined;
  if (destino && cuenta && destino.id !== cuenta.id) {
    const t = await db.transferir({ desdeId: cuenta.id, haciaId: destino.id, monto: n.monto, origen: 'auto' });
    await anotar('transferencia', t ? `t:${t}` : null, cuenta.id);
    // El banco que la recibe también va a avisar ("Recibiste…"): queda anotado para que no cuente como ingreso
    await db.anotarAuto({ dir: 'entra', clase: 'transferencia', monto: n.monto, fuente, banco: destino.banco, comercio: null, ref: t ? `t:${t}` : null, cuentaId: destino.id, fecha: cuando });
    if (t) await db.fecharMovimiento('transferencias', t, cuando);
    return {
      ok: true, resumen: `Transferencia ${pesos(n.monto)}`,
      respuesta: conNoEra(`🔁 Pasaste ${pesos(n.monto)} de <b>${esc(cuenta.nombre)}</b> a <b>${esc(destino.nombre)}</b>.\n<i>${NOTA}</i>`, t ? `t:${t}` : null),
    };
  }
  const concepto = n.destino4 ? `Transferencia a cuenta *${n.destino4}` : 'Transferencia';
  const id = await db.insertarGasto({ concepto, monto: n.monto, categoria: 'Otros', origen: 'auto', texto, cuentaId: cuenta?.id ?? null });
  await anotar('envio', `g:${id}`, cuenta?.id ?? null);
  await db.fecharMovimiento('gastos', id, cuando);
  const t = await tarjetaGasto(id, { extra: [`<i>${NOTA}</i>`] });
  return { ok: true, resumen: `${concepto} ${pesos(n.monto)}`, respuesta: t ?? concepto };
}

/**
 * "Recibimos tu pago de $200.000" (app de la tarjeta) o "Pagaste $200.000 a tu tarjeta Nu" (app de la cuenta):
 * baja la deuda de la tarjeta. Si llegan las dos, cuenta una vez y la segunda dice de qué cuenta salió.
 */
async function pagoATarjeta(
  n: Notificacion, texto: string,
  c: { fuente: string; banco: string | null; bancoApp: string | null; cuando: Date; marca: { guardado: boolean }; app: string | null },
): Promise<ResultadoAuto> {
  const anotar = (ref: string | null, cuentaId: number | null, clase = 'pago_tarjeta') =>
    db.anotarAuto({ dir: 'sale', clase, monto: n.monto, fuente: c.fuente, banco: c.banco, comercio: null, ref, cuentaId, fecha: c.cuando, texto, app: c.app });
  const [cuentas, deudas] = await Promise.all([db.cuentas(), db.deudas()]);
  const bancoTexto = bancoEnTexto(texto)?.id ?? null;
  const tarjeta =
    (n.ultimos4 ? deudas.find((d) => d.ultimos4 === n.ultimos4) : undefined) ??
    (bancoTexto ? deudas.find((d) => d.banco === bancoTexto && d.tipo === 'tarjeta') ?? deudas.find((d) => d.banco === bancoTexto) : undefined) ??
    (c.bancoApp ? deudas.find((d) => d.banco === c.bancoApp && d.tipo === 'tarjeta') ?? deudas.find((d) => d.banco === c.bancoApp) : undefined);
  // "Recibimos tu pago" lo dice el banco de la tarjeta: no sabe de qué cuenta salió. "Pagaste … a tu tarjeta" sí.
  const desdeBanco = /recibimos/i.test(texto) ? null : c.bancoApp ?? (bancoTexto !== tarjeta?.banco ? bancoTexto : null);
  const cuenta = desdeBanco ? cuentas.find((x) => x.banco === desdeBanco) ?? null : null;

  // ¿Ya llegó por el otro lado? (la app de la cuenta y la de la tarjeta avisan las dos)
  const previo = await db.autoReciente(['pago_tarjeta'], n.monto, c.cuando);
  if (previo) {
    if (cuenta && !previo.cuentaId && previo.ref?.startsWith('a:')) {
      await db.cuentaAbono(Number(previo.ref.slice(2)), cuenta.id);
      await db.cuentaAuto(previo.id, cuenta.id);
    }
    return { ok: false, motivo: 'repetida', resumen: describir(n) };
  }
  // ¿Ya lo anotaste tú? ("pagué 200 mil a la nu")
  const manual = await db.manualReciente('sale', n.monto, c.cuando, c.fuente);
  if (manual) {
    await anotar(null, null, 'manual');
    return { ok: false, motivo: 'ya_registrado', resumen: describir(n), respuesta: `Vi un pago de ${pesos(n.monto)} a la tarjeta, pero ya lo tenías: <b>${esc(manual)}</b>.` };
  }
  // ¿Llegó antes como gasto desde la cuenta? ("Pagaste $200.000 en NU COLOMBIA") → se vuelve el abono
  let desde = cuenta;
  const gasto = await db.autoReciente(['gasto', 'envio'], n.monto, c.cuando);
  if (tarjeta && gasto?.ref?.startsWith('g:') && gasto.comercio && bancoEnTexto(gasto.comercio)?.id === tarjeta.banco) {
    c.marca.guardado = true;
    await db.borrarGasto(Number(gasto.ref.slice(2)));
    desde = desde ?? cuentas.find((x) => x.id === gasto.cuentaId) ?? null;
    await db.cambiarRefAuto(gasto.id, 'pago_tarjeta');
  }
  if (!tarjeta) {
    const id = await db.insertarGasto({ concepto: 'Pago de tarjeta', monto: n.monto, categoria: 'Otros', origen: 'auto', texto, cuentaId: desde?.id ?? null });
    await anotar(`g:${id}`, desde?.id ?? null);
    const t = await tarjetaGasto(id, { extra: ['<i>Vi un pago a una tarjeta que no tienes en Billetera. Agrégala para que baje su deuda en vez de contar como gasto.</i>'] });
    return { ok: true, resumen: `Pago de tarjeta ${pesos(n.monto)}`, respuesta: t ?? 'Listo.' };
  }
  const r = await db.abonarDeudaPorId(tarjeta.id, n.monto, desde?.id ?? null, 'cuota', 'auto');
  c.marca.guardado = true;
  await anotar(r ? `a:${r.abonoId}` : null, desde?.id ?? null);
  const lineas = [
    `💳 Pago de <b>${pesos(n.monto)}</b> a <b>${esc(tarjeta.nombre)}</b>. Ahora debes <b>${pesos(r?.saldo ?? 0)}</b>.`,
    desde ? `Salió de <b>${esc(desde.nombre)}</b>.` : '',
    'No es gasto: es plata que ya debías.',
    `<i>${NOTA}</i>`,
  ].filter(Boolean);
  const botones: Boton[][] = [];
  if (!desde && r && cuentas.length) {
    lineas.push('', '<b>¿De qué cuenta salió?</b>');
    botones.push(...filas(cuentas.slice(0, 9).map((x) => ({ texto: x.nombre, dato: `pa:${r.abonoId}:${x.id}` })), 3), [{ texto: 'No descontar', dato: 'nd' }]);
  }
  if (r) botones.push([noEra(`a:${r.abonoId}`)]);
  return { ok: true, resumen: `Pago a ${tarjeta.nombre} ${pesos(n.monto)}`, respuesta: { texto: lineas.join('\n'), botones } };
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
