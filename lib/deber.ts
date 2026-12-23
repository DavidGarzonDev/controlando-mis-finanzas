import * as db from './datos';
import { extraerMonto } from './parser';
import { sinTildes } from './categorias';
import { bancoPorId } from './bancos';
import { esc, pesos, type Boton } from './telegram';
import { filas, tarjetaGasto } from './mensajes';

/**
 * Plata que TE prestaron ("Debes") y deshacer lo último que registraste.
 *  "me prestaron 100 mil en nu", "pedí prestado 100 mil a juan", "juan me prestó 50 mil"
 *  "le pagué 20 mil a juan", "pagué 20 mil que le debía a alguien de nu"
 *  "cancela" / "deshacer" → muestra lo último (sea gasto, pago a tarjeta, transferencia…) y pide confirmar.
 */

type Respuesta = string | { texto: string; botones: Boton[][] };
type RespuestaBoton = { aviso: string; texto?: string; botones?: Boton[][] };

const normal = (t: string) => sinTildes(t.toLowerCase()).replace(/[^\p{L}\d]+/gu, ' ').trim();
const fechaCorta = (d: string) => new Date(d).toLocaleDateString('es-CO', { timeZone: 'America/Bogota', day: 'numeric', month: 'short' });
const enMil = (v: number) => (v >= 1000 && v % 1000 === 0 ? `${v / 1000} mil` : String(v));

/** La cuenta que nombra el texto ("en nu", "por nequi", "de bancolombia") y el texto sin esa parte. */
export function cuentaEnTexto(texto: string, cs: db.Cuenta[]): { c: db.Cuenta; resto: string } | null {
  const t = ` ${normal(texto)} `;
  let mejor: { c: db.Cuenta; frase: string } | null = null;
  for (const c of cs) {
    const frases = [normal(c.nombre), ...(c.banco ? bancoPorId(c.banco).alias.map(normal) : [])].filter((f) => f.length >= 2);
    for (const f of frases) if (t.includes(` ${f} `) && (!mejor || f.length > mejor.frase.length)) mejor = { c, frase: f };
  }
  if (!mejor) return null;
  const palabras = texto.split(/\s+/);
  const objetivo = mejor.frase.split(' ');
  for (let i = 0; i + objetivo.length <= palabras.length; i++) {
    if (palabras.slice(i, i + objetivo.length).map(normal).join(' ') !== mejor.frase) continue;
    let inicio = i;
    if (inicio > 0 && /^(la|el|mi)$/i.test(normal(palabras[inicio - 1]))) inicio--;
    if (inicio > 0 && /^(con|en|de|desde|por|a|al)$/i.test(normal(palabras[inicio - 1]))) inicio--;
    return { c: mejor.c, resto: [...palabras.slice(0, inicio), ...palabras.slice(i + objetivo.length)].join(' ').trim() || texto };
  }
  return { c: mejor.c, resto: texto };
}

const cuentaPorDefecto = (cs: db.Cuenta[]) => cs.find((c) => c.principal) ?? (cs.length === 1 ? cs[0] : null);
const bonito = (p: string) => (p ? p[0].toUpperCase() + p.slice(1) : p);

// ---------------------------------------------------------------------------
// Te prestaron

export const RE_ME_PRESTARON =
  /^(?:(?:yo\s+)?ped[ií]\s+(?:un\s+)?prestad[oa]s?|me\s+prestaron|me\s+hicieron\s+un\s+pr[eé]stamo|me\s+prest[oó]|(.{2,40}?)\s+me\s+prest[oó])(?![\p{L}\d])/iu;

