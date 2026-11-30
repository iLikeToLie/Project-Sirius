import { useEffect, useRef } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';

export function Tabs<T extends string>({ label, tabs, active, onChange, idPrefix }: {
  label: string;
  tabs: { id: T; label: string }[];
  active: T;
  onChange: (id: T) => void;
  idPrefix: string;
}) {
  const buttons = useRef(new Map<T, HTMLButtonElement>());
  const stripRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const strip = stripRef.current;
    const button = buttons.current.get(active);
    if (!strip || !button || strip.scrollWidth <= strip.clientWidth) return;
    const stripLeft = strip.getBoundingClientRect().left + strip.clientLeft;
    const stripRight = stripLeft + strip.clientWidth;
    const { left, right } = button.getBoundingClientRect();
    if (left < stripLeft) strip.scrollLeft += Math.floor(left - stripLeft);
    else if (right > stripRight) strip.scrollLeft += Math.ceil(right - stripRight);
  }, [active]);

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let nextIndex: number;
    switch (event.key) {
      case 'ArrowLeft': nextIndex = (index - 1 + tabs.length) % tabs.length; break;
      case 'ArrowRight': nextIndex = (index + 1) % tabs.length; break;
      case 'Home': nextIndex = 0; break;
      case 'End': nextIndex = tabs.length - 1; break;
      default: return;
    }
    event.preventDefault();
    const nextId = tabs[nextIndex].id;
    buttons.current.get(nextId)?.focus();
    if (nextId !== active) onChange(nextId);
  }

  return (
    <div ref={stripRef} role="tablist" aria-label={label} className="tab-strip">
      {tabs.map(({ id, label: tabLabel }, index) => (
        <button
          key={id}
          ref={(button) => {
            if (button) buttons.current.set(id, button);
            else buttons.current.delete(id);
          }}
          role="tab"
          type="button"
          id={`${idPrefix}-tab-${id}`}
          aria-controls={`${idPrefix}-panel-${id}`}
          aria-selected={id === active}
          tabIndex={id === active ? 0 : -1}
          onClick={() => onChange(id)}
          onKeyDown={(event) => handleKeyDown(event, index)}
        >
          {tabLabel}
        </button>
      ))}
    </div>
  );
}

export function TabPanel({ idPrefix, id, active, children }: {
  idPrefix: string;
  id: string;
  active: boolean;
  children: ReactNode;
}) {
  return (
    <div
      role="tabpanel"
      id={`${idPrefix}-panel-${id}`}
      aria-labelledby={`${idPrefix}-tab-${id}`}
      hidden={!active}
      tabIndex={0}
    >
      {children}
    </div>
  );
}
