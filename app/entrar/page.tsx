import type { Metadata } from 'next';
import { headers } from 'next/headers';
import Entrar from '@/components/Entrar';
import { Configurar } from '@/components/Configurar';
import { estadoConfiguracion, huellaActiva } from './acciones';

export const metadata: Metadata = { title: 'Entrar · Pilas', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

export default async function Pagina() {
  // Primera vez (nadie ha conectado el bot): asistente de configuración inicial.
  const estado = await estadoConfiguracion().catch(() => null);
  if (estado?.necesita) return <Configurar inicial={estado} />;
  // El botón de huella/Face ID solo aparece si ya la activaste dentro de Pilas.
  // Dentro de la app de Android no: ahí la app pide tu huella al abrir.
  const enApp = /PilasAndroid/.test((await headers()).get('user-agent') ?? '');
  const conHuella = !enApp && (await huellaActiva().catch(() => false));
  return <Entrar conHuella={conHuella} />;
}
