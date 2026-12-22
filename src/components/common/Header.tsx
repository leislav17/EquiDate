import React, { useEffect, useRef, useState } from 'react';
import { useEquestrian } from '../../context/EquestrianContext';
import { ArrowLeft, ChevronDown, Menu, UserRound } from 'lucide-react';
import type { EventDiscipline } from '../../types/equestrian';
import { disciplineLabels } from '../../utils/disciplines';
import { navigate } from '../../utils/navigation';
import { accountModules,accountRole } from '../../utils/accountNavigation';
import { HeaderSearchLink, PublicHeaderMenu } from './PublicHeaderNavigation';
import { EquiDateHeaderLogo } from './EquiDateHeaderLogo';

export const Header: React.FC<{ discipline?: EventDiscipline; unpinOnMobile?: boolean }> = ({ discipline, unpinOnMobile = false }) => {
  const { activeView, setActiveView, isAdmin, session, logoutAdmin, routeLocation } = useEquestrian();
  const [open, setOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const userMenu = useRef<HTMLDivElement>(null);
  const hasAccount = Boolean(session?.user);
  const role = accountRole(isAdmin, session?.user?.app_metadata);
  const modules = accountModules(role);
  const accountButton = useRef<HTMLButtonElement>(null);
  const [signingOut, setSigningOut] = useState(false);
  useEffect(() => { setOpen(false); setUserMenuOpen(false); }, [routeLocation, session?.user?.id]);
  useEffect(() => {
    if (!userMenuOpen) return;
    const closeOutside = (event: PointerEvent) => { if (!userMenu.current?.contains(event.target as Node)) setUserMenuOpen(false); };
    const closeEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') { setUserMenuOpen(false); accountButton.current?.focus(); } };
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('keydown', closeEscape);
    return () => { document.removeEventListener('pointerdown', closeOutside); document.removeEventListener('keydown', closeEscape); };
  }, [userMenuOpen]);
  const signOut = async (destination?: 'admin') => {
    if (signingOut) return;
    setSigningOut(true);
    try { await logoutAdmin(destination); setOpen(false); setUserMenuOpen(false); }
    catch { window.alert('No pudimos cerrar la sesión. Reintentá.'); }
    finally { setSigningOut(false); }
  };
  const go = (url: string) => {
    setOpen(false);
    navigate(url);
    window.scrollTo(0, 0);
  };
  return <header className={`${unpinOnMobile ? 'relative lg:sticky' : 'sticky'} top-0 z-40 shrink-0 bg-[#123E59] text-white shadow-sm border-b ${discipline && discipline !== 'training' ? 'border-neutral-200/90' : 'border-[#0e3247]'}`}>
    <div className="relative equidate-container h-16 flex items-center justify-between">
      <button type="button" aria-label="Abrir menú" aria-expanded={open} aria-controls="main-menu" onClick={() => { setUserMenuOpen(false); setOpen(true); }} className="min-h-11 min-w-11 flex items-center justify-center rounded-lg hover:bg-white/10 shrink-0"><Menu size={24} /></button>
      <button type="button" onClick={() => go('/')} title="EquiDate — Inicio" aria-label="EquiDate — Inicio" className={`${hasAccount ? 'flex-1 min-w-0 justify-center lg:absolute lg:left-1/2 lg:-translate-x-1/2' : 'absolute left-1/2 -translate-x-1/2'} min-h-11 flex items-center gap-1.5 sm:gap-3 rounded-lg focus-visible:ring-2 focus-visible:ring-white/30 hover:opacity-90`}>
        <EquiDateHeaderLogo compact={hasAccount}/>
      </button>
      <div className="ml-auto flex items-center gap-1 sm:gap-2">
        {activeView === 'public' && <HeaderSearchLink onNavigate={go}/>}
        {hasAccount && <div ref={userMenu} className="relative">
          <button type="button" ref={accountButton} aria-label={`Cuenta de ${session?.user?.email || 'EquiDate'}`} aria-expanded={userMenuOpen} aria-controls="account-user-menu" onClick={() => setUserMenuOpen(value => !value)} className="min-h-11 flex items-center gap-1 px-1 sm:px-2 rounded-lg text-xs font-bold hover:bg-white/10">
            <UserRound className="w-4 h-4 shrink-0" /><span className={`max-w-[65px] sm:max-w-[160px] truncate ${activeView === 'public' ? 'hidden sm:inline' : ''}`}>{session?.user?.email || 'Usuario'}</span><ChevronDown className="w-3.5 h-3.5 shrink-0" />
          </button>
          {userMenuOpen && <div id="account-user-menu" className="absolute right-0 top-full mt-1 min-w-44 bg-white text-neutral-800 border border-neutral-200 rounded-xl shadow-lg p-1 z-50">
            <button type="button" disabled={signingOut} onClick={() => void signOut('admin')} className="w-full text-left px-4 py-3 rounded-lg text-sm hover:bg-neutral-100">Cambiar de usuario</button>
            <button type="button" disabled={signingOut} onClick={() => void signOut()} className="w-full text-left px-4 py-3 rounded-lg text-sm hover:bg-neutral-100">{signingOut ? 'Cerrando sesión…' : 'Cerrar sesión'}</button>
          </div>}
        </div>}
        {activeView === 'admin' && <button type="button" onClick={() => setActiveView('public')} aria-label="Ver Sitio Público" className="min-h-11 min-w-11 flex items-center justify-center gap-1.5 px-3 rounded-lg text-xs font-bold bg-white/10 hover:bg-white/20">
          <ArrowLeft className="w-4 h-4" /><span className="hidden md:inline">Ver Sitio Público</span>
        </button>}
      </div>
    </div>
    {discipline && discipline !== 'training' && (
      <nav aria-label="Disciplinas" className="bg-white text-[#123E59] border-t border-neutral-200">
        <div className="equidate-container grid grid-cols-2">
          {(['jumping', 'dressage'] as const).map(section => (
            <a key={section} href={`/${section}`} aria-current={discipline === section ? 'page' : undefined}
              onClick={e => {
                if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                e.preventDefault();
                go(`/${section}`);
              }}
              className={`flex min-h-11 items-center justify-center border-b-2 px-2 text-sm font-bold ${discipline === section ? 'border-[#123E59]' : 'border-transparent text-neutral-600 hover:bg-neutral-50'}`}>
              {disciplineLabels[section]}
            </a>
          ))}
        </div>
      </nav>
    )}
    <PublicHeaderMenu open={open} onClose={() => setOpen(false)} onNavigate={go}
      accountItems={hasAccount ? <>
        <p className="px-3 text-xs uppercase tracking-wider text-white/60">{role === 'admin' ? 'Administración' : 'Mi cuenta'}</p>
        {modules.map(({title,url}) => <button key={url} type="button" onClick={() => go(url)}
          className="text-left min-h-12 rounded-lg px-3 hover:bg-white/10">{title}</button>)}
        <button type="button" disabled={signingOut} onClick={() => void signOut()} className="text-left min-h-12 rounded-lg px-3 hover:bg-white/10">
          {signingOut ? 'Cerrando sesión…' : 'Cerrar sesión'}
        </button>
      </> : undefined}/>
  </header>;
};
