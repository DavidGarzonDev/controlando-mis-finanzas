'use client';

import { useState, useTransition } from 'react';
import { HelpCircle } from 'lucide-react';
import { tocarBoton } from '@/app/actions';
import type { AvisoDudoso } from '@/lib/datos';

/** Avisos que parecen un movimiento pero no vienen de un banco (o el banco no está seguro): tú decides. */
export function PorConfirmar({ avisos, avisar }: { avisos: AvisoDudoso[]; avisar: (m: string) => void }) {
  const [idos, setIdos] = useState<number[]>([]);
  const [pendiente, iniciar] = useTransition();
  const lista = avisos.filter((a) => !idos.includes(a.id));
  if (!lista.length) return null;

  const responder = (a: AvisoDudoso, letra: 's' | 'n' | 'x', mensaje: string) =>
    iniciar(async () => {
      try {
        const r = await tocarBoton(`pr:${letra}:${a.id}`);
        setIdos((x) => [...x, a.id]);
        avisar(/ya lo tenías/i.test(r.html) ? 'Ya lo tenías anotado: no lo dupliqué' : mensaje);
      } catch {
        avisar('No se pudo guardar. Inténtalo otra vez.');
      }
    });

  return (
    <aside className="invitacion-registro por-confirmar" aria-label="Movimientos por confirmar">
      <span className="conexion-ico" aria-hidden><HelpCircle size={20} /></span>
      <div>
        <b>{lista.length === 1 ? '¿Anoto este movimiento?' : `¿Anoto estos ${lista.length} movimientos?`}</b>
        <ul>
          {lista.map((a) => (
            <li key={a.id}>
              <p><b>{a.resumen}</b> · {a.nombre}<small>{a.texto}</small></p>
              <div className="invitacion-botones">
                <button className="btn chico primario" disabled={pendiente} onClick={() => responder(a, 's', `Anotado: ${a.resumen}`)}>Sí, anótalo</button>
                <button className="btn chico" disabled={pendiente} onClick={() => responder(a, 'n', 'No lo anoté')}>No era</button>
                {!a.deBanco && <button className="enlace" disabled={pendiente} onClick={() => responder(a, 'x', `No vuelvo a leer ${a.nombre}`)}>No leer más {a.nombre}</button>}
              </div>
            </li>
          ))}
        </ul>
      </div>
    </aside>
  );
}
