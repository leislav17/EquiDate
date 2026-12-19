import type { BinomialSponsor } from '../../utils/binomialSponsors';

export function BinomialSponsorLogos({ logos, prominent = false }: {
  logos?: readonly BinomialSponsor[];
  prominent?: boolean;
}) {
  if (!logos?.length) return null;
  return <span role="group" aria-label="Sponsors del binomio"
    className={`flex w-fit max-w-full min-w-0 flex-wrap gap-1.5 ${prominent ? 'mt-2' : 'mt-1.5'}`}>
    {logos.map(logo => <span key={logo.id} title={logo.name}
      className={`flex shrink-0 items-center justify-center overflow-hidden rounded border border-neutral-200 bg-white px-1 py-0.5 ${prominent ? 'h-8 w-14 sm:h-9 sm:w-16' : 'h-6 w-10 sm:h-7 sm:w-12'}`}>
      <img src={logo.image_url} alt={logo.name} loading={prominent ? undefined : 'lazy'} decoding="async"
        referrerPolicy="no-referrer" className="h-full w-full object-contain" />
    </span>)}
  </span>;
}
