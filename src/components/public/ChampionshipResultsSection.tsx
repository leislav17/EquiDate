import { useEffect, useState } from 'react';
import { Trophy, ChevronDown } from 'lucide-react';
import { publicReadClient } from '../../lib/supabase';
import { championshipPlaqueData, championshipPosition } from '../../utils/resultPlaque';
import { ClubCategoryLine } from '../CompetitionLabels';
import { PlaqueDownload } from './ResultsView';
import { compareChampionships } from '../../utils/championshipOrder';

type ChampionshipEntry={position:number;rider:string;horse:string;club?:string|null};
type ChampionshipResult={id:string;title:string;category:string;height_label:string|null;entries:ChampionshipEntry[]};

export function ChampionshipResultsSection({eventId}:{eventId:string}){
  const [results,setResults]=useState<ChampionshipResult[]>([]);
  useEffect(()=>{
    const abort=new AbortController();
    void (async()=>{
      const {data,error}=await publicReadClient().from('championship_results')
        .select('id,title,category,height_label,entries')
        .eq('event_id',eventId).eq('published',true).order('title').order('category').abortSignal(abort.signal);
      if(!abort.signal.aborted&&!error&&data)setResults((data as ChampionshipResult[]).sort(compareChampionships));
    })();
    return ()=>abort.abort();
  },[eventId]);

  if(!results.length)return null;
  return <section aria-labelledby="championship-results-heading" className="my-7 space-y-3">
    <h2 id="championship-results-heading" className="flex items-center gap-2 font-display text-xl font-black text-[#123E59]">
      <Trophy aria-hidden="true" size={23}/>Resultados de campeonatos
    </h2>
    {results.map(row=><details key={row.id} className="group rounded-2xl border border-neutral-200 bg-white">
      <summary className="list-none flex min-h-12 cursor-pointer items-center justify-between gap-2 px-4 py-3 font-bold text-[#123E59] [&::-webkit-details-marker]:hidden">
        <span>{[row.title,row.height_label,row.category].filter(Boolean).join(' · ')}</span>
        <ChevronDown aria-hidden="true" size={18} className="shrink-0 group-open:rotate-180"/>
      </summary>
      <div className="border-t border-neutral-200 px-3 pb-3">
        <table className="w-full table-fixed text-left text-sm">
          <thead><tr><th scope="col" className="w-[37%] py-2 sm:w-44">Puesto</th><th scope="col">Jinete y caballo</th><th scope="col" className="w-12"><span className="sr-only">Descargar placa</span></th></tr></thead>
          <tbody className="divide-y divide-neutral-100">
            {[...row.entries].sort((a,b)=>a.position-b.position).map((entry,index)=>{
              const plaque=championshipPlaqueData(row,entry);
              return <tr key={index} className="border-t border-neutral-100">
                <td className="break-words pr-1 font-extrabold text-[#A61E4D]">{championshipPosition(entry.position)}</td>
                <td className="break-words py-2"><p className="font-bold text-[#123E59]">{entry.rider}</p><p className="italic">{entry.horse}</p>
                  {entry.club&&<p className="text-xs text-neutral-600"><ClubCategoryLine club={entry.club}/></p>}</td>
                <td>{plaque&&<PlaqueDownload plaque={plaque} standalone/>}</td>
              </tr>;
            })}
          </tbody>
        </table>
      </div>
    </details>)}
  </section>;
}
