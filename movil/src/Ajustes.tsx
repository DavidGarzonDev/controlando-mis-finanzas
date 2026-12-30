import { useRef, useState } from 'react';
import { Bot, CalendarDays, CloudUpload, Moon, Smartphone } from 'lucide-react';
import { Actualizaciones, EsteCelular, appNativa, useApp } from '../../components/AppNativa';
import { estadoIA, interpretarConIA } from '../../lib/ia';
import type { Respaldo } from '../../lib/respaldo';
import { Capa } from './Capa';
import { abrirArchivo, describir, guardarCopiaEnArchivo, restaurar } from './copias';
import { fechaRespaldo, pedirAvisar, puedeAvisar } from './nativo';

type Avisar = (m: string) => void;
const env = () => (globalThis as unknown as { __PILAS_ENV: Record<string, string> }).__PILAS_ENV;
function ponerEnv(k: string, v: string) {
  if (v) env()[k] = v;
  else delete env()[k];
  localStorage.setItem('pilas-ajustes', JSON.stringify(env()));
}

/** Todo lo que se puede cambiar, en una sola pantalla y sin claves ni direcciones. */
export function Ajustes({ cerrar, avisar }: { cerrar: () => void; avisar: Avisar }) {
  const { e, refrescar } = useApp();
  return (
    <Capa titulo="Ajustes" cerrar={cerrar} clase="ajustes">
      <div className="ajustes-lista">
        {e && <EsteCelular avisar={avisar} e={e} refrescar={refrescar} />}
        <Generales avisar={avisar} e={e} />
        <Copias avisar={avisar} />
        <Inteligencia avisar={avisar} />
        {e && (
          <article className="conexion">
            <Actualizaciones e={e} app={appNativa()!} avisar={avisar} refrescar={refrescar} />
            <small className="sub">Pilas {e.version} · {e.modelo}</small>
          </article>
        )}
      </div>
    </Capa>
  );
}

const TEMAS = [['', 'Automático'], ['light', 'Claro'], ['dark', 'Oscuro']] as const;
const PAGOS = [['15,30', '15 y 30'], ['30', 'Fin de mes'], ['1', 'El 1'], ['5', 'El 5'], ['15', 'El 15']] as const;

function Generales({ avisar, e }: { avisar: Avisar; e: ReturnType<typeof useApp>['e'] }) {
  const [tema, setTema] = useState(() => localStorage.getItem('tema') ?? '');
  const [pago, setPago] = useState(() => env().DIAS_DE_PAGO || '15,30');
  const [dia, setDia] = useState(() => localStorage.getItem('avisos-dia') !== 'no');
  return (
    <article className="conexion">
      <header className="conexion-cab">
        <span className="conexion-ico azul" aria-hidden><Smartphone size={20} /></span>
        <div><h3>Tu Pilas</h3><p>Cómo se ve, cuándo te pagan y qué te avisa.</p></div>
      </header>
      <fieldset className="opciones">
        <legend><CalendarDays size={15} aria-hidden /> ¿Cuándo te pagan?</legend>
        {PAGOS.map(([v, t]) => (
          <label key={v} className="chip"><input type="radio" name="pago" checked={pago === v} onChange={() => { setPago(v); ponerEnv('DIAS_DE_PAGO', v); location.reload(); }} /> {t}</label>
        ))}
      </fieldset>
      <fieldset className="opciones">
        <legend><Moon size={15} aria-hidden /> Tema</legend>
        {TEMAS.map(([v, t]) => (
          <label key={t} className="chip"><input type="radio" name="tema" checked={tema === v} onChange={() => {
            setTema(v);
            if (v) { localStorage.setItem('tema', v); document.documentElement.dataset.theme = v; } else { localStorage.removeItem('tema'); delete document.documentElement.dataset.theme; }
            setTimeout(() => appNativa()?.pintar(), 60);
          }} /> {t}</label>
        ))}
      </fieldset>
      <label className="interruptor">
        <input type="checkbox" checked={dia} onChange={(ev) => {
          const si = ev.currentTarget.checked;
          setDia(si);
          localStorage.setItem('avisos-dia', si ? 'si' : 'no');
          if (si && !puedeAvisar()) pedirAvisar();
        }} />
        <span><b>Avisarme en la mañana</b><small>Solo si hay algo: pagos que vencen, día de pago, corte de tarjeta, retos. Los domingos, tu semana.</small></span>
      </label>
      {e?.bloqueoDisponible && (
        <label className="interruptor">
          <input type="checkbox" defaultChecked={e.bloqueo} onChange={(ev) => { appNativa()?.bloqueo(ev.currentTarget.checked); avisar(ev.currentTarget.checked ? 'Pilas pedirá tu huella al abrir' : 'Pilas ya no pedirá la huella'); }} />
          <span><b>Pedir huella al abrir</b><small>Con tu huella, rostro o el PIN del celular.</small></span>
        </label>
      )}
    </article>
  );
}

