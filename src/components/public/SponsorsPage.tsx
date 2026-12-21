import React, { useEffect, useMemo, useState } from 'react';
import { ArrowUpRight, Image as ImageIcon } from 'lucide-react';
import { useEquestrian } from '../../context/EquestrianContext';
import { SponsorItem } from '../../types/equestrian';
import {
  directorySponsorGrid,
  groupSponsorsByCategory,
  resolveDirectorySponsors,
  safeSponsorUrl,
} from '../../utils/sponsors';

const SponsorDirectoryCard: React.FC<{ sponsor: SponsorItem }> = ({ sponsor }) => {
  const hasLink = safeSponsorUrl(sponsor.targetUrl);
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [sponsor.imageUrl]);

  const cardContent = (
    <article
      className={`relative flex h-full w-full min-w-0 flex-col overflow-hidden rounded-xl border border-neutral-200 bg-white transition-colors duration-150 sm:rounded-2xl ${
        hasLink ? 'group hover:border-[#123E59]/55' : ''
      }`}
    >
      {hasLink && (
        <ArrowUpRight
          className="absolute right-2 top-2 h-3.5 w-3.5 text-neutral-400 group-hover:text-[#123E59] sm:right-3 sm:top-3 sm:h-4 sm:w-4"
          aria-hidden="true"
        />
      )}
      <div className="flex h-24 items-center justify-center bg-white px-2 py-3 sm:h-36 sm:px-5">
        {imgFailed ? (
          <ImageIcon className="h-8 w-8 text-neutral-300" aria-hidden="true" />
        ) : (
          <img
            src={sponsor.imageUrl}
            alt={sponsor.name}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="block h-auto w-auto max-h-full max-w-full rounded-xl object-contain sm:rounded-2xl"
          />
        )}
      </div>
      <div className="mx-2.5 flex min-h-[3.75rem] flex-1 flex-col items-center justify-start border-t border-neutral-100 px-0.5 py-2 text-center sm:mx-3 sm:min-h-[3.5rem] sm:py-2.5">
        <h3 className="w-full break-words text-[11px] font-bold leading-tight text-[#123E59] sm:text-sm">
          {sponsor.name}
        </h3>
        {sponsor.subtitle && (
          <p className="mt-1 w-full break-words text-[10px] leading-tight text-neutral-600 sm:text-xs">
            {sponsor.subtitle}
          </p>
        )}
      </div>
    </article>
  );

  if (hasLink) {
    return (
      <a
        href={sponsor.targetUrl}
        target="_blank"
        rel="noopener noreferrer sponsored"
        aria-label={`${sponsor.name} — Visitar sitio del sponsor`}
        className="block h-full w-full min-w-0 rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-[#123E59] sm:rounded-2xl"
      >
        {cardContent}
      </a>
    );
  }

  return cardContent;
};

export const SponsorsPage: React.FC = () => {
  const { sponsors, sponsorsAvailable, sponsorsError, sponsorCategories, isLoading } = useEquestrian();
  const [category, setCategory] = useState('');

  const items = useMemo(() => {
    if (!sponsorsAvailable || sponsors.length === 0) return [];
    return resolveDirectorySponsors(sponsors);
  }, [sponsors, sponsorsAvailable]);

  const groups = useMemo(
    () => groupSponsorsByCategory(items, sponsorCategories),
    [items, sponsorCategories]
  );
  const selected = groups.some(group => (group.category?.id ?? '__uncategorized__') === category)
    ? category : '';
  const visible = useMemo(() => directorySponsorGrid(groups, selected), [groups, selected]);

  return (
    <section className="equidate-container py-6 sm:py-8">
      <header className="flex flex-col items-start gap-4 sm:flex-row sm:justify-between sm:gap-6">
        <div className="max-w-2xl">
          <h1 className="text-2xl sm:text-3xl font-bold text-[#123E59]">Sponsors EquiDate</h1>
          <p className="mt-1.5 text-sm sm:text-base text-neutral-600">
            Marcas y servicios del sector ecuestre que acompañan la plataforma.
          </p>
        </div>
        {groups.length > 1 && (
          <label className="shrink-0">
            <span className="sr-only">Filtrar sponsors por rubro</span>
            <select
              value={selected}
              onChange={event => setCategory(event.target.value)}
              className="min-h-10 max-w-full rounded-lg border border-neutral-200 bg-white px-3 py-2 text-xs font-medium text-[#123E59] focus-visible:ring-2 focus-visible:ring-[#123E59] sm:text-sm"
            >
              <option value="">Todos los rubros</option>
              {groups.map(group => (
                <option key={group.category?.id ?? '__uncategorized__'} value={group.category?.id ?? '__uncategorized__'}>
                  {group.category?.name ?? 'Otros'}
                </option>
              ))}
            </select>
          </label>
        )}
      </header>

      {sponsorsError && (
        <p role="alert" className="mt-4 text-sm text-red-700">{sponsorsError}</p>
      )}

      {isLoading ? (
        <p role="status" className="mt-6 text-sm text-neutral-500">Cargando sponsors…</p>
      ) : visible.length === 0 ? (
        <p className="mt-6 text-sm text-neutral-500">Todavía no hay sponsors publicados.</p>
      ) : (
        <div className="mt-5 grid auto-rows-fr grid-cols-2 gap-3 min-[360px]:grid-cols-3 sm:mt-6 sm:gap-4 lg:grid-cols-4 xl:grid-cols-5">
          {visible.map(sponsor => <SponsorDirectoryCard key={sponsor.id} sponsor={sponsor} />)}
        </div>
      )}
    </section>
  );
};
