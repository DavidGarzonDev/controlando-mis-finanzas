import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Bell, Check, CloudDownload, FolderOpen, Plus, ShieldCheck } from 'lucide-react';
import { appNativa, useApp } from '../../components/AppNativa';
import { SelloBanco } from '../../components/Plastico';
import { bancoPorId } from '../../lib/bancos';
import { cuentas as leerCuentas, guardarCuenta } from '../../lib/datos';
import { leerRespaldo, type Respaldo } from '../../lib/respaldo';
import { avisarCambio } from './cambios';
import { abrirArchivo, deCero, describir, empezar, empezarDeCero, restaurar } from './copias';
import { asegurarEsquema } from './motor';
import { borrarTraido, leerRespaldoGuardado, leerTraido, pedirAvisar, puedeAvisar, sitioAnterior, traerDe } from './nativo';

const COMUNES = ['efectivo', 'nequi', 'bancolombia', 'nu', 'daviplata', 'davivienda', 'bogota', 'bbva', 'lulo', 'cajasocial', 'avvillas', 'colpatria', 'falabella', 'rappi'];
const conPuntos = (v: string) => { const d = v.replace(/\D/g, '').replace(/^0+(?=\d)/, '').slice(0, 10); return d ? Number(d).toLocaleString('es-CO') : ''; };

/** La primera vez: qué cuentas tienes, cuánto hay en cada una y el permiso para leer las notificaciones. Nada más. */
export function Bienvenida({ alEmpezar, terminar }: { alEmpezar: () => void; terminar: () => void }) {
  const [paso, setPaso] = useState<'inicio' | 'cuentas' | 'permiso'>('inicio');
  const guardada = useMemo(() => (deCero() ? null : leerRespaldo(leerRespaldoGuardado())), []);
  return (
    <main className="bienvenida">
      <img src="/logo-192.png" alt="" width={72} height={72} />
      {paso === 'inicio' && <Inicio guardada={guardada} seguir={() => { alEmpezar(); setPaso('cuentas'); }} antes={alEmpezar} listo={() => setPaso('permiso')} />}
      {paso === 'cuentas' && <Cuentas seguir={() => setPaso('permiso')} />}
      {paso === 'permiso' && <Permiso terminar={() => { empezar(); terminar(); }} />}
    </main>
  );
}

function Inicio({ guardada, seguir, antes, listo }: { guardada: Respaldo | null; seguir: () => void; antes: () => void; listo: () => void }) {
  const archivo = useRef<HTMLInputElement>(null);
  const [copia, setCopia] = useState<Respaldo | null>(guardada);
  const [error, setError] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const antesUsaba = useMemo(() => sitioAnterior(), []);
  const [sitio, setSitio] = useState(antesUsaba);
  const [yaUsaba, setYaUsaba] = useState(Boolean(antesUsaba) && !guardada);

  useEffect(() => {
    const traido = (e: Event) => {
      const d = (e as CustomEvent<{ ok: boolean; motivo: string }>).detail;
      const r = d.ok ? leerRespaldo(leerTraido()) : null;
      borrarTraido();
      if (r) { setCopia(r); setError(''); } else setError(d.ok ? 'Los datos llegaron incompletos. Inténtalo otra vez.' : d.motivo);
    };
    window.addEventListener('pilas-traido', traido);
    return () => window.removeEventListener('pilas-traido', traido);
  }, []);

  return (
    <>
      <h1>{copia ? 'Encontré tus datos' : yaUsaba ? 'Trae tus datos' : 'Tu plata, bajo control'}</h1>
      {copia ? (
        <>
          <p>{describir(copia)}.</p>
          <button className="btn primario grande" disabled={ocupado} onClick={async () => {
            antes();
            setOcupado(true);
            setError('');
            try { await restaurar(copia); listo(); } catch (e) { console.error(e); setError('La copia no se pudo leer completa. No cambié nada.'); } finally { setOcupado(false); }
          }}>{ocupado ? 'Trayendo tus datos…' : 'Usar estos datos'}</button>
          <button className="enlace" onClick={() => { empezarDeCero(); setCopia(null); }}>Empezar de cero</button>
        </>
      ) : yaUsaba ? (
        <>
          <p>Ahora todo Pilas vive en este celular. Trae lo que tienes en tu Pilas de internet: entras como siempre y yo hago el resto. Allá no se borra nada.</p>
          <form className="campo" onSubmit={(e) => { e.preventDefault(); setError(''); traerDe(sitio); }}>
            {!antesUsaba && <><span>Dirección de tu Pilas</span><input value={sitio} onChange={(e) => setSitio(e.target.value)} placeholder="tu-pilas.vercel.app" inputMode="url" autoCapitalize="none" autoComplete="off" /></>}
            <button className="btn primario grande" disabled={!sitio.trim()}><CloudDownload size={18} aria-hidden /> Traer mis datos</button>
          </form>
          <button className="btn grande" onClick={() => archivo.current?.click()}><FolderOpen size={18} aria-hidden /> Abrir un archivo de copia</button>
          <button className="enlace" onClick={() => { setYaUsaba(false); setError(''); }}>Empezar de cero</button>
        </>
      ) : (
        <>
          <p>Pilas anota tus compras sola leyendo los avisos de tu banco. Sin registrarte y sin claves.</p>
          <button className="btn primario grande" onClick={seguir}>Empezar <ArrowRight size={18} aria-hidden /></button>
          <button className="btn grande" onClick={() => setYaUsaba(true)}>Ya usaba Pilas</button>
        </>
      )}
      <input ref={archivo} type="file" accept="application/json,.json" hidden onChange={async (e) => {
        const f = e.target.files?.[0];
        e.target.value = '';
        setError('');
        if (!f) return;
        try { setCopia(await abrirArchivo(f)); } catch (x) { setError((x as Error).message); }
      }} />
      {error && <p className="error" role="alert">{error}</p>}
      <p className="nota"><ShieldCheck size={16} aria-hidden /> Tus datos quedan en tu celular, no en un servidor de Pilas.</p>
    </>
  );
}