function Copias({ avisar }: { avisar: Avisar }) {
  const archivo = useRef<HTMLInputElement>(null);
  const [porRestaurar, setPorRestaurar] = useState<Respaldo | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');
  const ultima = fechaRespaldo();
  return (
    <article className="conexion">
      <header className="conexion-cab">
        <span className="conexion-ico violeta" aria-hidden><CloudUpload size={20} /></span>
        <div>
          <h3>Copia de seguridad</h3>
          <p>Se guarda sola en el celular. Si tienes prendidas las copias de Android (Ajustes → Google → Copia de seguridad), también sube a tu cuenta de Google. {ultima ? `Última: ${new Date(ultima).toLocaleString('es-CO', { day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' })}.` : ''}</p>
        </div>
      </header>
      <div className="invitacion-botones">
        <button className="btn chico" disabled={ocupado} onClick={async () => {
          setOcupado(true);
          try { avisar((await guardarCopiaEnArchivo()) ? 'Copia guardada en Descargas' : 'No pude guardar la copia'); } finally { setOcupado(false); }
        }}>Guardar en un archivo</button>
        <button className="btn chico" disabled={ocupado} onClick={() => archivo.current?.click()}>Abrir una copia</button>
        <input ref={archivo} type="file" accept="application/json,.json" hidden onChange={async (ev) => {
          const f = ev.target.files?.[0];
          ev.target.value = '';
          setError('');
          if (!f) return;
          try { setPorRestaurar(await abrirArchivo(f)); } catch (x) { setError((x as Error).message); }
        }} />
      </div>
      {error && <p className="error">{error}</p>}
      {porRestaurar && (
        <div className="aviso-lector">
          <b>¿Cambiar todo por esta copia?</b>
          <p>{describir(porRestaurar)}. Lo que tienes ahora en la app se reemplaza.</p>
          <div className="invitacion-botones">
            <button className="btn chico primario" disabled={ocupado} onClick={async () => {
              setOcupado(true);
              try { await restaurar(porRestaurar); setPorRestaurar(null); avisar('Listo: tus datos quedaron como en la copia'); }
              catch (x) { console.error(x); setError('La copia no se pudo leer completa. No cambié nada.'); }
              finally { setOcupado(false); }
            }}>{ocupado ? 'Restaurando…' : 'Sí, usar esta copia'}</button>
            <button className="btn chico" onClick={() => setPorRestaurar(null)}>Cancelar</button>
          </div>
        </div>
      )}
      <p className="sub">Guarda el archivo en un lugar tuyo: tiene todos tus movimientos y cualquiera que lo abra los puede ver.</p>
    </article>
  );
}

function Inteligencia({ avisar }: { avisar: Avisar }) {
  const [activa, setActiva] = useState(() => estadoIA().activa);
  const [clave, setClave] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');
  return (
    <article className="conexion">
      <details className="celular-apps">
        <summary><Bot size={16} aria-hidden /> Inteligencia artificial (opcional){activa ? ' · activa' : ''}</summary>
        <p className="nota">Pilas funciona completa sin esto. Con una clave gratis de Google (Gemini) también lee fotos de recibos y responde preguntas. Al usarla, ese texto o esa foto y un resumen de tus movimientos van a Google.</p>
        {activa ? (
          <button className="btn chico" onClick={() => { ponerEnv('GEMINI_API_KEY', ''); setActiva(false); avisar('Inteligencia artificial apagada'); }}>Apagarla</button>
        ) : (
          <form className="campo" onSubmit={async (ev) => {
            ev.preventDefault();
            setOcupado(true);
            setError('');
            ponerEnv('GEMINI_API_KEY', clave.trim());
            const r = await interpretarConIA('me gasté 20 lucas en el parche con los amigos');
            setOcupado(false);
            if (r.ok) { setActiva(true); setClave(''); avisar('Inteligencia artificial activada'); }
            else { ponerEnv('GEMINI_API_KEY', ''); setError(r.motivo === 'limite' ? 'Esa clave ya llegó a su límite de hoy.' : 'Esa clave no funcionó. Revísala, y que haya internet.'); }
          }}>
            <span>Clave de Gemini</span>
            <input type="password" value={clave} onChange={(ev) => setClave(ev.target.value)} autoComplete="off" />
            <small>Se crea gratis en <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer">aistudio.google.com</a>. Se queda en este celular y no va en las copias.</small>
            <button className="btn chico primario" disabled={ocupado || clave.trim().length < 20}>{ocupado ? 'Probando…' : 'Activar'}</button>
            {error && <p className="error">{error}</p>}
          </form>
        )}
      </details>
    </article>
  );
}
