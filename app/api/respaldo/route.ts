import { asegurarEsquema } from '@/lib/esquema';
import { haySesion } from '@/lib/guardia';
import { exportar } from '@/lib/respaldo';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Todos tus datos en un archivo (sin claves ni sesiones), para guardarlos o pasarlos a la app. Solo con tu sesión abierta. */
export async function GET() {
  await asegurarEsquema();
  if (!(await haySesion())) return new Response('Sesión vencida. Vuelve a entrar.', { status: 401 });
  const dia = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date());
  return new Response(JSON.stringify(await exportar()), {
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Disposition': `attachment; filename="pilas-copia-${dia}.json"` },
  });
}
