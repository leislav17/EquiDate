import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { ObsLiveOverlay } from './components/public/ObsLiveOverlay';
import { ObsStartOrderOverlay } from './components/public/ObsStartOrderOverlay';
import { ObsEntryOverlay } from './components/public/ObsEntryOverlay';
import { OBS_ENTRY_PATH } from './utils/obsEntry';
import { OBS_FULL_RESULTS_PATH, OBS_START_PATH } from './utils/obsStartOrder';
import { OBS_PATH, obsClassId } from './utils/obsLive';
import { installHashNavigation } from './utils/navigation';

const root = createRoot(document.getElementById('root')!);
const path = window.location.pathname;
const startOrder = path.startsWith(OBS_START_PATH);
const fullResults = path.startsWith(OBS_FULL_RESULTS_PATH);
const entryOverlay = path.startsWith(OBS_ENTRY_PATH);
if (entryOverlay || startOrder || fullResults || path.startsWith(OBS_PATH)) {
  document.title = 'EquiDate | Marcador para OBS';
  document.body.style.overflow = 'hidden';
  document.body.style.backgroundColor = 'transparent';
  const preview = new URLSearchParams(window.location.search).has('vista');
  const classId = obsClassId(path, entryOverlay ? OBS_ENTRY_PATH : startOrder ? OBS_START_PATH : fullResults ? OBS_FULL_RESULTS_PATH : OBS_PATH);
  root.render(entryOverlay ? <ObsEntryOverlay key={classId} classId={classId} preview={preview} /> : (startOrder || fullResults)
    ? <ObsStartOrderOverlay key={classId} classId={classId} preview={preview} fullResults={fullResults} />
    : <ObsLiveOverlay key={classId} classId={classId} preview={preview} />);
} else {
  installHashNavigation();
  root.render(<App />);
}
