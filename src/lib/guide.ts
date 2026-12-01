/**
 * Pure clinical monograph parsing, source attribution, image safety, and related-medicine helpers for MediGuide.
 * Designed to stay 100% compatible with the live Supabase `medicine_guides` schema while supporting
 * structured Serious Adverse Effects vs. Precautions separation and per-section source citations.
 */
import { synthesizeReferenceGuide } from './clinicalReference';
import type { Guide, Ingredient, Medicine, Source } from './medicines';

export type ClinicalSectionKey =
  | 'uses'
  | 'mechanism'
  | 'benefits'
  | 'side_effects'
  | 'serious_adverse_effects'
  | 'contraindications'
  | 'precautions'
  | 'pregnancy_info'
  | 'breastfeeding_info'
  | 'storage';

export interface ClinicalSectionMeta {
  key: ClinicalSectionKey;
  title: string;
  tone: 'default' | 'warn' | 'danger';
  defaultOpen: boolean;
}

export const CLINICAL_SECTIONS: readonly ClinicalSectionMeta[] = [
  { key: 'uses', title: 'General approved uses', tone: 'default', defaultOpen: true },
  { key: 'mechanism', title: 'Mechanism of action', tone: 'default', defaultOpen: false },
  { key: 'benefits', title: 'Potential benefits', tone: 'default', defaultOpen: false },
  { key: 'side_effects', title: 'Common side effects', tone: 'default', defaultOpen: true },
  { key: 'serious_adverse_effects', title: 'Serious adverse effects', tone: 'danger', defaultOpen: false },
  { key: 'contraindications', title: 'Contraindications', tone: 'danger', defaultOpen: false },
  { key: 'precautions', title: 'Precautions', tone: 'warn', defaultOpen: true },
  { key: 'pregnancy_info', title: 'Pregnancy & breastfeeding', tone: 'warn', defaultOpen: false },
  { key: 'storage', title: 'Storage instructions', tone: 'default', defaultOpen: false },
] as const;

export const DETAIL_CLINICAL_SECTIONS: readonly ClinicalSectionMeta[] = [
  { key: 'uses', title: 'General approved uses', tone: 'default', defaultOpen: true },
  { key: 'mechanism', title: 'Mechanism of action', tone: 'default', defaultOpen: false },
  { key: 'benefits', title: 'Potential benefits', tone: 'default', defaultOpen: false },
  { key: 'side_effects', title: 'Common side effects', tone: 'default', defaultOpen: true },
  { key: 'serious_adverse_effects', title: 'Serious adverse effects', tone: 'danger', defaultOpen: false },
  { key: 'contraindications', title: 'Contraindications', tone: 'danger', defaultOpen: false },
  { key: 'precautions', title: 'Precautions', tone: 'warn', defaultOpen: true },
  { key: 'pregnancy_info', title: 'Pregnancy information', tone: 'warn', defaultOpen: false },
  { key: 'breastfeeding_info', title: 'Breastfeeding information', tone: 'warn', defaultOpen: false },
  { key: 'storage', title: 'Storage instructions', tone: 'default', defaultOpen: false },
] as const;

export interface ParsedWarnings {
  seriousAdverseEffects: string | null;
  precautions: string | null;
  separated: boolean;
}

const SERIOUS_MARKER = '[Serious adverse effects]';
const PRECAUTIONS_MARKER = '[Precautions]';

export function parseWarningsBlock(warnings?: string | null): ParsedWarnings {
  const raw = warnings?.trim() ?? '';
  if (!raw) return { seriousAdverseEffects: null, precautions: null, separated: false };

  const hasSerious = raw.includes(SERIOUS_MARKER);
  const hasPrecautions = raw.includes(PRECAUTIONS_MARKER);
  if (!hasSerious && !hasPrecautions) {
    return { seriousAdverseEffects: null, precautions: raw, separated: false };
  }

  let serious: string | null = null;
  let precautions: string | null = null;

  if (hasSerious && hasPrecautions) {
    const sIdx = raw.indexOf(SERIOUS_MARKER);
    const pIdx = raw.indexOf(PRECAUTIONS_MARKER);
    if (sIdx < pIdx) {
      serious = raw.slice(sIdx + SERIOUS_MARKER.length, pIdx).trim() || null;
      precautions = raw.slice(pIdx + PRECAUTIONS_MARKER.length).trim() || null;
    } else {
      precautions = raw.slice(pIdx + PRECAUTIONS_MARKER.length, sIdx).trim() || null;
      serious = raw.slice(sIdx + SERIOUS_MARKER.length).trim() || null;
    }
  } else if (hasSerious) {
    serious = raw.slice(raw.indexOf(SERIOUS_MARKER) + SERIOUS_MARKER.length).trim() || null;
  } else if (hasPrecautions) {
    precautions = raw.slice(raw.indexOf(PRECAUTIONS_MARKER) + PRECAUTIONS_MARKER.length).trim() || null;
  }

  return { seriousAdverseEffects: serious, precautions, separated: true };
}

