export function LiveTrackStatus({ maintenance, current, stopped }: {
  maintenance: boolean;
  stopped?: boolean;
  current?: { rider: string; horse: string };
}) {
  return <section aria-live="polite" aria-atomic="true" className="rounded-xl border border-neutral-200 bg-rose-50 px-3 py-4 sm:px-5">
    <h2 className="font-display text-lg font-extrabold text-[#123E59]">{stopped ? 'Prueba detenida' : maintenance ? 'Acondicionamiento de pista' : 'En pista'}</h2>
    {maintenance ? <p className="text-sm text-neutral-600">La prueba está en pausa.</p> :
      current ? <p className="uppercase mt-1 font-bold text-[#123E59]">{current.rider} · {current.horse}</p> :
      <p className="text-sm text-neutral-600">Sin binomio en pista.</p>}
  </section>;
}
