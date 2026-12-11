import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, X } from 'lucide-react';
import { playbackRates } from '../lib/ttsPreferences';

export const speedOptions = playbackRates.map(rate => ({
  value: String(rate), label: (rate === 1 ? '1.0' : String(rate)) + '×',
}));

type Props = {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
  compact?: boolean;
};

export function PodcastPicker({ label, value, options, onChange, compact }: Props) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  function close() {
    if (window.history.state?.podcastPicker === id) window.history.back();
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }
  useEffect(() => {
    if (!open) return;
    const back = () => { setOpen(false); trigger.current?.focus({ preventScroll: true }); };
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); close(); }
      if (event.key === 'Tab') {
        const buttons = panel.current?.querySelectorAll<HTMLButtonElement>('button');
        if (!buttons?.length) return;
        const first = buttons[0], last = buttons[buttons.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    };
    window.addEventListener('popstate', back);
    window.addEventListener('keydown', key);
    return () => { window.removeEventListener('popstate', back); window.removeEventListener('keydown', key); };
  }, [open, id]);
  useLayoutEffect(() => {
    if (!open) return;
    function place() {
      const box = trigger.current?.getBoundingClientRect(), el = panel.current;
      if (!box || !el) return;
      const above = box.top - 12, below = innerHeight - box.bottom - 12;
      const up = below < el.scrollHeight + 8 && above > below;
      el.style.maxHeight = Math.max(80, (up ? above : below) - 8) + 'px';
      el.style.top = (up ? box.top - el.offsetHeight - 6 : box.bottom + 6) + 'px';
      el.style.left = Math.max(8, Math.min(compact ? box.right - el.offsetWidth : box.left, innerWidth - el.offsetWidth - 8)) + 'px';
    }
    place();
    panel.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus({ preventScroll: true });
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => { window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true); };
  }, [open, compact]);

  return <>
    <button ref={trigger} type="button" aria-label={label} aria-haspopup="dialog" aria-expanded={open}
      className={'inline-flex min-h-10 items-center justify-between gap-2 rounded-full px-3 text-sm font-medium text-[#655389] [.dark_&]:text-[#D6BCFA] ' +
        (compact ? 'tabular-nums hover:bg-violet-500/10' : 'bg-[#F0EDF5] [.dark_&]:bg-white/8')}
      onClick={() => { if (open) return close(); window.history.pushState({ ...window.history.state, podcastPicker: id }, ''); setOpen(true); }}>
      {options.find(o => o.value === value)?.label}<ChevronDown size={14} aria-hidden="true" />
    </button>
    {open && createPortal(<div className="fixed inset-0 z-[200] bg-black/10" onClick={close}>
      <div role="dialog" aria-modal="true" aria-label={label} ref={panel} onClick={e => e.stopPropagation()}
        className={'fixed overflow-y-auto overscroll-contain rounded-2xl border border-black/5 bg-white p-2 text-gray-800 shadow-xl [.dark_&]:border-white/10 [.dark_&]:bg-[#232326] [.dark_&]:text-gray-100 ' + (compact ? 'w-36' : 'w-52')}>
        {!compact && <div className="flex items-center justify-between px-2 text-xs text-gray-500 [.dark_&]:text-gray-400">
          {label}<button aria-label="关闭" className="rounded-full p-2" onClick={close}><X size={15} /></button>
        </div>}
        {options.map(o => <button key={o.value} type="button" aria-pressed={o.value === value}
          className={'flex min-h-10 w-full items-center justify-between rounded-xl px-3 text-sm ' + (o.value === value ? 'bg-[#F0EDF7] text-[#694E92] [.dark_&]:bg-white/10 [.dark_&]:text-[#D6BCFA]' : '')}
          onClick={() => { onChange(o.value); close(); }}>{o.label}{o.value === value && <Check size={15} />}</button>)}
      </div>
    </div>, document.body)}
  </>;
}
