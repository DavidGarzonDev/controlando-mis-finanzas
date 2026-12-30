import { procesarNotificacion } from '@/lib/automatico';
import { celularPorHuella } from '@/lib/datos';
import { asegurarEsquema } from '@/lib/esquema';
import { chatDueno } from '@/lib/dueno';
import { huella } from '@/lib/sesion';
import { enviarMensaje } from '@/lib/telegram';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

/**
 * La app Pilas para Android manda aquí cada notificación de plata que ve en el celular
 * (app del banco, SMS o correo). Se registra sola, sin duplicar, y te llega la tarjeta a Telegram.
 *
 *   POST /api/notificacion
 *   Authorization: Bearer <llave del celular>   (se crea en Pilas → Plan → Conexiones → Celular)
 *   { "texto": "Pagaste $15.000 en D1 SAS", "app": "Nequi", "paquete": "com.nequi.MobileApp",
 *     "id": "…único por notificación…", "cuando": 1764950000000, "prueba": false }
 *
 * Responde { ok, estado, resumen } para que la app muestre qué pasó con cada una.
 */
export async function POST(req: Request) {
  const llave = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim() ?? '';
  if (llave.length < 20) return Response.json({ ok: false, estado: 'sin_llave', error: 'Falta la llave del celular' }, { status: 401 });

  let b: Record<string, unknown> = {};
  try {
    b = (await req.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ ok: false, estado: 'mal_formado', error: 'El cuerpo debe ser JSON' }, { status: 400 });
  }
  const texto = String(b.texto ?? '').replace(/\s+/g, ' ').trim().slice(0, 1000);
  const app = b.app ? String(b.app).slice(0, 60) : null;
  const paquete = b.paquete ? String(b.paquete).slice(0, 120) : null;

  await asegurarEsquema();
  const celular = await celularPorHuella(await huella(`cel:${llave}`), app);
  if (!celular) return Response.json({ ok: false, estado: 'llave_invalida', error: 'Esa llave no existe o la borraste. Conecta el celular otra vez.' }, { status: 401 });
  if (!texto) return Response.json({ ok: true, estado: 'conectado', resumen: `Conectado como "${celular.nombre}"` });

  // Los chats no son el banco: así un mensaje del propio bot ("Le pagaste $20.000…") o de un amigo no se registra.
  if (/(telegram|whatsapp|messenger|instagram|signal|discord|slack|facebook\.orca)/i.test(`${paquete ?? ''} ${app ?? ''}`)) {
    return Response.json({ ok: true, estado: 'ignorada', resumen: 'Es una app de chat, no del banco' });
  }
  const cuando = typeof b.cuando === 'number' ? new Date(b.cuando) : typeof b.cuando === 'string' ? new Date(b.cuando) : null;
  const r = await procesarNotificacion(texto, {
    app, paquete, cuando,
    id: b.id ? `${celular.id}:${String(b.id).slice(0, 200)}` : null,
    prueba: b.prueba === true,
    permitidaDesde: Number(b.permitidaDesde) > 0 ? new Date(Number(b.permitidaDesde)) : null,
  });

  // Demasiadas en una hora: el celular la guarda y la manda más tarde
  if (!r.ok && r.motivo === 'limite') return Response.json({ ok: false, estado: 'limite', error: 'Demasiadas en una hora: se reintenta sola' }, { status: 429 });

  if ((r.ok && !r.prueba) || (!r.ok && r.motivo === 'por_confirmar')) {
    const chat = await chatDueno();
    if (chat && r.respuesta) {
      if (typeof r.respuesta === 'string') await enviarMensaje(chat, r.respuesta);
      else await enviarMensaje(chat, r.respuesta.texto, r.respuesta.botones);
    }
  }
  const estado = r.ok ? (r.prueba ? 'prueba' : 'registrado') : r.motivo;
  return Response.json({ ok: true, estado, resumen: r.resumen ?? null, ...(!r.ok && r.motivo === 'ignorada' && r.silenciar ? { silenciar: true } : {}) });
}
