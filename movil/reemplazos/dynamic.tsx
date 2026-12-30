import { lazy, Suspense, type ComponentType } from 'react';

/** Como next/dynamic: el componente se trae la primera vez que se usa. */
export default function dynamic<P extends object>(traer: () => Promise<ComponentType<P>>, _opciones?: unknown) {
  const Perezoso = lazy(() => traer().then((c) => ({ default: c }))) as unknown as ComponentType<P>;
  return function Dinamico(p: P) {
    return <Suspense fallback={null}><Perezoso {...p} /></Suspense>;
  };
}
