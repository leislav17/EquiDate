// Respond to the width of the column, not the screen: the live can be embedded beside a video.
const labels = {
  faults: { full: 'Faltas', compact: 'F', accessible: 'Faltas' },
  time: { full: 'Tiempo', compact: 'T', accessible: 'Tiempo en segundos' },
  total: { full: 'Total de faltas', compact: 'T', accessible: 'Total de faltas' },
} as const;

export function LiveMetricHeading({ metric }: { metric: keyof typeof labels }) {
  const item = labels[metric];
  const visibility = metric === 'time' ? ['@min-[5rem]:hidden', '@min-[5rem]:inline']
    : metric === 'total' ? ['@min-[7rem]:hidden', '@min-[7rem]:inline']
    : ['@min-[3.25rem]:hidden', '@min-[3.25rem]:inline'];
  return <span className="@container block min-w-0" title={item.accessible}>
    <span className="sr-only">{item.accessible}</span>
    <span aria-hidden="true" className="whitespace-nowrap">
      <span className={visibility[0]}>{item.compact}</span>
      <span className={`hidden ${visibility[1]}`}>{item.full}</span>
      {metric === 'time' && <> <span className="normal-case">(s)</span></>}
    </span>
  </span>;
}

const compactStageLabels: Readonly<Record<string, string>> = {
  'Recorrido inicial': 'RI',
  Recorrido: 'RI',
  Desempate: 'D',
  'Recorrido 1': 'R1',
  'Recorrido 2': 'R2',
  'Fase 1': 'F1',
  'Fase 2': 'F2',
};

export function LiveStageHeading({ label }: { label: string }) {
  const compact = compactStageLabels[label];
  if (!compact) return <>{label}</>;

  return <span className="@container block min-w-0" title={label}>
    <span className="sr-only">{label}</span>
    <span aria-hidden="true" className="whitespace-nowrap @min-[6rem]:hidden">{compact}</span>
    <span aria-hidden="true" className="hidden whitespace-nowrap @min-[6rem]:inline">{label}</span>
  </span>;
}
