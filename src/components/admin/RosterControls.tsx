import { useEffect, useRef, type ReactNode } from 'react';
export const rosterButton='inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-[#123E59]/25 bg-white px-3 py-2 font-semibold text-[#123E59] hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#123E59] disabled:opacity-50';
export const rosterPrimary=rosterButton+' !bg-[#123E59] !text-white hover:!bg-[#1b536e]';
export const rosterInput='mt-1 block min-h-11 w-full rounded-lg border border-neutral-300 px-3 text-neutral-900';
export function RosterDialog({title,close,busy,children}:{title:string;close:()=>void;busy?:boolean;children:ReactNode}){
 const ref=useRef<HTMLDialogElement>(null);
 useEffect(()=>{const dialog=ref.current; if(!dialog)return; dialog.showModal();return()=>dialog.close();},[]);
 return <dialog ref={ref} aria-label={title} onCancel={e=>{e.preventDefault();if(!busy)close();}} className="fixed inset-0 z-50 m-auto max-h-[88dvh] w-[calc(100%-2rem)] max-w-3xl overflow-auto rounded-2xl border border-neutral-200 bg-white p-4 shadow-xl backdrop:bg-black/55 sm:p-6">
   <div className="mb-4 flex flex-wrap items-center justify-between gap-2"><h2 className="text-xl font-bold text-[#123E59]">{title}</h2><button type="button" className={rosterButton} onClick={close} disabled={busy}>Cerrar</button></div>{children}
 </dialog>;
}
