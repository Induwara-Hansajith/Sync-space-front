import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';

export interface DropdownOption<T extends string> {
  value: T;
  label: string;
  description?: string;
}

interface CustomDropdownProps<T extends string> {
  value: T;
  options: DropdownOption<T>[];
  onChange: (value: T) => void;
  ariaLabel: string;
  className?: string;
}

export function CustomDropdown<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
  className = '',
}: CustomDropdownProps<T>) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(() =>
    Math.max(0, options.findIndex((option) => option.value === value))
  );
  const rootRef = useRef<HTMLDivElement>(null);
  const selected = options.find((option) => option.value === value) || options[0];

  useEffect(() => {
    if (!open) return;
    const closeOnOutsideClick = (event: MouseEvent) => {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', closeOnOutsideClick);
    return () => document.removeEventListener('mousedown', closeOnOutsideClick);
  }, [open]);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      setOpen(false);
      return;
    }

    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const direction = event.key === 'ArrowDown' ? 1 : -1;
      const nextIndex = (activeIndex + direction + options.length) % options.length;
      setActiveIndex(nextIndex);
      setOpen(true);
      return;
    }

    if (event.key === 'Enter' && open) {
      event.preventDefault();
      const option = options[activeIndex];
      if (option) onChange(option.value);
      setOpen(false);
    }
  };

  return (
    <div ref={rootRef} className={`relative ${className}`} onKeyDown={handleKeyDown}>
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={() => {
          setActiveIndex(Math.max(0, options.findIndex((option) => option.value === value)));
          setOpen((current) => !current);
        }}
        className="inline-flex max-w-full items-center gap-2 rounded-lg border border-white/[0.08] bg-white/[0.035] px-2.5 py-1.5 text-left text-xs font-medium text-slate-200 transition-colors hover:bg-white/[0.07] focus:outline-none focus:ring-2 focus:ring-indigo-400/60"
      >
        <span className="min-w-0 truncate">{selected?.label}</span>
        <ChevronDown className={`h-3.5 w-3.5 shrink-0 text-slate-500 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div
          role="listbox"
          aria-label={ariaLabel}
          className="absolute right-0 top-full z-[70] mt-2 max-h-72 min-w-52 overflow-y-auto rounded-xl border border-discordHairline bg-discordMid/95 p-1.5 shadow-2xl shadow-black/50 backdrop-blur-xl animate-[menuIn_150ms_cubic-bezier(0.16,1,0.3,1)]"
        >
          {options.map((option, index) => (
            <button
              key={option.value}
              type="button"
              role="option"
              aria-selected={value === option.value}
              onMouseEnter={() => setActiveIndex(index)}
              onClick={() => {
                onChange(option.value);
                setOpen(false);
              }}
              className={`flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left transition-colors ${
                index === activeIndex || value === option.value
                  ? 'bg-indigo-400/10 text-white'
                  : 'text-slate-300 hover:bg-white/[0.05]'
              }`}
            >
              <span className="min-w-0">
                <span className="block truncate text-xs font-medium">{option.label}</span>
                {option.description && <span className="mt-0.5 block text-[10px] text-slate-500">{option.description}</span>}
              </span>
              {value === option.value && <Check className="h-3.5 w-3.5 shrink-0 text-indigo-300" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
