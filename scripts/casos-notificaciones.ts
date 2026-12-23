// Batería de casos de notificaciones de bancos colombianos. Correr con: npx tsx scripts/casos-notificaciones.ts
import { leerNotificacion } from '../lib/notificaciones';
type E = { tipo: string | null; monto?: number; usd?: number; comercio?: string | null; banco?: string | null; ultimos4?: string | null; credito?: boolean };
// [texto, app, esperado]
const C: [string, string, E][] = [
  // --- Nequi
  ['Pagaste $15.000 en D1 SAS', 'Nequi Colombia', { tipo: 'gasto', monto: 15000, comercio: 'D1 SAS' }],
  ['Enviaste $20.000 a JUAN PEREZ', 'Nequi Colombia', { tipo: 'gasto', monto: 20000, comercio: 'Juan Perez' }],
  ['Te enviaron plata por Bre-B: Te enviaron $1.000. Entra a tu app y revisa tu saldo.', 'Nequi Colombia', { tipo: 'ingreso', monto: 1000 }],
  ['Recibiste $50.000 de MARIA LOPEZ', 'Nequi Colombia', { tipo: 'ingreso', monto: 50000, comercio: 'Maria Lopez' }],
  ['Sacaste $100.000 del cajero', 'Nequi Colombia', { tipo: 'retiro', monto: 100000 }],
  ['Pagaste $80.000 por PSE a EPM', 'Nequi Colombia', { tipo: 'gasto', monto: 80000 }],
  ['Juan te está cobrando $25.000. Toca para pagar', 'Nequi Colombia', { tipo: null }],
  ['Pagaste $200.000 a tu tarjeta Nu', 'Nequi Colombia', { tipo: 'pago_tarjeta', monto: 200000 }],
  // --- Nu
  ['Compra aprobada por $69.480,00: Compra en EL TEMPLO DE LA MODA N con tu tarjeta', 'Nubank', { tipo: 'gasto', monto: 69480, comercio: 'El Templo De La Moda N' }],
  ['Enviaste $1.000,00: Le enviaste a JUA*** DAV**** GAR***** MON********* en su cuenta de Nequi S.A. CF.', 'Nubank', { tipo: 'gasto', monto: 1000, banco: null }],
  ['Recibimos tu pago de $350.000. Gracias por estar al día', 'Nubank', { tipo: 'pago_tarjeta', monto: 350000 }],
  ['Tu compra en AMAZON por $120.000 fue rechazada', 'Nubank', { tipo: null }],
  ['Compra aprobada por USD 15,99 en NETFLIX.COM', 'Nubank', { tipo: 'gasto', usd: 15.99, monto: 0 }],
  ['Te devolvimos $45.000 de tu compra en RAPPI', 'Nubank', { tipo: 'devolucion', monto: 45000 }],
  ['Tienes un cupo preaprobado de $5.000.000', 'Nubank', { tipo: null }],
  // --- Bancolombia (app y SMS)
  ['Bancolombia: Compraste $45.000,00 en EXITO CALLE 80 con tu T.Deb *1234, el 22/11/2026', 'Bancolombia', { tipo: 'gasto', monto: 45000, comercio: 'Exito Calle 80', ultimos4: '1234', banco: 'bancolombia' }],
  ['Bancolombia le informa Compra por $45.000,00 en RAPPI 12:30. 22/11/2026 T.Cred *1234. Inquietudes al 6045109095', 'Mensajes', { tipo: 'gasto', monto: 45000, comercio: 'Rappi', credito: true, ultimos4: '1234' }],
  ['Bancolombia le informa Transferencia por $100.000 desde cta *1234 a cta *5678. 22/11/2026', 'Mensajes', { tipo: 'transferencia', monto: 100000, ultimos4: '1234' }],
  ['Bancolombia: Recibiste una transferencia por $500.000 de EMPRESA SAS en tu cuenta *4821', 'Bancolombia', { tipo: 'ingreso', monto: 500000 }],
  ['Bancolombia le informa Pago por $80.000 a EPM desde cta *1234', 'Mensajes', { tipo: 'gasto', monto: 80000, comercio: 'EPM' }],
  ['Bancolombia le informa Retiro por $200.000 en CAJERO CENTRO', 'Mensajes', { tipo: 'retiro', monto: 200000 }],
  ['Bancolombia: Abono de nómina por $2.300.000 en tu cuenta *4821', 'Bancolombia', { tipo: 'ingreso', monto: 2300000 }],
  ['Bancolombia: Pago de tu tarjeta de crédito *9876 por $400.000', 'Bancolombia', { tipo: 'pago_tarjeta', monto: 400000, ultimos4: '9876' }],
  ['Bancolombia: Cuota de manejo por $18.900 debitada de tu cuenta *4821', 'Bancolombia', { tipo: 'gasto', monto: 18900 }],
  ['Bancolombia: Transacción rechazada por fondos insuficientes $90.000', 'Bancolombia', { tipo: null }],
  ['Recuerda pagar tu tarjeta antes del 10. Pago mínimo $120.000', 'Bancolombia', { tipo: null }],
  // --- Davivienda / Daviplata / otros
  ['Davivienda: Compra aprobada por $30.000 en CINE COLOMBIA con tarjeta terminada en 4455', 'Davivienda', { tipo: 'gasto', monto: 30000, ultimos4: '4455' }],
  ['DaviPlata: Pasaste $20.000 a 3001234567', 'DaviPlata', { tipo: 'gasto', monto: 20000 }],
  ['DaviPlata: Recibiste $20.000 de 3001234567', 'DaviPlata', { tipo: 'ingreso', monto: 20000 }],
  ['BBVA: Compra por $55.000 en FALABELLA con tu tarjeta *2233', 'BBVA Colombia', { tipo: 'gasto', monto: 55000 }],
  ['Transferiste $50.000 a Juan Perez', 'Lulo Bank', { tipo: 'gasto', monto: 50000, comercio: 'Juan Perez' }],
  ['Transferencia exitosa por $70.000 a CARLOS RUIZ', 'Banco de Bogotá', { tipo: 'gasto', monto: 70000 }],
  ['Pago exitoso por $35.000 en UBER RIDES', 'RappiPay', { tipo: 'gasto', monto: 35000 }],
  ['Recibiste $80.000 por Bre-B de ANA GOMEZ', 'Dale!', { tipo: 'ingreso', monto: 80000 }],
  // --- Google Wallet (solo comercio y monto)
  ['EL TEMPLO DE LA MODA N: COP 69,480.00 con Nu Mastercard Débito ••1234', 'Google Wallet', { tipo: 'gasto', monto: 69480, comercio: 'El Templo De La Moda N', credito: false }],
  ['STARBUCKS: $18.500 con Visa Bancolombia', 'Wallet', { tipo: 'gasto', monto: 18500, comercio: 'Starbucks' }],
  // --- No son movimientos
  ['Tu código de verificación es 123456 para pagar $50.000. No lo compartas', 'Mensajes', { tipo: null }],
  ['Gana hasta $50.000 en cashback con tus compras', 'Nequi Colombia', { tipo: null }],
  ['Compraste $50.000 en ÉXITO con 10% de descuento', 'Bancolombia', { tipo: 'gasto', monto: 50000 }],
  ['Tu factura de $89.900 vence mañana', 'Claro', { tipo: null }],
  ['Tu saldo es $1.250.000', 'Bancolombia', { tipo: null }],
  ['Tu pago programado para el 15 por $90.000', 'Bancolombia', { tipo: null }],
  // --- Compras de verdad que traen palabras "peligrosas"
  ['Pagaste $15.000 con código QR en PANADERIA LA 14', 'Nequi Colombia', { tipo: 'gasto', monto: 15000, comercio: 'Panaderia La 14' }],
  ['Compraste $32.000 en ARA. Código de aprobación 884213', 'Bancolombia', { tipo: 'gasto', monto: 32000, comercio: 'Ara' }],
  ['Compra aprobada por $20.000 en D1. Si no fuiste tú, cambia tu clave y no compartas tus datos', 'Nubank', { tipo: 'gasto', monto: 20000, comercio: 'D1' }],
  ['Compraste $27.000 en OXXO. Recuerda que puedes diferir tu compra', 'RappiPay', { tipo: 'gasto', monto: 27000, comercio: 'Oxxo' }],
  ['Compra por $45.000 en RAPPI. Cupo disponible $1.200.000', 'RappiCard', { tipo: 'gasto', monto: 45000, comercio: 'Rappi' }],
  ['Saldo disponible $480.000. Compraste $20.000 en D1', 'Bancolombia', { tipo: 'gasto', monto: 20000, comercio: 'D1' }],
  ['Pagaste $20.000 en D1. Recibiste 50 puntos Colombia', 'Bancolombia', { tipo: 'gasto', monto: 20000, comercio: 'D1' }],
  ['Pagaste la solicitud de pago de Juan por $12.000', 'Nequi Colombia', { tipo: 'gasto', monto: 12000 }],
  // --- Códigos con monto: nunca
  ['Usa 493021 para aprobar tu compra por $50.000 en RAPPI', 'Mensajes', { tipo: null }],
  ['Bancolombia: 771203 es tu clave dinámica para la transferencia por $300.000', 'Mensajes', { tipo: null }],
  ['Tu código es 9921. Compra por $80.000 en MERCADOLIBRE. No lo compartas', 'Mensajes', { tipo: null }],
  ['Recibiste un código 839201 para tu compra por $50.000', 'Mensajes', { tipo: null }],
  ['Clave dinámica: 445 120. Pago por $90.000 a EPM', 'Bancolombia', { tipo: null }],
  // --- Plata que entra, dicha de otras formas
  ['Bancolombia le informa recepcion transferencia de JUAN PEREZ por $50,000 en la cuenta *4821. 23/12/2026', 'Mensajes', { tipo: 'ingreso', monto: 50000, comercio: 'Juan Perez', ultimos4: '4821' }],
  ['Bancolombia le informa consignacion por $200.000 en CORRESPONSAL en su cuenta *4821', 'Mensajes', { tipo: 'ingreso', monto: 200000 }],
  ['Te abonaron $90.000 a tu cuenta', 'Davivienda', { tipo: 'ingreso', monto: 90000 }],
  ['Recargaste tu Nequi con $50.000', 'Nequi Colombia', { tipo: 'ingreso', monto: 50000 }],
  ['Recarga exitosa por $10.000 a tu celular 3001234567 Claro', 'Nequi Colombia', { tipo: 'gasto', monto: 10000 }],
  // --- Comercios
  ['Compraste $38.000 en EL CORRAL el 23/12/2026 a las 13:20', 'Bancolombia', { tipo: 'gasto', monto: 38000, comercio: 'El Corral' }],
  ['Pagaste $41.000 en RESTAURANTE EL CIELO', 'Nequi Colombia', { tipo: 'gasto', monto: 41000, comercio: 'Restaurante El Cielo' }],
  ['Compraste $25.000 en CREPES CON AMOR con tu T.Deb *1234', 'Bancolombia', { tipo: 'gasto', monto: 25000, comercio: 'Crepes Con Amor' }],
  ['Compra por $60.000 en MERCADO PAGO*TIENDA LUZ con tu tarjeta *2233', 'BBVA Colombia', { tipo: 'gasto', monto: 60000, comercio: 'Tienda Luz' }],
  ['Compraste $19.900 en BOLD*CAFE DEL PARQUE', 'Bancolombia', { tipo: 'gasto', monto: 19900, comercio: 'Cafe Del Parque' }],
  // --- Montos escritos de otras formas
  ['Compraste 45.000 COP en FALABELLA', 'BBVA Colombia', { tipo: 'gasto', monto: 45000, comercio: 'Falabella' }],
  ['Compraste COP45.000,00 en FALABELLA', 'BBVA Colombia', { tipo: 'gasto', monto: 45000, comercio: 'Falabella' }],
  ['Compra aprobada por $1,250,000.00 en ALKOSTO', 'Davivienda', { tipo: 'gasto', monto: 1250000, comercio: 'Alkosto' }],
  // --- Parecen un movimiento y no lo son
  ['Recibiste una solicitud para aprobar tu compra por $50.000', 'Bancolombia', { tipo: null }],
  ['Recibiste un bono de $20.000 para tu próxima compra', 'Rappi', { tipo: null }],
  ['Claro: tu factura por $89.900 está lista. Realiza tu pago por $89.900 antes del 10', 'Mensajes', { tipo: null }],
  ['Por cada compra de $50.000 participa en el sorteo', 'Bancolombia', { tipo: null }],
  ['Tienes una solicitud de pago por $20.000 de Juan', 'Nequi Colombia', { tipo: null }],
  ['Pagaste tu factura de Claro por $89.900', 'Nequi Colombia', { tipo: 'gasto', monto: 89900 }],
  ['Pago exitoso factura EPM por $132.450', 'Daviplata', { tipo: 'gasto', monto: 132450 }],
  // --- Rechazos con devolución
  ['Tu compra en AMAZON no fue aprobada. Valor $120.000', 'Nubank', { tipo: null }],
  ['Transferencia fallida por $30.000. No se realizó ningún cobro', 'Nequi Colombia', { tipo: null }],
];
let ok = 0;
for (const [t, app, e] of C) {
  const r = leerNotificacion(t, app);
  const fallas: string[] = [];
  if ((r?.tipo ?? null) !== e.tipo) fallas.push(`tipo=${r?.tipo ?? null}`);
  if (r && e.tipo) {
    if (e.monto !== undefined && r.monto !== e.monto) fallas.push(`monto=${r.monto}`);
    if (e.usd !== undefined && r.usd !== e.usd) fallas.push(`usd=${r.usd}`);
    if (e.comercio !== undefined && r.comercio !== e.comercio) fallas.push(`comercio=${r.comercio}`);
    if (e.banco !== undefined && r.banco !== e.banco) fallas.push(`banco=${r.banco}`);
    if (e.ultimos4 !== undefined && r.ultimos4 !== e.ultimos4) fallas.push(`ult4=${r.ultimos4}`);
    if (e.credito !== undefined && r.credito !== e.credito) fallas.push(`credito=${r.credito}`);
  }
  if (fallas.length) console.log(`✗ [${app}] ${t}\n    → ${fallas.join(', ')}  (esperaba ${JSON.stringify(e)})`); else ok++;
}
console.log(`\n${ok}/${C.length} bien`);
