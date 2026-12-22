import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { Menu, Search, X } from 'lucide-react';
import { PRIVATE_RIDER_PORTAL } from '../../utils/privateRiderProfile';
import { EquiDateHeaderLogo } from './EquiDateHeaderLogo';

type Navigate = (path: string) => void;
const publicLinks = [
  { path: '/', label: 'Inicio' },
  { path: '/training', label: 'Pasadas' },
  { path: PRIVATE_RIDER_PORTAL, label: 'Jinetes' },
  { path: '/informacion-util', label: 'Información útil' },
  { path: '/sponsors', label: 'Sponsors EquiDate' },
];

function followSpaLink(event: MouseEvent<HTMLAnchorElement>, path: string, onNavigate?: Navigate) {
  // The private portal is a separate document entry point in main.tsx.
  if (!onNavigate || path === PRIVATE_RIDER_PORTAL || event.button !== 0 ||
    event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  onNavigate(path);
}

export function HeaderSearchLink({onNavigate}: {onNavigate?: Navigate}) {
  return <a href="/buscar/jinetes" aria-label="Buscar jinetes" title="Buscar jinetes"
    onClick={event => followSpaLink(event, '/buscar/jinetes', onNavigate)}
    className="min-h-11 min-w-11 flex items-center justify-center rounded-lg hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-white/30 shrink-0">
    <Search size={24} aria-hidden="true" />
  </a>;
}

export function PublicHeaderMenu({open,onClose,onNavigate,accountItems}: {
  open: boolean;
  onClose: () => void;
  onNavigate?: Navigate;
  accountItems?: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!open) { dialog.current?.close(); return; }
    dialog.current?.showModal();
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = previous; };
  }, [open]);

  return <dialog id="main-menu" ref={dialog} aria-labelledby="menu-title" onCancel={onClose} onClose={onClose}
    onClick={e => { if (e.target === dialog.current) onClose(); }}
    className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none bg-black/40 p-0 backdrop:bg-transparent text-neutral-900">
    <div className="h-full w-[min(85vw,340px)] bg-[#123E59] text-white p-5 shadow-xl overflow-y-auto">
      <div className="relative flex justify-center items-center pb-5 border-b-2 border-[#A61E4D]">
        <h2 id="menu-title" className="sr-only">Menú de EquiDate</h2>
        <svg viewBox="630 761 4075 3618" className="w-20 h-20" role="img" aria-label="EquiDate">
          <image href="/equidate-symbol.png" width="5225" height="5225" />
        </svg>
        <button type="button" aria-label="Cerrar menú" onClick={onClose}
          className="absolute right-0 top-0 min-h-11 min-w-11 flex items-center justify-center rounded-lg hover:bg-white/10"><X /></button>
      </div>
      <nav aria-label="Menú principal" className="mt-6 flex flex-col gap-2">
        {accountItems}
        <p className={`px-3 text-xs uppercase tracking-wider text-white/60 ${accountItems ? 'mt-4 pt-4 border-t border-white/20' : ''}`}>Público</p>
        {publicLinks.map(({path,label}) => <a key={path} href={path}
          onClick={event => followSpaLink(event,path,onNavigate)}
          className="flex items-center text-left min-h-12 rounded-lg px-3 hover:bg-white/10">{label}</a>)}
      </nav>
    </div>
  </dialog>;
}

/** The signed-out header also works outside the contest-data provider, on the rider login entry. */
export function PublicOnlyHeader() {
  const [open,setOpen] = useState(false);
  return <header className="sticky top-0 z-40 shrink-0 bg-[#123E59] text-white shadow-sm border-b border-[#0e3247]">
    <div className="relative equidate-container h-16 flex items-center justify-between">
      <button type="button" aria-label="Abrir menú" aria-expanded={open} aria-controls="main-menu"
        onClick={() => setOpen(true)} className="min-h-11 min-w-11 flex items-center justify-center rounded-lg hover:bg-white/10 shrink-0"><Menu size={24} /></button>
      <a href="/" title="EquiDate — Inicio" aria-label="EquiDate — Inicio"
        className="absolute left-1/2 -translate-x-1/2 min-h-11 flex items-center gap-1.5 sm:gap-3 rounded-lg focus-visible:ring-2 focus-visible:ring-white/30 hover:opacity-90">
        <EquiDateHeaderLogo/>
      </a>
      <HeaderSearchLink/>
    </div>
    <PublicHeaderMenu open={open} onClose={() => setOpen(false)}/>
  </header>;
}
