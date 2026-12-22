import { useContext, useState } from 'react';
import { TransmissionShareContext } from './TransmissionShareContext';
import { transmissionPath } from '../../utils/transmissionNavigation';
import { Link2 } from 'lucide-react';
import type { ClassView } from './ClassViewSelector';

export function ClassShareButton({ view, classId, event }: {
  view: ClassView; classId: string; event?: { id: string; slug?: string };
}) {
  const [copied, setCopied] = useState(false);
  const transmission = useContext(TransmissionShareContext);
  if (!event) return null;

  const share = async () => {
    const path = transmission
      ? transmissionPath(event,{...transmission,selection:{kind:view,id:classId}})
      : '/' + encodeURIComponent(event.slug || event.id) + '/' + view + '/' + encodeURIComponent(classId);
    const url = new URL(path, window.location.origin).href;
    setCopied(false);
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ url });
        return;
      } catch (error) {
        if (error && typeof error === 'object' && 'name' in error && error.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      window.prompt('Copiá el enlace', url);
    }
  };

  return <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-2">
    <span role="status" className="text-sm text-neutral-700 empty:sr-only">{copied ? 'Enlace copiado' : ''}</span>
    <button type="button" onClick={share} className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-neutral-200 px-3 text-sm font-bold text-[#123E59]">
      <Link2 size={16} aria-hidden="true" />Compartir
    </button>
  </div>;
}
