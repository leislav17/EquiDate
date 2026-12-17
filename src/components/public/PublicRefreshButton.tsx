import { RefreshCw } from 'lucide-react';
import './publicListZoom.css';

export function PublicRefreshButton({ onRefresh, refreshing, disabled }: {
  onRefresh: () => void;
  refreshing: boolean;
  disabled: boolean;
}) {
  return <div className="public-refresh-control">
    <button type="button" aria-label="Actualizar" title="Actualizar" aria-busy={refreshing}
      disabled={disabled || refreshing} onClick={onRefresh}>
      <RefreshCw size={19} aria-hidden="true" className={refreshing ? 'motion-safe:animate-spin' : undefined} />
    </button>
    <span role="status" className="sr-only">{refreshing ? 'Actualizando…' : ''}</span>
  </div>;
}
