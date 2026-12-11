import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { ObsLiveOverlay } from './components/public/ObsLiveOverlay';
import { ObsStartOrderOverlay } from './components/public/ObsStartOrderOverlay';
import { OBS_START_PATH } from './utils/obsStartOrder';
import { OBS_PATH, obsClassId } from './utils/obsLive';
import { installHashNavigation } from './utils/navigation';

const root = createRoot(document.getElementById('root')!);
const path = window.location.pathname;
const startOrder = path.startsWith(OBS_START_PATH);
if (startOrder || path.startsWith(OBS_PATH)) {
  document.title = 'EquiDate | Marcador para OBS';
  document.body.style.overflow = 'hidden';
  document.body.style.backgroundColor = 'transparent';
  const preview = new URLSearchParams(window.location.search).has('vista');
  const classId = obsClassId(path, startOrder ? OBS_START_PATH : OBS_PATH);
  root.render(startOrder
    ? <ObsStartOrderOverlay key={classId} classId={classId} preview={preview} />
    : <ObsLiveOverlay key={classId} classId={classId} preview={preview} />);
} else {
  installHashNavigation();
  root.render(<App />);
}
