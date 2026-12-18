import { useEffect, useState } from 'react';
import { isSupabaseConfigured, supabase } from '../../lib/supabase';
import './ObsChampionshipOverlay.css';

export const OBS_CHAMPIONSHIP_PATH = '/obs/campeonato/';

type Pair = { rider: string; horse: string };
type Podium = { champion: Pair; runner_up: Pair; third: Pair; category?:string };
type View =
  | { status: 'loading' | 'unpublished' | 'unavailable' }
  | { status: 'published'; podium: Podium };

const slots = [
  ['champion', 'CAMPEÓN'],
  ['runner_up', 'SUBCAMPEÓN'],
  ['third', 'TERCERO'],
] as const;
const mock: Podium = {
  category: 'PRIMERA',
  champion: { rider: 'Lucía Ferrer', horse: 'Malacara Lucero' },
  runner_up: { rider: 'Julián Vega', horse: 'Cornet del Valle' },
  third: { rider: 'Martina Rojas', horse: 'Solaguayre Ámbar' },
};
const demoPodia:Podium[] = [mock,{
  category:'SEGUNDA',
  champion:{ rider:'Ana Luna', horse:'Cometa' },
  runner_up:{ rider:'Vera Paz', horse:'Estrella' },
  third:{ rider:'Alma Rey', horse:'Lucero' },
}];
const TEST_PROJECT = 'https://slophgtrynlfesjonbzf.supabase.co';
const REFRESH_MS = 10_000;
const REQUEST_TIMEOUT_MS = 8_000;

function decodePodium(value: unknown): Podium | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  const readPair = (key: keyof Podium): Pair | null => {
    const pair = record[key];
    if (!pair || typeof pair !== 'object') return null;
    const { rider, horse } = pair as Record<string, unknown>;
    if (typeof rider !== 'string' || !rider.trim() || typeof horse !== 'string' || !horse.trim()) return null;
    return { rider: rider.trim(), horse: horse.trim() };
  };
  const champion = readPair('champion');
  const runner_up = readPair('runner_up');
  const third = readPair('third');
  return champion && runner_up && third ? { champion, runner_up, third, category:typeof record.category==='string'?record.category:undefined } : null;
}

export function ObsChampionshipOverlay({
  classId, preview, simulate,
}: { classId: string | null; preview: boolean; simulate: boolean }) {
  const demo = !!classId && preview && simulate
    && import.meta.env.VITE_SUPABASE_URL?.replace(/\/$/, '') === TEST_PROJECT;
  const configured = isSupabaseConfigured();
  const [view, setView] = useState<View>({ status: 'loading' });
  const [demoCategory,setDemoCategory]=useState(0);

  useEffect(() => {
    if (demo || !configured || !classId) return;
    let active = true;
    let controller: AbortController | undefined;
    let next: number | undefined;
    async function refresh() {
      controller = new AbortController();
      const timeout = window.setTimeout(() => controller?.abort(), REQUEST_TIMEOUT_MS);
      try {
        const { data, error } = await supabase
          .rpc('equidate_championship_obs', { target_class: classId })
          .abortSignal(controller.signal);
        if (!active) return;
        if (error) {
          setView({ status: 'unavailable' });
        } else if (data == null) {
          setView({ status: 'unpublished' });
        } else {
          const podium = decodePodium(data);
          setView(podium ? { status: 'published', podium } : { status: 'unavailable' });
        }
      } catch {
        if (active) setView({ status: 'unavailable' });
      } finally {
        window.clearTimeout(timeout);
        if (active) next = window.setTimeout(refresh, REFRESH_MS);
      }
    }
    void refresh();
    return () => {
      active = false;
      controller?.abort();
      if (next != null) window.clearTimeout(next);
    };
  }, [classId, configured, demo]);

  const podium = demo ? demoPodia[demoCategory] : view.status === 'published' ? view.podium : null;
  if (!podium) {
    if (!preview) return null;
    const message = !classId ? 'El enlace de esta prueba no es válido.'
      : !configured || view.status === 'unavailable' ? 'No se pudo consultar el resultado del campeonato. El marcador se oculta en OBS.'
      : view.status === 'unpublished' ? 'El resultado del campeonato aún no está publicado. El marcador se oculta en OBS.'
      : 'Consultando el resultado del campeonato…';
    return <p className="obs-championship__status" role="status">{message}</p>;
  }

  return <main className="obs-championship" aria-labelledby="obs-championship-title">
    {demo && <div className="obs-championship__demo">Vista de prueba · Datos ficticios
      <label className="ml-3">Categoría <select className="ml-1 rounded bg-white px-2 py-1 text-[#123e59]"
        value={demoCategory} onChange={e=>setDemoCategory(Number(e.target.value))}>
        {demoPodia.map((item,index)=><option key={item.category} value={index}>{item.category}</option>)}
      </select></label>
    </div>}
    <aside className="obs-championship__cta">
      <img className="obs-championship__logo" src="/equidate-logo.png" alt="EquiDate" />
      <p>Ingresá a <strong>www.equidate.com.ar</strong> para ver los resultados completos de la prueba.</p>
      <img className="obs-championship__qr" src="/equidate-qr-bordo.svg" alt="Código QR de EquiDate" />
    </aside>
    <section className="obs-championship__band">
      <h1 id="obs-championship-title">RESULTADO DEL CAMPEONATO{podium.category&&<span className="obs-championship__category">{podium.category}</span>}</h1>
      <ol className="obs-championship__podium">
        {slots.map(([slot, label]) => {
          const { rider, horse } = podium[slot];
          return <li className="obs-championship__place" key={slot}>
            <h2>{label}</h2>
            <p className="obs-championship__rider">{rider}</p>
            <p className="obs-championship__horse">{horse}</p>
          </li>;
        })}
      </ol>
    </section>
  </main>;
}