export function serializeWarningsBlock(seriousAdverseEffects: string, precautions: string): string | null {
  const serious = seriousAdverseEffects.trim();
  const prec = precautions.trim();
  if (!serious && !prec) return null;
  if (!serious) return prec;
  const parts = [`${SERIOUS_MARKER}\n${serious}`];
  if (prec) parts.push(`${PRECAUTIONS_MARKER}\n${prec}`);
  return parts.join('\n\n');
}

const VALID_SECTION_KEYS = new Set<string>(DETAIL_CLINICAL_SECTIONS.map((s) => s.key));

export interface ParsedPregnancyBreastfeeding {
  pregnancy: string | null;
  breastfeeding: string | null;
  separated: boolean;
}

const PREGNANCY_MARKER = '[Pregnancy]';
const BREASTFEEDING_MARKER = '[Breastfeeding]';

/** Parses combined pregnancy & breastfeeding guidance cleanly while remaining compatible with legacy flat entries. */
export function parsePregnancyBreastfeedingBlock(rawText?: string | null): ParsedPregnancyBreastfeeding {
  const raw = rawText?.trim() ?? '';
  if (!raw) return { pregnancy: null, breastfeeding: null, separated: false };

  const hasP = raw.includes(PREGNANCY_MARKER);
  const hasB = raw.includes(BREASTFEEDING_MARKER);
  if (!hasP && !hasB) {
    return { pregnancy: raw, breastfeeding: raw, separated: false };
  }

  let pregnancy: string | null = null;
  let breastfeeding: string | null = null;

  if (hasP && hasB) {
    const pIdx = raw.indexOf(PREGNANCY_MARKER);
    const bIdx = raw.indexOf(BREASTFEEDING_MARKER);
    if (pIdx < bIdx) {
      pregnancy = raw.slice(pIdx + PREGNANCY_MARKER.length, bIdx).trim() || null;
      breastfeeding = raw.slice(bIdx + BREASTFEEDING_MARKER.length).trim() || null;
    } else {
      breastfeeding = raw.slice(bIdx + BREASTFEEDING_MARKER.length, pIdx).trim() || null;
      pregnancy = raw.slice(pIdx + PREGNANCY_MARKER.length).trim() || null;
    }
  } else if (hasP) {
    pregnancy = raw.slice(raw.indexOf(PREGNANCY_MARKER) + PREGNANCY_MARKER.length).trim() || null;
  } else if (hasB) {
    breastfeeding = raw.slice(raw.indexOf(BREASTFEEDING_MARKER) + BREASTFEEDING_MARKER.length).trim() || null;
  }

  return { pregnancy, breastfeeding, separated: true };
}

export function parseSectionSources(sourceRef?: string | null): {
  globalRef: string | null;
  perSection: Partial<Record<ClinicalSectionKey, string>>;
} {
  const raw = sourceRef?.trim() ?? '';
  if (!raw) return { globalRef: null, perSection: {} };

  const perSection: Partial<Record<ClinicalSectionKey, string>> = {};
  const globalParts: string[] = [];

  for (const part of raw.split(/\s*[|\n]\s*/)) {
    const chunk = part.trim();
    if (!chunk) continue;
    const colon = chunk.indexOf(':');
    if (colon > 0) {
      const candidateKey = chunk.slice(0, colon).trim().toLowerCase();
      if (VALID_SECTION_KEYS.has(candidateKey)) {
        const val = chunk.slice(colon + 1).trim();
        if (val) perSection[candidateKey as ClinicalSectionKey] = val;
        continue;
      }
    }
    globalParts.push(chunk);
  }

  return {
    globalRef: globalParts.length ? globalParts.join(' | ') : null,
    perSection,
  };
}

export type GuideVerificationState = 'pharmacist_reviewed' | 'source_listed' | 'unverified' | 'missing';

export interface GuideVerificationInfo {
  state: GuideVerificationState;
  label: string;
  tone: 'green' | 'mint' | 'amber' | 'navy';
}

export function guideVerificationMeta(guide?: Guide | null): GuideVerificationInfo {
  if (!guide) {
    return { state: 'missing', label: 'Not recorded', tone: 'amber' };
  }
  if (guide.verification === 'verified' && Boolean(guide.source_id) && Boolean(guide.reviewed_at)) {
    return { state: 'pharmacist_reviewed', label: 'Pharmacist-reviewed', tone: 'green' };
  }
  if (guide.verification === 'source_listed') {
    return { state: 'source_listed', label: 'Source-listed', tone: 'mint' };
  }
  return { state: 'unverified', label: 'Unverified', tone: 'amber' };
}

export interface ResolvedProductImage {
  url: string;
  sourceLabel: string | null;
}

export function resolveProductImage(
  medicine: Pick<Medicine, 'image_url' | 'image_source'>,
): ResolvedProductImage | null {
  const raw = medicine.image_url?.trim() ?? '';
  if (!raw) return null;
  if (/^https:\/\//i.test(raw) || raw.startsWith('/images/medicines/')) {
    return { url: raw, sourceLabel: medicine.image_source?.trim() || null };
  }
  return null;
}

export type RelatedRelation = 'same_generic' | 'shared_ingredient' | 'same_manufacturer';

