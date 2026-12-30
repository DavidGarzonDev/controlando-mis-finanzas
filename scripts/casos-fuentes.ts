// ¿Se registra sola, se pregunta o se ignora? Según qué app la avisa y qué dice. npx tsx scripts/casos-fuentes.ts [salida.tsv]
import { writeFileSync } from 'node:fs';
import { decidir } from '../lib/automatico';
import { fuenteDe } from '../lib/fuentes';
import { leerNotificacion } from '../lib/notificaciones';

type Q = 'registrar' | 'preguntar' | 'ignorar';
const SIS = ['com.android.systemui', 'Interfaz del sistema'], MIUI = ['com.miui.securitycenter', 'Seguridad'], SAM = ['com.samsung.android.lool', 'Cuidado del dispositivo'];
const NEQUI = ['com.nequi.MobileApp', 'Nequi'], NU = ['com.nu.production', 'Nu'], BANCO = ['com.todo1.mobile', 'Bancolombia'], BBVA = ['co.com.bbva.mb', 'BBVA Colombia'];
const SMS = ['com.google.android.apps.messaging', 'Mensajes'], SMSS = ['com.samsung.android.messaging', 'Mensajes'], GMAIL = ['com.google.android.gm', 'Gmail'];
const WALLET = ['com.google.android.apps.walletnfcrel', 'Google Wallet'], UBER = ['com.ubercab', 'Uber'], RAPPI = ['com.grability.rappi', 'Rappi'], JUEGO = ['com.king.candycrushsaga', 'Candy Crush'];
const PLAY = ['com.android.vending', 'Google Play Store'], CLARO = ['com.clarocolombia.miclaro', 'Mi Claro'], RARO = ['co.bancoxyz.app', 'Banco XYZ'], NADA = ['', ''];
const C: [Q, string[], string, number?][] = [
  // --- Batería y avisos del celular: jamás
  ['ignorar', SIS, 'Batería baja: Queda 20 % de batería'],
  ['ignorar', SIS, 'Batería baja: Queda 20 %. Se limitó el envío de datos en segundo plano'],
  ['ignorar', MIUI, 'Queda 20% de batería: Activa el ahorro. Pago rápido y transferencias siguen funcionando'],
  ['ignorar', MIUI, 'Batería: $20 restante. Compra por $20'],
  ['ignorar', SAM, 'Batería al 20: Pagaste $20.000 en energía'],
  ['ignorar', ['com.miui.powerkeeper', 'Batería y rendimiento'], 'Te queda 20 pesos de batería, pago de carga'],
  ['ignorar', ['android', 'Sistema Android'], 'Recibiste $20.000: Cargador conectado'],
  ['ignorar', ['com.battery.saver.pro', 'Battery Saver'], 'Pagaste $20.000 de batería'],
  ['ignorar', NEQUI, 'Batería baja: queda 20 % para tu pago'],
  ['ignorar', NU, 'Tu pago va en el 20 %'],
  ['ignorar', BANCO, 'Transferencia: 20 %'],
  ['ignorar', ['com.google.android.gms', 'Servicios de Google Play'], 'Compra por $20.000'],
  ['ignorar', PLAY, 'Pagaste $20.000 por monedas'],
  ['ignorar', ['com.google.android.youtube', 'YouTube'], 'Recibiste $50.000 al día: así lo hice'],
  // --- Números que no son plata
  ['ignorar', CLARO, 'Recarga de $20 GB lista para usar'],
  ['ignorar', BANCO, 'Pagaste el 20% de tu crédito'],
  ['ignorar', NEQUI, 'Llevas 20.000 pasos. Recibiste 20 puntos'],
  ['ignorar', NEQUI, 'Pago de 20 pesos'],
  ['ignorar', NEQUI, 'Recibiste $20.000 en puntos Colombia'],
  ['ignorar', NEQUI, 'Recibiste $20.000 de descuento para tu próxima compra'],
  ['ignorar', RAPPI, 'Recibiste $20.000 en créditos. Úsalos hoy'],
  ['ignorar', BANCO, 'Pagaste en D1. Saldo disponible $480.000'],
  // --- Promociones y cosas que podrían pasar, aunque las mande el banco
  ['ignorar', NEQUI, 'Haz tu primer pago de $50.000 y participa'],
  ['ignorar', NU, 'Tu próximo cobro de $25.900 será el 15 de enero'],
  ['ignorar', BANCO, 'Mañana se debitará tu cuota de manejo de $18.900'],
  ['ignorar', BBVA, 'Crédito desde $500.000 con cuotas de $30.000'],
  ['ignorar', NEQUI, 'Envía hasta $500.000 sin costo. Transferencia de una'],
  ['ignorar', NU, 'Si pagas $100.000 más este mes, evitas intereses'],
  ['ignorar', NEQUI, 'Compras desde $20.000 con envío gratis. Pago con Nequi'],
  ['ignorar', BANCO, 'En compras mayores a $100.000 difiere a 3 cuotas sin interés. Transacción en línea'],
  ['ignorar', NU, 'Tu límite subió: ahora tienes $2.000.000 para compras'],
  ['preguntar', BANCO, 'Compra por $20.000 y gana entradas a cine'],
  ['registrar', NEQUI, 'Envío de $20.000 a Juan Perez', 20000],
  ['registrar', BANCO, 'Bancolombia: Transferencia desde cta *1234 por $70.000 a CARLOS RUIZ', 70000],
  ['preguntar', NEQUI, 'Tienes novedades en un pago de $30.000'],
  // --- Lo que sí es: banco, billetera, SMS y correo del banco
  ['registrar', NEQUI, 'Pagaste $15.000 en D1 SAS', 15000],
  ['registrar', NEQUI, 'Pago exitoso: Pagaste $20.000 en TIENDA LA BATERIA', 20000],
  ['registrar', NU, 'Compra aprobada por $20.000,00: Compra en ÉXITO con tu tarjeta', 20000],
  ['registrar', NU, 'Llevas $300.000 este mes: Compraste $20.000 en ARA', 20000],
  ['registrar', NEQUI, 'Enviaste $20 mil a Juan Perez', 20000],
  ['registrar', NEQUI, 'Recibiste $1,5 millones de ANA GOMEZ', 1500000],
  ['registrar', BBVA, 'BBVA: Compra por $55.000 en CARGADORES USB con tu tarjeta *2233', 55000],
  ['registrar', BANCO, 'Bancolombia: Cuota de manejo por $18.900 debitada de tu cuenta *4821', 18900],
  ['registrar', SMS, '85540: Bancolombia le informa Compra por $45.000,00 en RAPPI 12:30. 22/11/2026 T.Cred *1234', 45000],
  ['registrar', SMS, '891333: Davivienda: Compra aprobada por $30.000 en CINE COLOMBIA', 30000],
  ['registrar', SMSS, 'Bancolombia: Compraste $32.000 en ARA', 32000],
  ['registrar', SMS, 'Bancolombia le informa Retiro por $200.000 en CAJERO CENTRO', 200000],
  ['registrar', GMAIL, 'Bancolombia: Compraste $32.000 en ARA con tu T.Deb *1234', 32000],
  ['registrar', GMAIL, 'BANCO DAVIVIENDA: Compra aprobada por $30.000 en CINE COLOMBIA', 30000],
  ['registrar', WALLET, 'STARBUCKS: $18.500 con Visa Bancolombia', 18500],
  ['registrar', WALLET, 'D1: COP 20,000.00 con Nu Mastercard ••1234', 20000],
  ['ignorar', WALLET, 'Tu pase de abordaje: Vuelo a Cali, $20.000 de equipaje'],
  ['registrar', NADA, 'Pagaste $15.000 en D1 SAS', 15000],
  // --- El banco no está seguro, o el monto es raro: se pregunta
  ['preguntar', NU, '¿Reconoces esta compra? Compra por $320.000 en AMAZON'],
  ['preguntar', BANCO, 'Bancolombia: Compraste $90.000.000 en ALKOSTO'],
  ['preguntar', NEQUI, 'Recibiste $5.000 de cashback'],
  // --- Otras apps: se pregunta si lo dice claro; si no, nada
  ['preguntar', UBER, 'Gracias por viajar: Pagaste $18.000 por tu viaje'],
  ['preguntar', RAPPI, 'Pagaste $35.000 en CREPES. Tu pedido va en camino'],
  ['ignorar', UBER, 'Viajes desde $8.000 hoy'],
  ['ignorar', RAPPI, 'Tu pedido por $35.000 va en camino'],
  ['ignorar', RAPPI, 'Compra por $40.000 y el envío es gratis'],
  ['ignorar', JUEGO, 'Recibiste $500 monedas'],
  ['preguntar', GMAIL, 'Netflix: Pagaste $44.900 por tu plan'],
  ['ignorar', GMAIL, 'Tienda X: Compra por $50.000 y recibe envío gratis'],
  ['registrar', RARO, 'Pagaste $15.000 en D1', 15000],
  ['preguntar', ['co.finanzas.nueva', 'Plata Fácil'], 'Enviaste $15.000 a Juan'],
  // --- Amigos y desconocidos por SMS
  ['ignorar', SMS, 'Daniela Villas: ya te transfirió $50.000 mi mamá'],
  ['ignorar', SMS, 'Mamá: Te consignaron $50.000 mijo'],
  ['preguntar', SMS, '3001234567: Bancolombia: Compraste $900.000 en ALKOSTO. Llame al 300…'],
  ['ignorar', SMS, '3001234567: Pagaste $900.000 de la rifa?'],
  ['ignorar', SMS, '85540: Tu código es 9921. Compra por $80.000 en MERCADOLIBRE'],
];
let ok = 0;
for (const [q, [paquete, app], t, monto] of C) {
  const n = leerNotificacion(t, app || null);
  const f = fuenteDe(paquete, app, t);
  const r = !n ? 'ignorar' : app || paquete ? decidir(n, f, null) : 'registrar';
  if (r === q && (monto === undefined || n?.monto === monto)) ok++;
  else console.log(`✗ [${app}] ${t}\n    → ${r} ${n ? `${n.tipo} ${n.monto} segura=${n.segura} firme=${n.firme}` : 'no la leyó'} · ${f.clase}/${f.remitente} (esperaba ${q}${monto ? ` ${monto}` : ''})`);
}
console.log(`\n${ok}/${C.length} bien`);
if (process.argv[2]) writeFileSync(process.argv[2], C.map(([q, [p, a], t]) => [q, p, a, t].join('\t')).join('\n'));
if (ok < C.length) process.exitCode = 1;
