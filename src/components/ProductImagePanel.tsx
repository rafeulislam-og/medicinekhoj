import { useState } from 'react';
import { resolveProductImage } from '@/lib/guide';
import type { Medicine } from '@/lib/medicines';

function NeutralFormGlyph({ form }: { form?: string }) {
  const f = (form ?? '').toLowerCase();
  if (f.includes('capsule')) {
    return (
      <svg viewBox="0 0 64 64" className="h-12 w-12" aria-hidden="true">
        <g transform="rotate(-32 32 32)">
          <rect x="10" y="21" width="44" height="22" rx="11" fill="#e6f4ee" stroke="#0b5d45" strokeWidth="2" />
          <path d="M32 21h11a11 11 0 010 22H32z" fill="#bfe3d3" />
          <line x1="32" y1="21" x2="32" y2="43" stroke="#0b5d45" strokeWidth="2" />
        </g>
      </svg>
    );
  }
  if (f.includes('syrup') || f.includes('suspension')) {
    return (
      <svg viewBox="0 0 64 64" className="h-12 w-12" aria-hidden="true">
        <rect x="24" y="10" width="16" height="8" rx="2" fill="#bfe3d3" stroke="#0b5d45" strokeWidth="2" />
        <path d="M25 18h14l4 8v24a4 4 0 01-4 4H25a4 4 0 01-4-4V26z" fill="#e6f4ee" stroke="#0b5d45" strokeWidth="2" />
        <rect x="25" y="30" width="14" height="14" rx="1.5" fill="#ffffff" stroke="#0b5d45" strokeWidth="1.5" />
      </svg>
    );
  }
  if (f.includes('powder') || f.includes('sachet')) {
    return (
      <svg viewBox="0 0 64 64" className="h-12 w-12" aria-hidden="true">
        <rect x="15" y="12" width="34" height="40" rx="4" fill="#e6f4ee" stroke="#0b5d45" strokeWidth="2" />
        <line x1="15" y1="20" x2="49" y2="20" stroke="#0b5d45" strokeWidth="1.5" strokeDasharray="3 3" />
        <rect x="21" y="27" width="22" height="14" rx="2" fill="#ffffff" stroke="#0b5d45" strokeWidth="1.5" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 64 64" className="h-12 w-12" aria-hidden="true">
      <circle cx="32" cy="32" r="18" fill="#e6f4ee" stroke="#0b5d45" strokeWidth="2" />
      <line x1="19" y1="32" x2="45" y2="32" stroke="#0b5d45" strokeWidth="2" />
    </svg>
  );
}

export default function ProductImagePanel({
  medicine,
  lang,
}: {
  medicine: Medicine;
  lang: 'en' | 'bn';
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const candidate = resolveProductImage(medicine);
  const resolved = candidate && failedUrl !== candidate.url ? candidate : null;

  return (
    <figure className="w-full">
      <div className="aspect-[4/3] max-h-60 w-full overflow-hidden rounded-xl border border-mint-200 bg-gradient-to-br from-mint-50 to-white">
        {resolved ? (
          <img
            src={resolved.url}
            alt={`${medicine.brand_name} ${medicine.strength} ${medicine.dosage_form ?? ''}`.trim()}
            onError={() => setFailedUrl(resolved.url)}
            className="h-full w-full bg-white object-contain p-3"
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-2 p-4 text-center">
            <NeutralFormGlyph form={medicine.dosage_form} />
            <p className="font-display text-base font-semibold text-navy-900">
              {medicine.brand_name}
              {medicine.brand_name_bn ? ` (${medicine.brand_name_bn})` : ''}
            </p>
            <p className="text-xs font-medium text-emerald-900">
              {[medicine.generic_name, medicine.strength, medicine.dosage_form].filter(Boolean).join(' · ')}
            </p>
            {medicine.manufacturer && (
              <p className="max-w-full truncate text-[11px] text-navy-500">{medicine.manufacturer}</p>
            )}
          </div>
        )}
      </div>
      <figcaption className="mt-2 text-center text-[11px] text-navy-500">
        {resolved
          ? resolved.sourceLabel ||
            (lang === 'bn' ? 'প্রস্তুতকারকের অনুমোদিত প্যাকের ছবি' : 'Authorized manufacturer package image')
          : lang === 'bn'
            ? 'অনুমোদিত প্রস্তুতকারকের প্যাকের ছবি এখনো যুক্ত হয়নি · সাধারণ প্লেসহোল্ডার'
            : 'Official manufacturer packaging image not yet on file · Neutral placeholder'}
      </figcaption>
    </figure>
  );
}
