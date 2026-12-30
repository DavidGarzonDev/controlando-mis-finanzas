import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { MessageCircle, Settings } from 'lucide-react';
import { Ajustes } from './Ajustes';
import { Chat } from './Chat';

/** El chat, que también se abre desde una notificación. */
export function BotonChat() {
  const [abierto, setAbierto] = useState(false);
  useEffect(() => {
    const abrir = () => {
      if (!sessionStorage.getItem('pilas-abrir-chat')) return;
      sessionStorage.removeItem('pilas-abrir-chat');
      setAbierto(true);
    };
    abrir();
    window.addEventListener('pilas-chat', abrir);
    return () => window.removeEventListener('pilas-chat', abrir);
  }, []);
  return (
    <>
      <button className="btn icono-tema" aria-label="Chat con Pilas" onClick={() => setAbierto(true)}><MessageCircle size={20} aria-hidden /></button>
      {abierto && createPortal(<Chat cerrar={() => setAbierto(false)} />, document.body)}
    </>
  );
}

export function BotonAjustes({ avisar }: { avisar: (m: string) => void }) {
  const [abierto, setAbierto] = useState(false);
  return (
    <>
      <button className="btn icono-tema" aria-label="Ajustes" onClick={() => setAbierto(true)}><Settings size={20} aria-hidden /></button>
      {abierto && createPortal(<Ajustes cerrar={() => setAbierto(false)} avisar={avisar} />, document.body)}
    </>
  );
}
