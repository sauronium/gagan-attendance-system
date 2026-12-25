'use client';
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { Icon } from './icons';

export function Tool({ icon, label, on, onClick, hint, text = true }: { icon: string; label: string; on?: boolean; onClick: () => void; hint?: string; text?: boolean }) {
  return (
    <button type="button" className="rop-tool" data-icon-only={!text || undefined} aria-pressed={on} aria-label={label} title={hint ? `${label} (${hint})` : label} onClick={onClick}>
      <Icon n={icon} />{text && <span>{label}</span>}
    </button>
  );
}

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { id: T; label: string; icon?: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="rop-seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.id} type="button" aria-pressed={o.id === value} onClick={() => onChange(o.id)}>
          {o.icon && <Icon n={o.icon} />}<span>{o.label}</span>
        </button>
      ))}
    </div>
  );
}

export function Slider({ label, value, min, max, step, unit, design, onChange }: { label: string; value: number; min: number; max: number; step: number; unit: string; design: number; onChange: (v: number) => void }) {
  const id = useId();
  const at = (v: number) => (v - min) / (max - min);
  return (
    <div className="rop-slider">
      <label htmlFor={id}>{label}</label>
      <output htmlFor={id}>{step < 1 ? value.toFixed(1) : value.toLocaleString('en-US')} <small>{unit}</small></output>
      <input id={id} type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(+e.target.value)} style={{ '--k': at(value) } as React.CSSProperties} />
      <button type="button" className="rop-design" style={{ '--k': at(design) } as React.CSSProperties} disabled={value === design} onClick={() => onChange(design)}>
        design {step < 1 ? design.toFixed(1) : design.toLocaleString('en-US')}
      </button>
    </div>
  );
}

export function Dialog({ open, onClose, title, children, wide, actions }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean; actions?: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} className="rop-dialog" data-wide={wide || undefined} aria-labelledby={id} onClose={onClose} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      {open && (
        <div className="rop-dialog-in">
          <header><h2 id={id}>{title}</h2>{actions}<button type="button" className="rop-icon-btn" aria-label="Close" onClick={onClose}><Icon n="close" /></button></header>
          {children}
        </div>
      )}
    </dialog>
  );
}
