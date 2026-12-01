import { useEffect, useRef, useState, type RefObject } from 'react';
import { db } from '@/lib/db';
import { searchMedicines, medicineLabel, type Medicine } from '@/lib/medicines';
import { useLang } from '@/lib/i18n';
import { Icon, VerifyBadge, inputCls } from './ui';

/** Debounced bilingual + typo-tolerant catalogue search; calls onSelect with a medicine. */
export default function MedicinePicker({
  id,
  onSelect,
  placeholder = 'Search by brand or generic name',
  autoFocus = false,
  inputRef,
  showBrowseOnFocus = false,
  excludeIds = [],
}: {
  id?: string;
  onSelect: (m: Medicine) => void;
  placeholder?: string;
  autoFocus?: boolean;
  inputRef?: RefObject<HTMLInputElement | null>;
  showBrowseOnFocus?: boolean;
  excludeIds?: string[];
}) {
  const { t } = useLang();
  const [q, setQ] = useState('');
  const [results, setResults] = useState<Medicine[]>([]);
  const [focused, setFocused] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);
  const seq = useRef(0);
  const excludeKey = excludeIds.join(',');

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setFocused(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  useEffect(() => {
    const trimmed = q.trim();
    const excludeSet = new Set(excludeKey ? excludeKey.split(',') : []);

    if (trimmed.length < 2) {
      if (!showBrowseOnFocus || !focused) {
        setResults([]);
        return;
      }
      const my = ++seq.current;
      setBusy(true);
      db.list<Medicine>('medicines', { order: ['brand_name'], limit: 24 })
        .then((rows) => {
          if (my !== seq.current) return;
          const filtered = rows.filter((m) => !excludeSet.has(m.id));
          setResults(filtered.slice(0, 12));
          setErr('');
        })
        .catch((e) => {
          if (my === seq.current) setErr(e.message);
        })
        .finally(() => {
          if (my === seq.current) setBusy(false);
        });
      return;
    }

    const my = ++seq.current;
    setBusy(true);
    const h = setTimeout(() => {
      searchMedicines(trimmed)
        .then((r) => {
          if (my === seq.current) {
            setResults(r.filter((m) => !excludeSet.has(m.id)));
            setErr('');
          }
        })
        .catch((e) => {
          if (my === seq.current) setErr(e.message);
        })
        .finally(() => {
          if (my === seq.current) setBusy(false);
        });
    }, 220);
    return () => clearTimeout(h);
  }, [q, showBrowseOnFocus, focused, excludeKey]);

  return (
    <div className="relative" ref={rootRef}>
      <div className="relative">
        <Icon name="search" className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-navy-500" />
        <input
          ref={inputRef}
          id={id}
          autoFocus={autoFocus}
          className={`${inputCls} pl-11`}
          value={q}
          onFocus={() => setFocused(true)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setFocused(false);
          }}
          onChange={(e) => {
            setQ(e.target.value);
            setFocused(true);
          }}
          placeholder={t(placeholder)}
          aria-label={id ? undefined : t('Search')}
        />
      </div>
      {err && <p className="mt-2 text-sm text-red-700">{err}</p>}
      {q.trim().length >= 2 && !busy && !err && results.length === 0 && (
        <p className="mt-2 text-sm text-navy-500">{t('No results')}.</p>
      )}
      {busy && <p className="mt-2 text-sm text-navy-500">{t('Loading')}…</p>}
      {results.length > 0 && (
        <ul className="mt-2 max-h-72 divide-y divide-slate-100 overflow-auto rounded-2xl border border-slate-200 bg-white shadow-elevated">
          {showBrowseOnFocus && focused && q.trim().length < 2 && (
            <li className="bg-mint-50/70 px-4 py-2 text-[11px] font-semibold uppercase tracking-wide text-navy-500">
              {t('Live catalogue suggestions — type to filter')}
            </li>
          )}
          {results.map((m) => (
            <li key={m.id}>
              <button
                type="button"
                className="flex min-h-[48px] w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-mint-50"
                onClick={() => {
                  onSelect(m);
                  setQ('');
                  setResults([]);
                  setFocused(false);
                }}
              >
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold text-navy-900">
                    {medicineLabel(m)}
                    {m.brand_name_bn ? ` (${m.brand_name_bn})` : ''}
                  </span>
                  <span className="block truncate text-xs text-navy-500">
                    {m.generic_name}
                    {m.manufacturer ? ` — ${m.manufacturer}` : ''}
                  </span>
                </span>
                <VerifyBadge status={m.verification} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
