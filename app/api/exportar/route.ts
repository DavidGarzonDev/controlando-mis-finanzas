import { asegurarEsquema } from '@/lib/esquema';
import { haySesion } from '@/lib/guardia';
import { csvMovimientos } from '@/lib/csv';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Descarga los movimientos como CSV para Excel (separado por ; y con tildes bien). Protegido por la contraseña del dashboard. */
export async function GET(req: Request) {
  await asegurarEsquema();
  if (!(await haySesion())) return new Response('Sesión vencida. Vuelve a entrar.', { status: 401 });
  const url = new URL(req.url);
  const { nombre, texto } = await csvMovimientos(url.searchParams.get('desde'), url.searchParams.get('hasta'));
  return new Response(texto, {
    headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${nombre}"` },
  });
}
