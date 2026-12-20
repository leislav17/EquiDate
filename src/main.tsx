import { PrivateRiderPortal } from './components/public/PrivateRiderPortal';
import { CompetitionLabelsProvider } from './components/CompetitionLabels';
import { PrivateRiderProfile } from './components/public/PrivateRiderProfile';
import { isPrivateRiderPortal, privateRiderSlugFromPath } from './utils/privateRiderProfile';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { ObsLiveOverlay } from './components/public/ObsLiveOverlay';
import { ObsStartOrderOverlay } from './components/public/ObsStartOrderOverlay';
import { ObsEntryOverlay } from './components/public/ObsEntryOverlay';
import { OBS_CHAMPIONSHIP_PATH, ObsChampionshipOverlay } from './components/public/ObsChampionshipOverlay';
import { OBS_ENTRY_PATH } from './utils/obsEntry';
import { OBS_FULL_RESULTS_PATH, OBS_START_PATH } from './utils/obsStartOrder';
import { OBS_PATH, obsClassId } from './utils/obsLive';
import { installHashNavigation } from './utils/navigation';

const root = createRoot(document.getElementById('root')!);
const path = window.location.pathname;
const startOrder = path.startsWith(OBS_START_PATH);
const fullResults = path.startsWith(OBS_FULL_RESULTS_PATH);
const entryOverlay = path.startsWith(OBS_ENTRY_PATH);
const championship = path.startsWith(OBS_CHAMPIONSHIP_PATH);
const privateProfileSlug = privateRiderSlugFromPath(path);
if (privateProfileSlug || isPrivateRiderPortal(path)) {
  document.title = 'EquiDate | Perfil privado';
  for (const [name,content] of [['robots','noindex, nofollow, noarchive'],['referrer','no-referrer']]) {
    const meta=document.createElement('meta');meta.name=name;meta.content=content;document.head.append(meta);
  }
  root.render(privateProfileSlug ? <PrivateRiderProfile key={privateProfileSlug} slug={privateProfileSlug}/> : <PrivateRiderPortal/>);
} else if (championship || entryOverlay || startOrder || fullResults || path.startsWith(OBS_PATH)) {
  document.title = 'EquiDate | Marcador para OBS';
  document.body.style.overflow = 'hidden';
  document.body.style.backgroundColor = 'transparent';
  const params = new URLSearchParams(window.location.search);
  const preview = params.has('vista');
  const classId = obsClassId(path, championship ? OBS_CHAMPIONSHIP_PATH : entryOverlay ? OBS_ENTRY_PATH : startOrder ? OBS_START_PATH : fullResults ? OBS_FULL_RESULTS_PATH : OBS_PATH);
  root.render(championship ? <ObsChampionshipOverlay key={classId} classId={classId} preview={preview} simulate={params.has('simular')} />
    : entryOverlay ? <ObsEntryOverlay key={classId} classId={classId} preview={preview} />
    : startOrder ? <CompetitionLabelsProvider><ObsStartOrderOverlay key={classId} classId={classId} preview={preview} /></CompetitionLabelsProvider>
    : fullResults ? <ObsStartOrderOverlay key={classId} classId={classId} preview={preview} fullResults />
    : <ObsLiveOverlay key={classId} classId={classId} preview={preview} />);
} else {
  installHashNavigation();
  root.render(<App />);
}
