import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { ObsLiveOverlay } from './components/public/ObsLiveOverlay';
import { OBS_PATH, obsClassId } from './utils/obsLive';
import { installHashNavigation } from './utils/navigation';

const root = createRoot(document.getElementById('root')!);
if (window.location.pathname.startsWith(OBS_PATH)) {
  document.title = 'EquiDate | Marcador para OBS';
  document.body.style.overflow = 'hidden';
  document.body.style.backgroundColor = 'transparent';
  root.render(<ObsLiveOverlay classId={obsClassId(window.location.pathname)} preview={new URLSearchParams(window.location.search).has('vista')} />);
} else {
  installHashNavigation();
  root.render(<App />);
}
