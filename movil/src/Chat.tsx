import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Camera, SendHorizontal } from 'lucide-react';
import { manejarMensaje, procesarBoton, type Respuesta } from '../../lib/bot';
import { categoriasPropias, resumenSemana } from '../../lib/datos';
import { estadoIA, leerMedio } from '../../lib/ia';
import { textoSemana } from '../../lib/semanal';
import { MENU, esc } from '../../lib/telegram';
import { avisarCambio } from './cambios';
import { alCharlar, anotar, cambiar, mensajes, type Mensaje } from './charla';
import { Capa } from './Capa';

const EJEMPLOS = ['almuerzo 15 mil con nequi', 'me pagaron 1.200.000', 'pasé 100 mil de nu a nequi', 'cena 90 mil entre 3'];
const BIENVENIDA = '<b>Escríbeme lo que gastes o te entre, como te salga.</b>\nYo lo anoto en la cuenta correcta. También puedes preguntar cómo vas o deshacer lo último.';

const hora = (f: string) => new Date(f).toLocaleTimeString('es-CO', { timeZone: 'America/Bogota', hour: 'numeric', minute: '2-digit' });
const dia = (f: string) => new Date(f).toLocaleDateString('es-CO', { timeZone: 'America/Bogota', weekday: 'long', day: 'numeric', month: 'long' });

/** Lo que antes se escribía al bot de Telegram: mismas respuestas y mismos botones, dentro de la app y sin internet. */
export function Chat({ cerrar }: { cerrar: () => void }) {
  const [lista, setLista] = useState<Mensaje[] | null>(null);
  const [texto, setTexto] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [nota, setNota] = useState('');
  const fin = useRef<HTMLDivElement>(null);
  const foto = useRef<HTMLInputElement>(null);
  const conIA = estadoIA().activa;

  const cargar = useCallback(() => { mensajes().then(setLista).catch(() => setLista([])); }, []);
  useEffect(() => { cargar(); return alCharlar(cargar); }, [cargar]);
  useLayoutEffect(() => { fin.current?.scrollIntoView({ block: 'end' }); }, [lista?.length, ocupado]);
  useEffect(() => {
    if (!nota) return;
    const t = setTimeout(() => setNota(''), 3500);
    return () => clearTimeout(t);
  }, [nota]);

  async function responder(t: string) {
    let r: Respuesta;
    try {
      r = await manejarMensaje(t.slice(0, 400));
      if (typeof r !== 'string' && r.semana) r = await textoSemana(await resumenSemana(), await categoriasPropias());
    } catch (e) {
      console.error(e);
      r = 'No pude hacerlo. Inténtalo otra vez.';
    }
    await anotar(false, r);
    avisarCambio();
  }

  async function enviar(t: string) {
    const limpio = t.trim();
    if (!limpio || ocupado) return;
    setTexto('');
    setOcupado(true);
    try {
      await anotar(true, esc(limpio));
      await responder(limpio);
    } finally { setOcupado(false); }
  }

  async function tocar(m: Mensaje, dato: string) {
    if (ocupado) return;
    setOcupado(true);
    try {
      const r = await procesarBoton(dato);
      if (r.texto !== undefined) await cambiar(m.id, r.texto, r.botones ?? []);
      if (r.aviso.trim()) setNota(r.aviso);
      avisarCambio();
    } catch (e) {
      console.error(e);
      setNota('No pude guardarlo. Inténtalo otra vez.');
    } finally { setOcupado(false); }
  }

  async function leerFoto(f: File | undefined) {
    if (!f || ocupado) return;
    setOcupado(true);
    try {
      await anotar(true, '🧾 Foto de un recibo');
      const b64 = await new Promise<string>((ok, mal) => {
        const l = new FileReader();
        l.onload = () => ok(String(l.result).split(',')[1]);
        l.onerror = () => mal(l.error);
        l.readAsDataURL(f);
      });
      const r = await leerMedio(b64, f.type || 'image/jpeg', 'imagen');
      if (!r.ok) await anotar(false, r.motivo === 'limite' ? 'La IA ya llegó a su límite de hoy. Escríbeme el gasto: <code>almuerzo 15000</code>' : 'No pude leer la foto. ¿Hay internet? Escríbeme el gasto: <code>almuerzo 15000</code>');
      else if (/no se ve el valor/i.test(r.texto)) await anotar(false, 'No veo el valor en la foto. Escríbemelo: <code>mercado 85400</code>');
      else {
        await anotar(false, `Entendí: «${esc(r.texto)}»`);
        await responder(r.texto);
      }
    } finally {
      setOcupado(false);
      if (foto.current) foto.current.value = '';
    }
  }

  return (
    <Capa titulo="Chat" cerrar={cerrar} clase="chat">
      <div className="chat-lista" aria-live="polite">
        {lista?.length === 0 && (
          <div className="burbuja">
            <p dangerouslySetInnerHTML={{ __html: BIENVENIDA.replace(/\n/g, '<br/>') }} />
            <div className="burbuja-botones">{EJEMPLOS.map((e) => <button key={e} className="chip" onClick={() => setTexto(e)}>{e}</button>)}</div>
          </div>
        )}
        {lista?.map((m, i) => (
          <div key={m.id} className="chat-fila">
            {(i === 0 || dia(lista[i - 1].fecha) !== dia(m.fecha)) && <p className="chat-dia">{dia(m.fecha)}</p>}
            <div className={m.mio ? 'burbuja mia' : 'burbuja'}>
              {/* El texto lo arma Pilas en el celular (lo que escribes va escapado); solo usa <b>, <i> y <code>. */}
              <p dangerouslySetInnerHTML={{ __html: m.html.replace(/\n/g, '<br/>') }}
                onClick={(e) => { const c = (e.target as HTMLElement).closest('code'); if (c && !m.mio) setTexto(c.textContent ?? ''); }} />
              <time>{hora(m.fecha)}</time>
              {m.botones.length > 0 && (
                <div className="burbuja-botones">
                  {m.botones.flat().map((b) => <button key={b.dato} className="chip" disabled={ocupado} onClick={() => tocar(m, b.dato)}>{b.texto}</button>)}
                </div>
              )}
            </div>
          </div>
        ))}
        {ocupado && <div className="burbuja escribiendo" aria-label="Pilas está respondiendo"><i /><i /><i /></div>}
        <div ref={fin} />
      </div>
      {nota && <p className="chat-nota" role="status">{nota}</p>}
      <div className="chat-pie">
        <div className="chat-menu">{MENU.flat().map((m) => <button key={m} className="chip" disabled={ocupado} onClick={() => enviar(m)}>{m}</button>)}</div>
        <form className="chat-entrada" onSubmit={(e) => { e.preventDefault(); enviar(texto); }}>
          {conIA && (
            <>
              <input ref={foto} type="file" accept="image/*" hidden onChange={(e) => leerFoto(e.target.files?.[0])} />
              <button type="button" className="btn icono-tema" aria-label="Foto de un recibo" disabled={ocupado} onClick={() => foto.current?.click()}><Camera size={20} aria-hidden /></button>
            </>
          )}
          <input value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="almuerzo 15 mil con nequi" aria-label="Escribe un gasto o una pregunta" enterKeyHint="send" autoComplete="off" />
          <button className="btn primario enviar" aria-label="Enviar" disabled={ocupado || !texto.trim()}><SendHorizontal size={20} aria-hidden /></button>
        </form>
      </div>
    </Capa>
  );
}
