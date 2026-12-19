import type { ReactNode } from 'react';
import type { BinomialSponsor } from '../../utils/binomialSponsors';

export function BinomialSponsorLogos({ logos, prominent = false }: {
  logos?: readonly BinomialSponsor[];
  prominent?: boolean;
}) {
  if (!logos?.length) return null;
  return <span role="group" aria-label="Sponsors del binomio"
    className="flex max-w-[38%] shrink-0 flex-wrap items-center justify-end gap-1">
    {logos.map(logo => <span key={logo.id} title={logo.name}
      className={`flex shrink-0 items-center justify-center overflow-hidden rounded border border-neutral-200 bg-white p-0.5 ${prominent ? 'h-9 w-9 sm:h-10 sm:w-10' : 'h-7 w-7 sm:h-8 sm:w-8'}`}>
      <img src={logo.image_url} alt={logo.name} loading={prominent ? undefined : 'lazy'} decoding="async"
        referrerPolicy="no-referrer" className="h-full w-full object-contain" />
    </span>)}
  </span>;
}

export function BinomialWithSponsors({ children, logos, prominent = false }: { children: ReactNode; logos?: readonly BinomialSponsor[]; prominent?: boolean }) {
  if (!logos?.length) return <>{children}</>;
  return <span className="flex min-w-0 items-center justify-between gap-2">
    <span className="block min-w-0 flex-1 [overflow-wrap:anywhere]">{children}</span>
    <BinomialSponsorLogos logos={logos} prominent={prominent}/>
  </span>;
}
