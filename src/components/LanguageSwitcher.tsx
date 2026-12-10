import React, { useEffect, useRef, useState } from 'react';
import { Check, Globe } from 'lucide-react';
import { LOCALES, useI18n } from '../i18n/translations';

interface LanguageSwitcherProps {
  compact?: boolean;
}

export const LanguageSwitcher: React.FC<LanguageSwitcherProps> = ({ compact = false }) => {
  const { locale, setLocale, t } = useI18n();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  const currentMeta = LOCALES.find((l) => l.id === locale) ?? LOCALES[0];

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={t.switchLanguage}
        aria-expanded={open}
        aria-haspopup="listbox"
        className={
          compact
            ? 'md3-interactive w-8.5 h-8.5 rounded-full flex items-center justify-center cursor-pointer'
            : 'md3-interactive h-8 px-2.5 rounded-full text-[12px] font-medium flex items-center gap-1 cursor-pointer'
        }
        style={{
          background: open
            ? 'var(--md-sys-color-secondary-container)'
            : 'var(--md-sys-color-surface-container)',
          color: open
            ? 'var(--md-sys-color-on-secondary-container)'
            : 'var(--md-sys-color-on-surface)',
        }}
        title={t.switchLanguage}
      >
        <Globe className={compact ? 'w-4 h-4' : 'w-3.5 h-3.5'} />
        {!compact && <span className="text-[11.5px] font-semibold">{currentMeta.shortCode}</span>}
      </button>

      {open && (
        <div
          role="listbox"
          aria-label={t.switchLanguage}
          className="absolute right-0 mt-2 w-36 p-1.5 rounded-[16px] hig-material z-50 flex flex-col gap-0.5"
          style={{
            boxShadow: 'var(--hig-shadow-lg)',
          }}
        >
          {LOCALES.map((item) => {
            const active = item.id === locale;
            return (
              <button
                key={item.id}
                type="button"
                role="option"
                aria-selected={active}
                onClick={() => {
                  setLocale(item.id);
                  setOpen(false);
                }}
                className="md3-interactive w-full h-8 px-2.5 rounded-[10px] text-[12.5px] font-medium flex items-center justify-between cursor-pointer"
                style={{
                  background: active ? 'var(--md-sys-color-primary-container)' : 'transparent',
                  color: active
                    ? 'var(--md-sys-color-on-primary-container)'
                    : 'var(--md-sys-color-on-surface)',
                }}
              >
                <span>{item.nativeName}</span>
                {active && <Check className="w-3.5 h-3.5 shrink-0" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