export interface RelatedMedicineItem {
  medicine: Medicine;
  relation: RelatedRelation;
  relationLabel: string;
}

export function findRelatedMedicines(
  current: Medicine,
  currentIngredients: Ingredient[],
  allMedicines: Medicine[],
  allIngredients: Ingredient[],
  limit = 6,
): RelatedMedicineItem[] {
  const currentIngs = new Set(currentIngredients.map((i) => i.normalized_name));
  const ingByMed = new Map<string, Set<string>>();
  for (const ing of allIngredients) {
    const set = ingByMed.get(ing.medicine_id) ?? new Set<string>();
    set.add(ing.normalized_name);
    ingByMed.set(ing.medicine_id, set);
  }

  const sameGeneric: RelatedMedicineItem[] = [];
  const sharedIngredient: RelatedMedicineItem[] = [];
  const sameMfg: RelatedMedicineItem[] = [];

  for (const cand of allMedicines) {
    if (cand.id === current.id) continue;
    if (cand.normalized_generic && cand.normalized_generic === current.normalized_generic) {
      sameGeneric.push({ medicine: cand, relation: 'same_generic', relationLabel: 'Same generic' });
      continue;
    }
    const candIngs = ingByMed.get(cand.id);
    if (candIngs && [...currentIngs].some((n) => candIngs.has(n))) {
      sharedIngredient.push({
        medicine: cand,
        relation: 'shared_ingredient',
        relationLabel: 'Shared active ingredient',
      });
      continue;
    }
    if (
      current.manufacturer &&
      cand.manufacturer &&
      cand.manufacturer.toLowerCase() === current.manufacturer.toLowerCase()
    ) {
      sameMfg.push({
        medicine: cand,
        relation: 'same_manufacturer',
        relationLabel: 'Same manufacturer',
      });
    }
  }

  const byBrand = (a: RelatedMedicineItem, b: RelatedMedicineItem) =>
    a.medicine.brand_name.localeCompare(b.medicine.brand_name);
  sameGeneric.sort(byBrand);
  sharedIngredient.sort(byBrand);
  sameMfg.sort(byBrand);

  const primary = [...sameGeneric, ...sharedIngredient];
  if (primary.length >= limit) return primary.slice(0, limit);
  const padCount = Math.min(2, limit - primary.length);
  return [...primary, ...sameMfg.slice(0, padCount)];
}

export type GuideOrigin = 'direct_db' | 'generic_db' | 'generic_reference' | 'missing';

export interface ResolvedClinicalGuide {
  guide: Guide | null;
  origin: GuideOrigin;
  genericLabel: string;
  inheritedFromBrand?: string;
  externalSource?: Source;
}

/**
 * Resolves a medicine's clinical monograph cleanly in order:
 * 1) Direct DB `medicine_guides` row for this exact `medicine_id`.
 * 2) Live DB `medicine_guides` row from another medicine with the exact same `normalized_generic`.
 * 3) Authoritative NLM MedlinePlus / WHO EML generic-level reference (`source_listed`, never pharmacist-reviewed).
 * 4) Missing (honest empty state, never fabricated).
 */
export function resolveClinicalGuide(
  medicine: Medicine,
  allMedicines: Medicine[],
  dbGuides: Guide[],
): ResolvedClinicalGuide {
  const direct = dbGuides.find((g) => g.medicine_id === medicine.id) ?? null;
  const normGen = (medicine.normalized_generic || medicine.generic_name || '').trim().toLowerCase();
  const genericLabel = medicine.generic_name || normGen;

  if (direct) {
    return {
      guide: direct,
      origin: 'direct_db',
      genericLabel,
    };
  }

  if (normGen) {
    const byMedId = new Map(dbGuides.map((g) => [g.medicine_id, g]));
    const siblingMatches = allMedicines
      .filter(
        (m) =>
          m.id !== medicine.id &&
          (m.normalized_generic || m.generic_name || '').trim().toLowerCase() === normGen &&
          byMedId.has(m.id),
      )
      .sort((a, b) => {
        const ga = byMedId.get(a.id)!;
        const gb = byMedId.get(b.id)!;
        const score = (g: Guide) => (g.verification === 'verified' ? 3 : g.verification === 'source_listed' ? 2 : 1);
        return score(gb) - score(ga);
      });

    const bestSibling = siblingMatches[0];
    if (bestSibling) {
      const siblingGuide = byMedId.get(bestSibling.id)!;
      // Preserve any richer structured markers from authoritative generic reference only if missing
      return {
        guide: {
          ...siblingGuide,
          medicine_id: medicine.id,
        },
        origin: 'generic_db',
        genericLabel,
        inheritedFromBrand: bestSibling.brand_name,
      };
    }
  }

  const ref = synthesizeReferenceGuide(medicine);
  if (ref) {
    return {
      guide: ref.guide,
      origin: 'generic_reference',
      genericLabel: ref.genericLabel,
      externalSource: ref.source,
    };
  }

  return {
    guide: null,
    origin: 'missing',
    genericLabel,
  };
}
