import type { ReactNode } from 'react';
import type { BinomialSponsor } from '../../utils/binomialSponsors';

export function BinomialSponsorLogos({ logos, prominent = false }: {
  logos?: readonly BinomialSponsor[];
  prominent?: boolean;
}) {
  if (!logos?.length) return null;
  return <span role="group" aria-label="Sponsors del binomio"
    className="flex max-w-[45%] shrink-0 flex-wrap items-center justify-end gap-1">
    {logos.map(logo => <span key={logo.id} title={logo.name}
      className={`flex aspect-square max-w-full shrink-0 items-center justify-center overflow-hidden rounded-md border border-neutral-200 bg-white p-1 ${prominent ? 'w-16 sm:w-[4.5rem]' : 'w-[3.75rem] sm:w-16'}`}>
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