export async function mePrestaron(texto: string): Promise<Respuesta | null> {
  const ini = texto.match(RE_ME_PRESTARON);
  if (!ini) return null;
  const cs = await db.cuentas();
  const mencionada = cuentaEnTexto(texto, cs);
  const m = extraerMonto(mencionada?.resto ?? texto);
  if (!m) return 'Dime cuánto, por ejemplo <code>me prestaron 100 mil en nequi</code> o <code>juan me prestó 50 mil</code>.';

  // Quién te prestó y para qué ("para el arriendo" es la nota, no la persona)
  let despues = m.resto.replace(RE_ME_PRESTARON, '').trim();
  let nota: string | null = null;
  const iNota = despues.search(/(^|\s)(para|pa|porque)\s/i);
  if (iNota >= 0) {
    nota = despues.slice(iNota).trim();
    despues = despues.slice(0, iNota).trim();
  }
  let persona = ini[1]?.trim() ?? '';
  if (!persona) {
    const p = despues.replace(/^(a|al|de|del)\s+/i, '').replace(/^(la|el)\s+/i, '').trim();
    if (p && !/^(en|por|con|desde)\b/i.test(p) && p.split(/\s+/).length <= 5) persona = p;
  }
  persona = bonito(persona) || 'Alguien';

  const cuenta = mencionada?.c ?? cuentaPorDefecto(cs);
  // Si esa plata ya había entrado sola desde la notificación, deja de ser ingreso: es plata que debes
  const llego = await db.absorberAuto('entra', m.monto, ['ingreso'], { minutos: 720, cuentaId: mencionada?.c.id });
  const cuentaId = mencionada?.c.id ?? llego?.cuentaId ?? cuenta?.id ?? null;
  const id = await db.crearDeudaPersona({ persona, monto: m.monto, cuentaId, nota });
  return tarjetaDeuda(id, cs.length >= 2 && !cuentaId);
}

async function tarjetaDeuda(id: number, preguntarCuenta: boolean): Promise<Respuesta> {
  const d = (await db.deudasPersonas()).find((x) => x.id === id);
  if (!d) return '<i>Esa deuda ya no existe.</i>';
  const cs = await db.cuentas();
  const c = cs.find((x) => x.id === d.cuentaId);
  const lineas = [
    `🤝 <b>${esc(d.persona)}</b> te prestó <b>${pesos(d.monto)}</b>${d.nota ? ` <i>(${esc(d.nota)})</i>` : ''}`,
    c ? `Entró a <b>${esc(c.nombre)}</b> · queda ${pesos(c.saldo)}` : 'Sin cuenta',
    'No es ingreso ni plata libre: queda en <b>Debes</b> hasta que la pagues.',
    `Cuando le pagues: <code>le pagué ${enMil(Math.min(d.monto, 20_000))} a ${esc(d.persona.toLowerCase())}</code>`,
  ];
  const botones: Boton[][] = [];
  if (preguntarCuenta && !c) {
    lineas.push('', '<b>¿A qué cuenta entró?</b>');
    botones.push(...filas(cs.slice(0, 9).map((x) => ({ texto: x.nombre, dato: `dc:${id}:${x.id}` })), 3));
  }
  botones.push([{ texto: 'Deshacer', dato: `dd:${id}` }]);
  return { texto: lineas.join('\n'), botones };
}

// ---------------------------------------------------------------------------
// Le pagas a quien te prestó

/**
 * "le pagué 20 mil a juan", "pagué 20 mil que le debía a alguien de nu", "le devolví 50 mil a mi mamá".
 * Solo entra si el texto habla de una deuda ("debía", "me prestó") o nombra a alguien a quien le debes:
 * así "pagué 200 mil a la Nu" sigue siendo un pago a la tarjeta.
 */
export async function pagarAPersona(texto: string): Promise<Respuesta | null> {
  if (!/^(?:le\s+|les\s+)?(?:pagu[eé]|devolv[ií]|abon[eé]|cancel[eé])(?![\p{L}\d])/iu.test(texto)) return null;
  if (!extraerMonto(texto)) return null;
  const abiertas = await db.deudasPersonas(true);
  const t = ` ${normal(texto)} `;
  const porNombre = abiertas.filter((d) => normal(d.persona) && t.includes(` ${normal(d.persona)} `));
  const diceDeuda = /deb[ií]a|le\s+debo|les\s+debo|me\s+prest|prestad/i.test(texto);
  if (!porNombre.length && !diceDeuda) return null;

  const cs = await db.cuentas();
  const mencionada = cuentaEnTexto(texto, cs);
  const cuenta = mencionada?.c ?? cuentaPorDefecto(cs);
  const monto = (extraerMonto(mencionada?.resto ?? texto) ?? extraerMonto(texto))!.monto;
  const idCuenta = cuenta?.id ?? 0;

  if (porNombre.length === 1) return aplicarPago(porNombre[0].id, monto, cuenta?.id ?? null);
  if (!abiertas.length) {
    // No había nada anotado en "Debes": es plata que salió, se registra como gasto
    return registrarComoGasto(monto, cuenta?.id ?? null, 'No tenías nada anotado en <b>Debes</b>, así que lo registré como gasto.');
  }
  const opciones = porNombre.length ? porNombre : abiertas;
  return {
    texto: `¿A quién le pagaste los <b>${pesos(monto)}</b>?`,
    botones: [
      ...filas(opciones.slice(0, 8).map((d) => ({ texto: `${d.persona} (${pesos(d.pendiente)})`, dato: `pd:${d.id}:${monto}:${idCuenta}` })), 2),
      [{ texto: 'Otra deuda (no estaba anotada)', dato: `pg:${monto}:${idCuenta}` }],
    ],
  };
}

