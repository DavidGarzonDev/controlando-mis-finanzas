import { avisarCambio } from '../src/cambios';

/** next/navigation y next/cache, versión del celular: todo está aquí, así que "refrescar" es volver a leer la base. */
const router = {
  push(href: string) {
    history.pushState(null, '', href);
    avisarCambio();
  },
  refresh: avisarCambio,
};
export const useRouter = () => router;
export const revalidatePath = () => avisarCambio();
export const redirect = (href: string): never => { throw new Error(`No hay ${href} en la app`); };
