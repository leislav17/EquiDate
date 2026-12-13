import { Play } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useEquestrian } from '../../context/EquestrianContext';
import { CompetitionDay } from '../../types/equestrian';
import { getYouTubeId, transmissionLabel } from '../../utils/schedule';

export function useTransmissionLabel(day: CompetitionDay) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30000);
    return () => window.clearInterval(timer);
  }, []);
  return transmissionLabel(day.date, day.timeZone, now);
}

export function TransmissionButton({ day, arenaId }: { day: CompetitionDay; arenaId?: string }) {
  const { streams, arenaError } = useEquestrian();
  const label = useTransmissionLabel(day);
  const youtubeUrl = arenaId
    ? streams.find(stream => stream.dayId === day.id && stream.arenaId === arenaId)?.youtubeUrl
    : arenaError ? day.youtubeUrl : undefined;
  if (!youtubeUrl || !getYouTubeId(youtubeUrl)) return null;

  return <a href={`#transmission/${day.id}${arenaId ? '/' + arenaId : ''}`}
    className="flex w-full items-center justify-center gap-2 min-h-12 px-4 py-3 rounded-xl bg-[#123E59] text-white text-xs font-bold hover:bg-[#0e3247]">
    <Play className="w-4 h-4 shrink-0" aria-hidden="true" />{label}
  </a>;
}
