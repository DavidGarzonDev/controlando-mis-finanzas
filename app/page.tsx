import App from '@/components/App';
import { cargarTodo } from '@/lib/cargar';
import { asegurarEsquema } from '@/lib/esquema';
import { exigirSesionPagina } from '@/lib/guardia';

export const dynamic = 'force-dynamic';

export default async function Page({ searchParams }: { searchParams: Promise<{ mes?: string }> }) {
  await asegurarEsquema();
  const { mes } = await searchParams;
  // La sesión se revisa a la vez que se leen los datos; si no hay, se redirige sin mostrar nada
  // (el middleware ya frenó a quien no trae cookie firmada).
  const [, datos] = await Promise.all([exigirSesionPagina(), cargarTodo(mes)]);
  return <App {...datos} />;
}
