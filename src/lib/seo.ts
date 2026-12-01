import { useEffect } from 'react';

const BASE_TITLE = 'MedicineKhoj — Find. Understand. Manage Medicines.';

const ROUTE_META: Record<string, { title: string; description: string }> = {
  '/': {
    title: 'MedicineKhoj — Find. Understand. Manage Medicines. | Developed by Rafeul',
    description:
      'Bangladesh medicine platform by Rafeul: scan packages (MediLens), locate pharmacies (MediFind), read source-backed monographs (MediGuide), manage prescriptions, reminders, expiry dates, translations, interactions & comparisons.',
  },
  '/about': {
    title: 'About MedicineKhoj — Developed by Rafeul',
    description: 'Learn about MedicineKhoj, its 9 integrated medicine modules, medical safety boundaries, and product credits (Developed by Rafeul).',
  },
  '/faq': {
    title: 'FAQ — MedicineKhoj',
    description: 'Answers about verification statuses, pharmacy verification, RLS security, OCR, translation, and MediSafe limitations.',
  },
  '/contact': {
    title: 'Contact & Support — MedicineKhoj',
    description: 'Support instructions, data discrepancy reporting, and pharmacy onboarding contact for MedicineKhoj.',
  },
  '/privacy': {
    title: 'Privacy Policy — MedicineKhoj',
    description: 'How MedicineKhoj protects personal prescriptions, expiry records, translations, and health history with PostgreSQL RLS and private storage.',
  },
  '/terms': {
    title: 'Terms of Use — MedicineKhoj',
    description: 'Terms governing use of MedicineKhoj, pharmacy directory submissions, OCR/translation tools, and clinical information.',
  },
  '/disclaimer': {
    title: 'Medical Disclaimer — MedicineKhoj',
    description: 'Clinical safety boundaries and disclaimers for MedicineKhoj information and medicine management tools.',
  },
  '/auth': {
    title: 'Sign In / Register — MedicineKhoj',
    description: 'Sign in or create a MedicineKhoj personal or pharmacy owner account.',
  },
  '/app': {
    title: 'Dashboard — MedicineKhoj',
    description: 'Your MedicineKhoj workspace overview for medicines, reminders, prescriptions, and expiry tracking.',
  },
  '/app/lens': {
    title: 'MediLens — Package Scanner & OCR | MedicineKhoj',
    description: 'Scan medicine boxes or strips with camera or image upload using client-side OCR to match Bangladesh catalogue records.',
  },
  '/app/find': {
    title: 'MediFind — Pharmacy Discovery | MedicineKhoj',
    description: 'Locate MedicineKhoj-verified and OpenStreetMap community pharmacies across Bangladesh districts and service areas.',
  },
  '/app/guide': {
    title: 'MediGuide — Clinical Medicine Reference | MedicineKhoj',
    description: 'Explore bilingual medicine details, uses, warnings, interactions, and source citations.',
  },
  '/app/script': {
    title: 'MediScript — Private Prescription Manager | MedicineKhoj',
    description: 'Store digital prescriptions securely in private storage with OCR draft extraction and user confirmation.',
  },
  '/app/reminders': {
    title: 'MediReminder — Personal Medicine Schedule | MedicineKhoj',
    description: 'Manage daily and weekday medicine schedules, refill alerts, and taken/skipped/missed tracking.',
  },
  '/app/expiry': {
    title: 'MediExpiry — Medicine Expiry Manager | MedicineKhoj',
    description: 'Track home medicine cabinet batch numbers, calendar expiry dates, quantities, and expiry alerts.',
  },
  '/app/translate': {
    title: 'MediTranslate — Leaflet Translator | MedicineKhoj',
    description: 'Extract text from English/Bangla medicine leaflets or PDFs and translate into understandable Bangla.',
  },
  '/app/safe': {
    title: 'MediSafe — Drug Interaction Checker | MedicineKhoj',
    description: 'Check duplicate active ingredients and source-backed interactions with Bangla and English explanations.',
  },
  '/app/compare': {
    title: 'MediCompare — Side-by-Side Medicine Comparison | MedicineKhoj',
    description: 'Compare 2–6 medicines across 14 formulation, clinical, verified pricing, and source rows.',
  },
};

export function useDocumentMeta(pathname: string) {
  useEffect(() => {
    const key = pathname.startsWith('/app/guide/')
      ? '/app/guide'
      : pathname.startsWith('/app/script/')
        ? '/app/script'
        : pathname.startsWith('/app/expiry/')
          ? '/app/expiry'
          : pathname.startsWith('/app/translate/')
            ? '/app/translate'
            : pathname;

    const meta = ROUTE_META[key] ?? {
      title: BASE_TITLE,
      description: 'MedicineKhoj — Find Medicines. Understand Medicines. Manage Medicines. Developed by Rafeul.',
    };
    document.title = meta.title;

    const descTag = document.querySelector('meta[name="description"]');
    if (descTag) descTag.setAttribute('content', meta.description);

    let canonical = document.querySelector('link[rel="canonical"]');
    if (!canonical) {
      canonical = document.createElement('link');
      canonical.setAttribute('rel', 'canonical');
      document.head.appendChild(canonical);
    }
    const cleanUrl = `${window.location.origin}${pathname}`;
    canonical.setAttribute('href', cleanUrl);
  }, [pathname]);
}