async function aplicarPago(deudaId: number, monto: number, cuentaId: number | null): Promise<Respuesta> {
  const d = (await db.deudasPersonas()).find((x) => x.id === deudaId);
  if (!d) return '<i>Esa deuda ya no existe.</i>';
  // Si el envío ya llegó solo desde el banco como gasto, se reemplaza por este pago
  const llego = await db.absorberAuto('sale', monto, ['envio', 'transferencia']);
  if (llego?.cuentaId) cuentaId = llego.cuentaId;
  const r = await db.pagarDeudaPersona(deudaId, monto, cuentaId);
  if (!r || !r.pagoId) return `Ya le habías pagado todo a <b>${esc(d.persona)}</b>.`;
  const cs = await db.cuentas();
  const c = cs.find((x) => x.id === cuentaId);
  const lineas = [
    `✓ Le pagaste <b>${pesos(r.abono)}</b> a <b>${esc(d.persona)}</b>.`,
    c ? `Salió de <b>${esc(c.nombre)}</b> · queda ${pesos(c.saldo)}` : '',
    r.pendiente > 0 ? `Todavía le debes <b>${pesos(r.pendiente)}</b>.` : `🎉 Quedaste a paz y salvo con ${esc(d.persona)}.`,
    r.abono < monto ? `<i>Solo le debías ${pesos(r.abono)}: registré eso.</i>` : '',
    'No cuenta como gasto: era plata que debías.',
  ].filter(Boolean);
  const botones: Boton[][] = [];
  if (!c && cs.length >= 2) {
    lineas.push('', '<b>¿De qué cuenta salió?</b>');
    botones.push(...filas(cs.slice(0, 9).map((x) => ({ texto: x.nombre, dato: `dpc:${r.pagoId}:${x.id}` })), 3));
  }
  botones.push([{ texto: 'Deshacer', dato: `dpp:${r.pagoId}` }]);
  return { texto: lineas.join('\n'), botones };
}

async function registrarComoGasto(monto: number, cuentaId: number | null, aviso: string): Promise<Respuesta> {
  const id = await db.insertarGasto({ concepto: 'Pago de una deuda', monto, categoria: 'Otros', origen: 'telegram', cuentaId });
  const t = await tarjetaGasto(id, { extra: [aviso] });
  return t ?? 'Listo.';
}

/** /debo — a quién le debes y cuánto. */
export async function textoDebes(): Promise<string> {
  const ds = await db.deudasPersonas(true);
  if (!ds.length) return '🙌 No le debes plata a nadie. Si alguien te presta: <code>me prestaron 100 mil en nequi</code> o <code>juan me prestó 50 mil</code>';
  const total = ds.reduce((s, d) => s + d.pendiente, 0);
  return `<b>💸 Debes ${pesos(total)}</b>\n\n${ds
    .map((d) => `• <b>${esc(d.persona)}</b>: ${pesos(d.pendiente)}${d.pendiente < d.monto ? ` de ${pesos(d.monto)}` : ''} <i>(desde el ${fechaCorta(d.fecha)})</i>`)
    .join('\n')}\n\nCuando pagues: <code>le pagué ${enMil(Math.min(ds[0].pendiente, 20_000))} a ${esc(ds[0].persona.toLowerCase())}</code>`;
}

// ---------------------------------------------------------------------------
// Deshacer lo último, sea lo que sea, con confirmación

