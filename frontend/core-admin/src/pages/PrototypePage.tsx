import { useEffect, useRef, type MouseEvent } from 'react';
import { MODALS, PAGES, ACTIONS, getState, setCurrent } from '../prototype/engine.generated.js';

/**
 * Renders a page body from the extracted prototype (static demo data) and routes its
 * data-go / data-act clicks through React Router and the prototype's action handlers.
 */
export function PrototypePage({ id, params, tick, onGo }: { id: string; params: Record<string, unknown>; tick: number; onGo: (id: string, p: Record<string, unknown>) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const page = PAGES[id];
  const key = id + JSON.stringify(params);

  useEffect(() => {
    setCurrent(id, params);
    ref.current?.closest('.ct')?.scrollTo(0, 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && getState().modal) ACTIONS.close({});
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const onClick = (e: MouseEvent<HTMLDivElement>) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-go],[data-act]');
    if (!el || (el as HTMLButtonElement).disabled) return;
    e.preventDefault();
    const p = el.dataset.p ? (JSON.parse(el.dataset.p) as Record<string, unknown>) : {};
    if (el.dataset.act) ACTIONS[el.dataset.act]?.(p);
    else if (el.dataset.go) onGo(el.dataset.go, p);
  };

  // Rendered on every tick: prototype actions mutate shared state and ask for a redraw.
  void tick;
  const body = page.r(params);
  const m = (params.modal as string | undefined) ?? getState().modal;
  const modal = m && MODALS[m] ? MODALS[m](params) : '';

  return <div ref={ref} onClick={onClick} style={{ display: 'contents' }} dangerouslySetInnerHTML={{ __html: body + modal }} />;
}
