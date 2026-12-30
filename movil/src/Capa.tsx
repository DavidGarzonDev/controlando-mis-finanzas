import { useEffect, useRef, type ReactNode } from 'react';
import { ArrowLeft } from 'lucide-react';

/** Pantalla completa encima de la app (chat, ajustes). El botón Atrás del celular la cierra. */
export function Capa({ titulo, cerrar, clase = '', children }: { titulo: string; cerrar: () => void; clase?: string; children: ReactNode }) {
  const cerrarRef = useRef(cerrar);
  cerrarRef.current = cerrar;
  const boton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    history.pushState({ capa: true }, '');
    const atras = () => cerrarRef.current();
    window.addEventListener('popstate', atras);
    document.documentElement.classList.add('con-capa');
    boton.current?.focus({ preventScroll: true });
    return () => {
      window.removeEventListener('popstate', atras);
      document.documentElement.classList.remove('con-capa');
    };
  }, []);
  return (
    <section className={`capa ${clase}`} role="dialog" aria-modal="true" aria-label={titulo} onKeyDown={(e) => { if (e.key === 'Escape') history.back(); }}>
      <header className="capa-cab">
        <button ref={boton} className="btn icono-tema" aria-label="Volver" onClick={() => history.back()}><ArrowLeft size={20} aria-hidden /></button>
        <h2>{titulo}</h2>
      </header>
      {children}
    </section>
  );
}