function Cuentas({ seguir }: { seguir: () => void }) {
  const [montos, setMontos] = useState<Record<string, string>>({ efectivo: '' });
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');
  const elegidas = COMUNES.filter((id) => id in montos);
  const poner = (id: string) => setMontos((m) => ({ ...m, [id]: '' }));
  const quitar = (id: string) => setMontos(({ [id]: _, ...m }) => m);

  async function guardar() {
    setOcupado(true);
    setError('');
    try {
      await asegurarEsquema();
      const ya = new Set((await leerCuentas()).map((c) => c.banco));
      // La principal (de donde salen los gastos si no dices cuál) es la que más plata tiene y no es efectivo
      const valor = (id: string) => Number(montos[id].replace(/\D/g, '')) || 0;
      const principal = elegidas.filter((id) => id !== 'efectivo').sort((a, b) => valor(b) - valor(a))[0] ?? 'efectivo';
      for (const id of elegidas) {
        if (ya.has(id)) continue; // si algo falló a la mitad, no se repiten
        await guardarCuenta(null, { nombre: bancoPorId(id).nombre, banco: id, saldo: valor(id), ultimos4: null, franquicia: null, color: null, principal: id === principal });
      }
      avisarCambio();
      seguir();
    } catch (e) {
      console.error(e);
      setError('No pude guardar. Inténtalo otra vez.');
    } finally { setOcupado(false); }
  }

  return (
    <>
      <h1>¿Dónde tienes tu plata?</h1>
      <p>Toca las que uses y pon cuánto hay hoy. Si no te acuerdas, déjalo vacío: lo cambias después.</p>
      <ul className="bien-cuentas">
        {elegidas.map((id) => (
          <li key={id}>
            <SelloBanco b={bancoPorId(id)} chico />
            <label>
              <b>{bancoPorId(id).nombre}</b>
              <span>$ <input inputMode="numeric" placeholder="0" value={montos[id]} onChange={(e) => { const v = conPuntos(e.currentTarget.value); setMontos((m) => ({ ...m, [id]: v })); }} aria-label={`Cuánto hay en ${bancoPorId(id).nombre}`} /></span>
            </label>
            <button className="enlace" onClick={() => quitar(id)}>Quitar</button>
          </li>
        ))}
      </ul>
      <div className="bien-bancos">
        {COMUNES.filter((id) => !(id in montos)).map((id) => (
          <button key={id} className="chip" onClick={() => poner(id)}><Plus size={14} aria-hidden /> {bancoPorId(id).nombre}</button>
        ))}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="btn primario grande" disabled={ocupado || !elegidas.length} onClick={guardar}>{ocupado ? 'Guardando…' : 'Continuar'} <ArrowRight size={18} aria-hidden /></button>
      <p className="sub">Tarjetas de crédito, préstamos y otros bancos los agregas cuando quieras en Billetera.</p>
    </>
  );
}

function Permiso({ terminar }: { terminar: () => void }) {
  const { e } = useApp();
  const app = appNativa();
  const dado = Boolean(e?.permiso);
  return (
    <>
      <span className="conexion-ico verde bien-ico" aria-hidden>{dado ? <Check size={28} /> : <Bell size={28} />}</span>
      <h1>{dado ? 'Listo, ya leo tus compras' : 'Que tus compras se anoten solas'}</h1>
      {dado ? (
        <p>Cuando tu banco te avise de un pago, aparece aquí. Si tengo dudas, te pregunto antes de anotar.</p>
      ) : (
        <>
          <p>Dale permiso a Pilas para leer notificaciones: en la lista que se abre, activa <b>Pilas</b> y vuelve.</p>
          <button className="btn primario grande" onClick={() => app?.abrirPermiso()}>Dar permiso</button>
          <p className="nota">
            ¿Dice <i>Configuración restringida</i>? <button className="enlace" onClick={() => app?.abrirAjustesApp()}>Abre los ajustes de la app</button>, toca ⋮ arriba a la derecha → <b>Permitir configuración restringida</b>, y vuelve a intentar.
          </p>
        </>
      )}
      <button className={dado ? 'btn primario grande' : 'enlace'} onClick={() => { if (!puedeAvisar()) pedirAvisar(); terminar(); }}>{dado ? 'Abrir Pilas' : 'Ahora no'}</button>
    </>
  );
}