function hace(fecha: string): string {
  const min = Math.max(0, Math.round((Date.now() - new Date(fecha).getTime()) / 60_000));
  if (min < 1) return 'hace un momento';
  if (min < 60) return `hace ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `hace ${h} ${h === 1 ? 'hora' : 'horas'}`;
  const d = Math.round(h / 24);
  return `hace ${d} ${d === 1 ? 'día' : 'días'}`;
}

export async function preguntarDeshacer(): Promise<Respuesta> {
  const a = await db.ultimaAccion();
  if (!a) return 'No hay nada para deshacer.';
  return {
    texto: `Lo último que registraste fue:\n<b>${esc(a.texto)}</b> · ${pesos(a.monto)} <i>(${hace(a.fecha)})</i>\n\n¿Lo deshago? La plata vuelve a como estaba.`,
    botones: [[
      { texto: 'Sí, deshacer', dato: `ux:${a.tipo}:${a.id}${a.mes ? `:${a.mes}` : ''}` },
      { texto: 'No', dato: 'uxn' },
    ]],
  };
}

/** Botones de este módulo. Devuelve null si el dato no es de aquí. */
export async function botonDeber(dato: string): Promise<RespuestaBoton | null> {
  const comoBoton = (aviso: string, r: Respuesta): RespuestaBoton =>
    typeof r === 'string' ? { aviso, texto: r, botones: [] } : { aviso, texto: r.texto, botones: r.botones };

  let m = dato.match(/^dd:(\d+)$/);
  if (m) {
    const ok = await db.borrarDeudaPersona(Number(m[1]));
    return { aviso: ok ? 'Deuda borrada' : 'Ya no existía', texto: ok ? '<i>Borré esa deuda y saqué la plata de la cuenta.</i>' : '<i>Esa deuda ya no existe.</i>', botones: [] };
  }
  m = dato.match(/^dc:(\d+):(\d+)$/);
  if (m) {
    await db.asignarCuentaDeudaPersona(Number(m[1]), Number(m[2]));
    return comoBoton('Listo', await tarjetaDeuda(Number(m[1]), false));
  }
  m = dato.match(/^dpp:(\d+)$/);
  if (m) {
    const ok = await db.borrarPagoDeudaPersona(Number(m[1]));
    return { aviso: ok ? 'Pago deshecho' : 'Ya no existía', texto: ok ? '<i>Deshice el pago: la plata volvió a la cuenta y la deuda quedó como antes.</i>' : '<i>Ese pago ya no existe.</i>', botones: [] };
  }
  m = dato.match(/^dpc:(\d+):(\d+)$/);
  if (m) {
    const ok = await db.asignarCuentaPagoDeudaPersona(Number(m[1]), Number(m[2]));
    const c = (await db.cuentas()).find((x) => x.id === Number(m![2]));
    return {
      aviso: ok ? `Salió de ${c?.nombre ?? 'la cuenta'}` : 'Ya tenía cuenta',
      texto: `✓ Pago registrado. Salió de <b>${esc(c?.nombre ?? '')}</b> · queda ${pesos(c?.saldo ?? 0)}`,
      botones: [[{ texto: 'Deshacer', dato: `dpp:${m[1]}` }]],
    };
  }
  m = dato.match(/^pd:(\d+):(\d+):(\d+)$/);
  if (m) return comoBoton('Listo', await aplicarPago(Number(m[1]), Number(m[2]), Number(m[3]) || null));
  m = dato.match(/^pg:(\d+):(\d+)$/);
  if (m) return comoBoton('Registrado como gasto', await registrarComoGasto(Number(m[1]), Number(m[2]) || null, 'Lo registré como gasto.'));

  m = dato.match(/^ux:([a-z_]+):(\d+)(?::(\d{4}-\d{2}))?$/);
  if (m) {
    const tipo = m[1] as db.TipoAccion;
    const ok = await db.deshacerAccion(tipo, Number(m[2]), m[3] ?? null);
    if (!ok) return { aviso: 'Ya estaba deshecho', texto: '<i>Eso ya no existe: no había nada que deshacer.</i>', botones: [] };
    const r = await db.resumen();
    return { aviso: 'Deshecho', texto: `✓ Listo, lo deshice y la plata volvió a como estaba.\nLibre en el mes: <b>${pesos(r.disponible)}</b>`, botones: [] };
  }
  if (dato === 'uxn') return { aviso: 'No deshice nada', texto: '<i>Listo, no deshice nada.</i>', botones: [] };
  return null;
}
