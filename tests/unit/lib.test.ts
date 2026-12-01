import { describe, it, expect, vi } from 'vitest';
import { normalize, extractStrengths, isValidStrengthText, matchMedicines, bnToEnDigits, extractPackageSignals, repairOcrConfusables, type CatalogueMedicine } from '@/lib/parse';
import { validateImport, parseCsv, errorsToCsv, dedupeKey, computeCoverageReport, coverageToCsv } from '@/lib/csvImport';
import { rankMedicines } from '@/lib/search';
import type { Medicine } from '@/lib/medicines';
import {
  duplicateIngredients,
  findInteractions,
  findCategorizedInteractions,
  findExternalWatchouts,
  findTherapeuticOverlaps,
  findUnlistedIngredientHits,
  interactionSeverityLabel,
  buildSafetySummaryText,
  coverage,
} from '@/lib/safety';
import {
  analyzeComparisonDifferences,
  buildComparisonRows,
  extractReleaseMechanism,
  formatComparisonExport,
} from '@/lib/compare';
import {
  occurrencesOn,
  effectiveStatus,
  refillStatus,
  expiryInfo,
  ymd,
  ymdInTimeZone,
  zonedDateTime,
  occurrencesOnInTimeZone,
  buildCalendarDays,
  isInQuietHours,
  adherenceSummary,
} from '@/lib/schedule';
import {
  filterPrescriptions,
  isValidUserStoragePath,
  parsePrescriptionDraft,
} from '@/lib/prescription';
import {
  calendarDaysBetween,
  expiryStatusInTimeZone,
  extractExpiryAndBatch,
  filterAndSortInventory,
  groupInventoryByMonth,
  isValidCalendarDate,
} from '@/lib/expiry';
import { dispatchExpiryAlertsOnce } from '@/lib/notifications';
import { chunkText, translate, TranslationUnavailableError, resolveTranslationProvider, translateWithProvider, auditTranslationIntegrity } from '@/lib/translate';
import { detectMedicalTerms, detectTextLanguage, extractLeafletSections } from '@/lib/leaflet';
import { sniffType, validateFile } from '@/lib/files';
import { SERVICE_AREAS_BD } from '@/lib/serviceAreasSeed';
import { BANGLADESH_DIVISIONS, bboxAround, directionsUrl, divisionOfDistrict, haversineKm } from '@/lib/geo';
import { isForbiddenSecretKey, resolveSupabaseEnv } from '@/lib/supabase';
import { applyAdaptiveThreshold, applyAutocontrast, applyUnsharpMask, laplacianSharpness } from '@/lib/imagePrep';
import { clearOsmCache, fetchNearbyOsmPharmaciesDetailed, OverpassError, parseOverpassElements } from '@/lib/overpass';
import { clearGeocodeCache, geocodeAddress, resetGeocodeRateLimitForTests } from '@/lib/geocode';
import {
  CLINICAL_SECTIONS,
  DETAIL_CLINICAL_SECTIONS,
  findRelatedMedicines,
  guideVerificationMeta,
  parsePregnancyBreastfeedingBlock,
  parseSectionSources,
  parseWarningsBlock,
  resolveClinicalGuide,
  resolveProductImage,
  serializeWarningsBlock,
} from '@/lib/guide';

// Synthetic fixtures for testing logic only — NOT medicine data shipped with the app.
const cat = (id: string, brand: string, generic: string, strength: string): CatalogueMedicine => ({
  id, brand_name: brand, generic_name: generic, normalized_brand: normalize(brand), normalized_generic: normalize(generic), strength, verification: 'unverified',
});

describe('parse', () => {
  it('normalizes and converts Bangla digits', () => {
    expect(normalize('  Zedex TABLET (IP) ')).toBe('zedex');
    expect(bnToEnDigits('৫০০ mg')).toBe('500 mg');
  });
  it('extracts and validates strengths', () => {
    expect(extractStrengths('Each tab contains 500 mg and 65mg, 0 mg, 5 ml').map((s) => s.text)).toEqual(['500 mg', '65 mg', '5 ml']);
    expect(extractStrengths('৫০০ mg')[0].text).toBe('500 mg');
    expect(isValidStrengthText('500 mg + 150 mg')).toBe(true);
    expect(isValidStrengthText('5 mg/5 ml')).toBe(true);
    expect(isValidStrengthText('abc')).toBe(false);
  });
  it('matches OCR text with typos and ranks by confidence', () => {
    const c = [cat('1', 'Zedex', 'Paracetamol', '500 mg'), cat('2', 'Qwerty', 'Metformin', '500 mg')];
    const m = matchMedicines('ZEDEX Tablet\nParacetamoI 500 mg\nBeximco', c);
    expect(m[0].medicine.id).toBe('1');
    expect(m[0].confidence).toBe('high');
    expect(m[0].reasons).toContain('strength');
    expect(m.find((x) => x.medicine.id === '2')).toBeUndefined();
  });
  it('returns nothing for unrelated text', () => {
    expect(matchMedicines('hello world nothing', [cat('1', 'Zedex', 'Paracetamol', '500 mg')])).toEqual([]);
  });
});

describe('csv import', () => {
  const csv = `brand_name,generic_name,strength,dosage_form,manufacturer,price_bdt,ingredients
A1,Gen One,500 mg,Tablet,MakerX,"1,20.50",
A1,Gen One,500mg,Tablet,MakerX,,
B2,Gen Two + Gen Three,bad,Tablet,MakerX,,
,Gen,5 mg,Tablet,M,,
C3,Gen Four,10 mg,Capsule,M,abc,
D4,Gen A + Gen B,,Syrup,M,,"Gen A 5 mg; Gen B 10 mg"`;
  const r = validateImport(csv);
  it('accepts valid rows, flags errors and duplicates', () => {
    expect(r.total).toBe(6);
    expect(r.valid.map((v) => v.brand_name)).toEqual(['A1', 'D4']);
    expect(r.errors.map((e) => `${e.line}:${e.field}`).sort()).toEqual(['4:strength', '5:brand_name', '6:price_bdt']);
    expect(r.duplicates).toHaveLength(1);
    expect(r.valid[0].price_bdt).toBe(120.5);
  });
  it('parses ingredients', () => {
    expect(r.valid[1].ingredients.map((i) => [i.normalized_name, i.strength])).toEqual([['gen a', '5 mg'], ['gen b', '10 mg']]);
  });
  it('detects duplicates against existing keys and requires columns', () => {
    const k = dedupeKey(r.valid[0]);
    expect(validateImport(csv, new Set([k])).duplicates.length).toBe(2);
    expect(validateImport('x,y\n1,2').errors[0].message).toMatch(/Missing required/);
  });
  it('handles quotes/BOM and exports error CSV', () => {
    expect(parseCsv('\uFEFFa,b\n"x,1","he said ""hi"""')[1]).toEqual(['x,1', 'he said "hi"']);
    expect(errorsToCsv([{ line: 2, field: 'f', message: 'm"q' }])).toContain('"m""q"');
  });
});

describe('safety', () => {
  const ing = (m: string, n: string) => ({ medicine_id: m, normalized_name: n, ingredient_name: n });
  it('detects duplicate ingredients across medicines', () => {
    const d = duplicateIngredients([ing('1', 'paracetamol'), ing('2', 'paracetamol'), ing('2', 'caffeine'), ing('3', 'x')]);
    expect(d).toHaveLength(1);
    expect(d[0].medicineIds.sort()).toEqual(['1', '2']);
  });
  const rows = [
    { id: 'i1', ingredient_a: 'a', ingredient_b: 'b', severity: 'major', description: 'd', source_id: 's', verified: true },
    { id: 'i2', ingredient_a: 'a', ingredient_b: 'c', severity: 'major', description: 'd', source_id: 's', verified: false },
    { id: 'i3', ingredient_a: 'b', ingredient_b: 'c', severity: 'major', description: 'd', source_id: null, verified: true },
  ];
  it('only reports verified, sourced interactions (never invents)', () => {
    const items = [ing('1', 'b'), ing('2', 'a'), ing('3', 'c')];
    const hits = findInteractions(items, rows);
    expect(hits.map((h) => h.row.id)).toEqual(['i1']);
    expect(coverage(items, rows)).toEqual({ total: 3, covered: 1 });
  });
});

describe('schedule & expiry', () => {
  const s = { id: 's', times: ['20:00', '08:00'], days_of_week: [1, 3], start_date: '2026-12-01', end_date: '2026-12-31', refill_on: '2026-12-10', active: true };
  it('generates occurrences only on configured days within range', () => {
    expect(occurrencesOn(s, new Date(2026, 11, 2)).map((d) => d.getHours())).toEqual([8, 20]); // Wed
    expect(occurrencesOn(s, new Date(2026, 11, 3))).toEqual([]); // Thu
    expect(occurrencesOn(s, new Date(2027, 0, 4))).toEqual([]); // after end
    expect(occurrencesOn({ ...s, active: false }, new Date(2026, 11, 2))).toEqual([]);
  });
  it('marks overdue pending doses as missed', () => {
    const due = new Date(2026, 11, 2, 8, 0);
    expect(effectiveStatus(undefined, due, new Date(2026, 11, 2, 9, 0))).toBe('pending');
    expect(effectiveStatus(undefined, due, new Date(2026, 11, 2, 10, 1))).toBe('missed');
    expect(effectiveStatus('taken', due, new Date(2026, 11, 3))).toBe('taken');
  });
  it('refill and expiry states', () => {
    expect(refillStatus(s, new Date(2026, 11, 5))).toBe('none');
    expect(refillStatus(s, new Date(2026, 11, 8))).toBe('soon');
    expect(refillStatus(s, new Date(2026, 11, 10))).toBe('due');
    const t = new Date(2026, 11, 1);
    expect(expiryInfo('2026-11-30', t).state).toBe('expired');
    expect(expiryInfo('2026-12-20', t)).toEqual({ state: 'expiring', days: 19 });
    expect(expiryInfo('2027-06-01', t).state).toBe('ok');
    expect(ymd(t)).toBe('2026-12-01');
  });
});

describe('translate', () => {
  it('chunks long text under the limit', () => {
    const long = Array(40).fill('Take one tablet after meals.').join(' ');
    const ch = chunkText(long);
    expect(ch.length).toBeGreaterThan(1);
    expect(ch.every((c) => c.length <= 450)).toBe(true);
  });
  it('joins translated chunks and surfaces API errors', async () => {
    const ok = vi.fn(async () => new Response(JSON.stringify({ responseStatus: 200, responseData: { translatedText: 'বাংলা' } })));
    expect(await translate('Hello.', 'en', 'bn', ok as any, undefined)).toBe('বাংলা');
    const bad = vi.fn(async () => new Response(JSON.stringify({ responseStatus: 429, responseDetails: 'QUOTA' })));
    await expect(translate('Hello.', 'en', 'bn', bad as any, undefined)).rejects.toThrow('QUOTA');
  });
});

describe('file validation', () => {
  const mk = (bytes: number[], type: string, size = bytes.length) => new File([new Uint8Array([...bytes, ...Array(Math.max(0, size - bytes.length)).fill(0)])], 'f', { type });
  it('accepts real types, rejects spoofed/oversized', async () => {
    expect(sniffType(new Uint8Array([0x25, 0x50, 0x44, 0x46]))).toBe('application/pdf');
    expect(await validateFile(mk([0xff, 0xd8, 0xff, 0xe0], 'image/jpeg', 100))).toBeNull();
    expect(await validateFile(mk([0x4d, 0x5a, 0x90, 0x00], 'image/png', 100))).toMatch(/Unsupported/); // EXE renamed
    expect(await validateFile(mk([0xff, 0xd8, 0xff], 'image/jpeg', 11 * 1024 * 1024))).toMatch(/10 MB/);
    expect(await validateFile(mk([0x25, 0x50, 0x44, 0x46], 'application/pdf', 100), false)).toMatch(/PDF/);
  });
});

describe('service areas & geo', () => {
  it('revalidates 64 localities across 36 Bangladesh districts', () => {
    expect(SERVICE_AREAS_BD).toHaveLength(64);
    expect(new Set(SERVICE_AREAS_BD.map((a) => a.district)).size).toBe(36);
    expect(new Set(SERVICE_AREAS_BD.map((a) => `${a.district}|${a.locality}`)).size).toBe(64);
    expect(SERVICE_AREAS_BD.every((a) => a.lat >= 20.7 && a.lat <= 26.6 && a.lng >= 88 && a.lng <= 92.7)).toBe(true);
  });
  it('computes haversine distance and Google Maps directions URLs', () => {
    const km = haversineKm({ lat: 23.7465, lng: 90.376 }, { lat: 23.7925, lng: 90.4078 });
    expect(km).toBeGreaterThan(5);
    expect(km).toBeLessThan(7);
    expect(directionsUrl({ name: 'P', lat: 23.75, lng: 90.38 })).toBe('https://www.google.com/maps/dir/?api=1&destination=23.75,90.38');
  });
});

describe('supabase env & secret-key guard', () => {
  it('accepts Publishable Key and Anon Key, ignores placeholders, and rejects secret keys', () => {
    expect(resolveSupabaseEnv({ VITE_SUPABASE_URL: 'https://YOUR-PROJECT-REF.supabase.co', VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_YOUR_KEY' }).configured).toBe(false);
    const pub = resolveSupabaseEnv({ VITE_SUPABASE_URL: 'https://abcdefghijkl.supabase.co/', VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_12345' });
    expect(pub).toEqual({ url: 'https://abcdefghijkl.supabase.co', publishableKey: 'sb_publishable_12345', configured: true });
    const def = resolveSupabaseEnv({ VITE_SUPABASE_URL: 'https://abcdefghijkl.supabase.co', VITE_SUPABASE_PUBLISHABLE_DEFAULT_KEY: 'sb_publishable_def' });
    expect(def.configured).toBe(true);
    expect(isForbiddenSecretKey('sb_secret_live_xyz')).toBe(true);
    const serviceJwt = `eyJhbGciOiJIUzI1NiJ9.${btoa(JSON.stringify({ role: 'service_role' }))}.sig`;
    expect(() => resolveSupabaseEnv({ VITE_SUPABASE_URL: 'https://abcdefghijkl.supabase.co', VITE_SUPABASE_PUBLISHABLE_KEY: serviceJwt })).toThrow(/Security error/);
  });
});

describe('Phase 3 medicine search engine & DGDA import coverage', () => {
  const sampleCatalogue: Medicine[] = [
    {
      id: 'm1', brand_name: 'Napa', brand_name_bn: 'নাপা', generic_name: 'Paracetamol', generic_name_bn: 'প্যারাসিটামল',
      normalized_brand: 'napa', normalized_generic: 'paracetamol', strength: '500 mg', dosage_form: 'Tablet',
      manufacturer: 'Beximco Pharmaceuticals Ltd.', verification: 'source_listed',
    },
    {
      id: 'm2', brand_name: 'Ace', brand_name_bn: 'এইস', generic_name: 'Paracetamol', generic_name_bn: 'প্যারাসিটামল',
      normalized_brand: 'ace', normalized_generic: 'paracetamol', strength: '500 mg', dosage_form: 'Tablet',
      manufacturer: 'Square Pharmaceuticals PLC', verification: 'source_listed',
    },
    {
      id: 'm3', brand_name: 'Seclo', brand_name_bn: 'সেকলো', generic_name: 'Omeprazole', generic_name_bn: 'ওমিপ্রাজল',
      normalized_brand: 'seclo', normalized_generic: 'omeprazole', strength: '20 mg', dosage_form: 'Capsule',
      manufacturer: 'Square Pharmaceuticals PLC', verification: 'source_listed',
    },
    {
      id: 'm4', brand_name: 'Zimax', brand_name_bn: 'জিম্যাক্স', generic_name: 'Azithromycin', generic_name_bn: 'অ্যাজিথ্রোমাইসিন',
      normalized_brand: 'zimax', normalized_generic: 'azithromycin', strength: '500 mg', dosage_form: 'Tablet',
      manufacturer: 'Square Pharmaceuticals PLC', verification: 'source_listed',
    },
  ];

  it('searches by brand, generic, strength, and manufacturer', () => {
    expect(rankMedicines('Napa', sampleCatalogue)[0].medicine.id).toBe('m1');
    expect(rankMedicines('Paracetamol', sampleCatalogue).map((r) => r.medicine.id).sort()).toEqual(['m1', 'm2']);
    expect(rankMedicines('20 mg', sampleCatalogue)[0].medicine.id).toBe('m3');
    expect(rankMedicines('Paracetamol Square', sampleCatalogue).map((r) => r.medicine.id)).toEqual(['m2']);
  });

  it('supports Bangla brand, generic, digit, and manufacturer search', () => {
    expect(rankMedicines('নাপা ৫০০', sampleCatalogue)[0].medicine.id).toBe('m1');
    expect(rankMedicines('ওমিপ্রাজল', sampleCatalogue)[0].medicine.id).toBe('m3');
    expect(rankMedicines('প্যারাসিটামল স্কয়ার', sampleCatalogue).map((r) => r.medicine.id)).toEqual(['m2']);
  });

  it('handles common pharmaceutical spelling variations & typos', () => {
    const r1 = rankMedicines('Omeprasol', sampleCatalogue);
    expect(r1[0].medicine.id).toBe('m3');
    expect(r1[0].matchedFields).toContain('fuzzy');

    const r2 = rankMedicines('Azithromicin', sampleCatalogue);
    expect(r2[0].medicine.id).toBe('m4');

    const r3 = rankMedicines('Paracetamoi', sampleCatalogue);
    expect(r3.map((x) => x.medicine.id).sort()).toEqual(['m1', 'm2']);
  });

  it('maps DGDA CSV header aliases, normalizes Bangla strengths/forms, rejects malformed DAR, and builds coverage report', () => {
    const dgdaCsv = [
      'Trade Name,Generic Name,Strength,Dosage Description,Company Name,DAR No,MRP',
      'Napa,Paracetamol,৫০০ মি.গ্রা.,Tab.,Beximco,123-456-078,1.20',
      'BadDar,Paracetamol,500 mg,Tablet,Square,"@@@invalid@@@",2.00',
    ].join('\n');
    const imp = validateImport(dgdaCsv);
    expect(imp.valid).toHaveLength(1);
    expect(imp.valid[0].strength).toBe('500 mg');
    expect(imp.valid[0].dosage_form).toBe('Tablet');
    expect(imp.valid[0].dgda_reg_no).toBe('123-456-078');
    expect(imp.errors[0].field).toBe('dgda_reg_no');

    const cov = computeCoverageReport(sampleCatalogue, new Set(['m1', 'm2', 'm3']), [{ medicine_id: 'm1', verification: 'source_listed' }]);
    expect(cov.totalMedicines).toBe(4);
    expect(cov.distinctGenerics).toBe(3);
    expect(cov.distinctManufacturers).toBe(2);
    expect(cov.verifiedCount).toBe(0);
    expect(cov.sourceListedCount).toBe(4);
    expect(coverageToCsv(cov)).toContain('status_source_listed,4,100.0%');
  });
});

describe('Phase 4 MediLens image prep & MediFind division/OSM helpers', () => {
  it('scores sharp vs blurry buffers and stretches low-contrast histograms', () => {
    const flat = new Uint8ClampedArray(64 * 64).fill(120);
    const sharp = new Uint8ClampedArray(64 * 64);
    for (let i = 0; i < sharp.length; i++) sharp[i] = (i % 8) < 4 ? 20 : 230;
    expect(laplacianSharpness(flat, 64, 64)).toBe(0);
    expect(laplacianSharpness(sharp, 64, 64)).toBeGreaterThan(200);

    const lowContrast = new Uint8ClampedArray(200);
    for (let i = 0; i < 200; i++) lowContrast[i] = i < 100 ? 100 : 140;
    const stretched = applyAutocontrast(lowContrast);
    expect(stretched[0]).toBe(0);
    expect(stretched[199]).toBe(255);
  });

  it('extracts brand, generic, strength, form, and manufacturer signals from OCR text', () => {
    const txt = 'Alatrol\nCetirizine Dihydrochloride 10 mg\nTablet\nSquare Pharmaceuticals PLC';
    const sig = extractPackageSignals(txt, []);
    expect(sig.brandCandidate).toBe('Alatrol');
    expect(sig.strengths).toEqual(['10 mg']);
    expect(sig.dosageForm).toBe('Tablet');
    expect(sig.manufacturerCandidate).toContain('Square');
  });

  it('maps every seeded Bangladesh district to one of the 8 official divisions and parses OSM nodes without inventing data', () => {
    const divs = new Set(SERVICE_AREAS_BD.map((a) => divisionOfDistrict(a.district)));
    expect(divs.has(null)).toBe(false);
    expect(divs.size).toBe(BANGLADESH_DIVISIONS.length);
    const bb = bboxAround({ lat: 23.7465, lng: 90.376 }, 2);
    expect(bb[0]).toBeLessThan(23.7465);
    expect(bb[2]).toBeGreaterThan(23.7465);

    const parsed = parseOverpassElements(
      [
        { type: 'node', id: 101, lat: 23.747, lon: 90.377, tags: { name: 'Lazz Pharma', 'name:bn': 'লাজ ফার্মা', 'addr:street': 'Mirpur Rd', phone: '+88029111111' } },
        { type: 'node', id: 102, lat: 23.748, lon: 90.376, tags: { amenity: 'pharmacy' } },
        { type: 'node', id: 103, lat: 24.9, lon: 91.8, tags: { name: 'Far Away Sylhet' } },
      ],
      { lat: 23.7465, lng: 90.376 },
      3,
    );
    expect(parsed).toHaveLength(2);
    expect(parsed[0].name).toBe('Lazz Pharma');
    expect(parsed[0].phone).toBe('+88029111111');
    expect(parsed[1].name).toBe('Unnamed Pharmacy (OpenStreetMap)');
    expect(parsed[1].phone).toBeNull();
    expect(parsed[1].address).toBeNull();
  });
});

describe('Phase 5 MediGuide clinical monograph & provenance helpers', () => {
  it('parses and serializes Serious adverse effects vs Precautions without losing plain starter text', () => {
    const plain = parseWarningsBlock('Exceeding maximum daily paracetamol limits can cause liver injury.');
    expect(plain.separated).toBe(false);
    expect(plain.seriousAdverseEffects).toBeNull();
    expect(plain.precautions).toContain('liver injury');

    const packed = serializeWarningsBlock('Anaphylaxis; hepatotoxicity.', 'Avoid alcohol.');
    expect(packed).toContain('[Serious adverse effects]');
    expect(packed).toContain('[Precautions]');
    const unpacked = parseWarningsBlock(packed);
    expect(unpacked.separated).toBe(true);
    expect(unpacked.seriousAdverseEffects).toBe('Anaphylaxis; hepatotoxicity.');
    expect(unpacked.precautions).toBe('Avoid alcohol.');

    expect(serializeWarningsBlock('', 'Plain precaution')).toBe('Plain precaution');
    expect(serializeWarningsBlock('', '')).toBeNull();
    expect(CLINICAL_SECTIONS).toHaveLength(9);
  });

  it('parses global and per-section source citations cleanly', () => {
    const simple = parseSectionSources('MedlinePlus NLM: Acetaminophen; WHO EML');
    expect(simple.globalRef).toBe('MedlinePlus NLM: Acetaminophen; WHO EML');
    expect(simple.perSection).toEqual({});

    const scoped = parseSectionSources('uses: WHO EML 23rd | precautions: MedlinePlus NLM | General DGDA note');
    expect(scoped.perSection.uses).toBe('WHO EML 23rd');
    expect(scoped.perSection.precautions).toBe('MedlinePlus NLM');
    expect(scoped.globalRef).toBe('General DGDA note');
  });

  it('strictly distinguishes Pharmacist-reviewed from Source-listed, Unverified, and Missing guides', () => {
    expect(guideVerificationMeta(null).state).toBe('missing');
    expect(guideVerificationMeta({ id: 'g1', medicine_id: 'm1', verification: 'source_listed', source_id: 's1' }).state).toBe('source_listed');
    expect(guideVerificationMeta({ id: 'g1', medicine_id: 'm1', verification: 'verified', source_id: 's1', reviewed_at: null }).state).toBe('unverified');
    expect(guideVerificationMeta({ id: 'g1', medicine_id: 'm1', verification: 'verified', source_id: 's1', reviewed_at: '2026-12-01' }).state).toBe('pharmacist_reviewed');
  });

  it('accepts safe HTTPS/local medicine image URLs and rejects unsafe schemes', () => {
    expect(resolveProductImage({ image_url: 'https://cdn.example/pack.png', image_source: 'Beximco' })).toEqual({
      url: 'https://cdn.example/pack.png',
      sourceLabel: 'Beximco',
    });
    expect(resolveProductImage({ image_url: '/images/medicines/napa.webp' })?.url).toBe('/images/medicines/napa.webp');
    expect(resolveProductImage({ image_url: 'javascript:alert(1)' })).toBeNull();
    expect(resolveProductImage({ image_url: 'http://insecure.example/img.png' })).toBeNull();
    expect(resolveProductImage({})).toBeNull();
  });

  it('ranks related medicines by same generic, shared ingredient, then same manufacturer', () => {
    const meds: Medicine[] = [
      { id: '1', brand_name: 'Napa', generic_name: 'Paracetamol', normalized_brand: 'napa', normalized_generic: 'paracetamol', strength: '500 mg', manufacturer: 'Beximco', verification: 'source_listed' },
      { id: '2', brand_name: 'Ace', generic_name: 'Paracetamol', normalized_brand: 'ace', normalized_generic: 'paracetamol', strength: '500 mg', manufacturer: 'Square', verification: 'source_listed' },
      { id: '3', brand_name: 'Napa Extra', generic_name: 'Paracetamol + Caffeine', normalized_brand: 'napa extra', normalized_generic: 'paracetamol + caffeine', strength: '500 mg + 65 mg', manufacturer: 'Beximco', verification: 'source_listed' },
      { id: '4', brand_name: 'Amdocal', generic_name: 'Amlodipine', normalized_brand: 'amdocal', normalized_generic: 'amlodipine', strength: '5 mg', manufacturer: 'Beximco', verification: 'source_listed' },
    ];
    const ings = [
      { id: 'i1', medicine_id: '1', ingredient_name: 'Paracetamol', normalized_name: 'paracetamol', strength: '500 mg' },
      { id: 'i2', medicine_id: '2', ingredient_name: 'Paracetamol', normalized_name: 'paracetamol', strength: '500 mg' },
      { id: 'i3', medicine_id: '3', ingredient_name: 'Paracetamol', normalized_name: 'paracetamol', strength: '500 mg' },
      { id: 'i4', medicine_id: '3', ingredient_name: 'Caffeine', normalized_name: 'caffeine', strength: '65 mg' },
      { id: 'i5', medicine_id: '4', ingredient_name: 'Amlodipine', normalized_name: 'amlodipine', strength: '5 mg' },
    ];
    const rel = findRelatedMedicines(meds[0], [ings[0]], meds, ings, 6);
    expect(rel.map((r) => [r.medicine.id, r.relation])).toEqual([
      ['2', 'same_generic'],
      ['3', 'shared_ingredient'],
      ['4', 'same_manufacturer'],
    ]);
  });
});

describe('Phase 6 MediScript & MediReminder helpers', () => {
  it('extracts editable prescription draft fields (doctor, date, medicines & instructions) without inventing data', () => {
    const sampleOcr = [
      'Prof. Dr. M. Karim',
      'Date: 01/12/2026',
      'Rx',
      '1. Tab. Napa 500 mg — 1+0+1 after meal for 5 days',
      '2. Cap. Seclo 20 mg 1+0+0 before breakfast',
    ].join('\n');
    const draft = parsePrescriptionDraft(sampleOcr);
    expect(draft.doctorName).toContain('Prof. Dr. M. Karim');
    expect(draft.prescribedOn).toBe('2026-12-01');
    expect(draft.items).toHaveLength(2);
    expect(draft.items[0].strength).toBe('500 mg');
    expect(draft.items[0].note).toContain('1+0+1');
    expect(draft.items[0].note).toContain('after meal');
    expect(draft.items[1].note).toContain('before breakfast');
  });

  it('filters prescriptions by doctor, date range, and medicine name and validates user storage paths', () => {
    const rxs = [
      { id: 'r1', doctor_name: 'Dr. Haque', prescribed_on: '2026-11-20', file_path: 'u1/a.pdf', ocr_text: null, notes: null, created_at: '2026-11-20T00:00:00Z' },
      { id: 'r2', doctor_name: 'Dr. Sultana', prescribed_on: '2026-12-01', file_path: null, ocr_text: null, notes: 'Followup', created_at: '2026-12-01T00:00:00Z' },
    ];
    const items = [
      { id: 'i1', prescription_id: 'r1', medicine_text: 'Napa 500 mg', medicine_id: null, note: '1+0+1' },
      { id: 'i2', prescription_id: 'r2', medicine_text: 'Seclo 20 mg', medicine_id: null, note: 'before meal' },
    ];
    expect(filterPrescriptions(rxs, items, { q: 'seclo' }).map((x) => x.id)).toEqual(['r2']);
    expect(filterPrescriptions(rxs, items, { q: 'haque' }).map((x) => x.id)).toEqual(['r1']);
    expect(filterPrescriptions(rxs, items, { dateFrom: '2026-11-25' }).map((x) => x.id)).toEqual(['r2']);

    expect(isValidUserStoragePath('u1/abc.pdf', 'u1')).toBe(true);
    expect(isValidUserStoragePath('u2/abc.pdf', 'u1')).toBe(false);
    expect(isValidUserStoragePath('u1/../u2/abc.pdf', 'u1')).toBe(false);
  });

  it('computes timezone-aware zoned timestamps, 14-day calendar, quiet hours, and adherence summary', () => {
    // 2026-12-01 08:00 Asia/Dhaka (+06:00) == 02:00 UTC
    const dhakaDue = zonedDateTime('2026-12-01', '08:00', 'Asia/Dhaka');
    expect(dhakaDue.toISOString()).toBe('2026-12-01T02:00:00.000Z');
    expect(ymdInTimeZone(new Date('2026-12-01T20:00:00.000Z'), 'Asia/Dhaka')).toBe('2026-12-02');

    const sched = {
      id: 's1',
      times: ['08:00', '20:00'],
      days_of_week: [2], // Tuesday (2026-12-01 is Tuesday)
      start_date: '2026-12-01',
      end_date: '2026-12-31',
      refill_on: null,
      active: true,
    };
    expect(occurrencesOnInTimeZone(sched, '2026-12-01', 'Asia/Dhaka').map((d) => d.toISOString())).toEqual([
      '2026-12-01T02:00:00.000Z',
      '2026-12-01T14:00:00.000Z',
    ]);
    expect(buildCalendarDays(new Date('2026-12-01T02:00:00.000Z'), 7, 'Asia/Dhaka')).toHaveLength(7);

    // Quiet hours wrap across midnight: 22:00 - 07:00
    expect(isInQuietHours(new Date('2026-12-01T17:00:00.000Z'), '22:00', '07:00', 'Asia/Dhaka')).toBe(true); // 23:00 Dhaka
    expect(isInQuietHours(new Date('2026-12-01T06:00:00.000Z'), '22:00', '07:00', 'Asia/Dhaka')).toBe(false); // 12:00 Dhaka

    expect(
      adherenceSummary([{ status: 'taken' }, { status: 'taken' }, { status: 'skipped' }, { status: 'missed' }]),
    ).toEqual({ taken: 2, skipped: 1, missed: 1, decided: 4, ratePct: 50 });
  });
});

describe('Phase 7 MediExpiry calendar-date expiry, OCR extraction, sorting & alert deduplication', () => {
  it('validates real calendar dates and evaluates expiry in Asia/Dhaka without UTC date shift', () => {
    expect(isValidCalendarDate('2026-12-31')).toBe(true);
    expect(isValidCalendarDate('2024-02-29')).toBe(true); // leap year
    expect(isValidCalendarDate('2026-02-29')).toBe(false);
    expect(isValidCalendarDate('2026-02-30')).toBe(false);
    expect(isValidCalendarDate('2026-13-01')).toBe(false);
    expect(calendarDaysBetween('2026-12-01', '2026-12-10')).toBe(9);

    // 2026-12-01T20:00:00Z is 2026-12-02 in Asia/Dhaka (+06:00), still 2026-12-01 in America/New_York
    const instant = new Date('2026-12-01T20:00:00.000Z');
    const dhaka = expiryStatusInTimeZone('2026-12-01', instant, 30, 'Asia/Dhaka');
    const ny = expiryStatusInTimeZone('2026-12-01', instant, 30, 'America/New_York');
    expect(dhaka).toEqual({ state: 'expired', days: -1, todayYmd: '2026-12-02' });
    expect(ny).toEqual({ state: 'expiring', days: 0, todayYmd: '2026-12-01' });

    // Custom threshold check (7 days vs 30 days)
    expect(expiryStatusInTimeZone('2026-12-15', new Date('2026-12-01T06:00:00Z'), 7, 'Asia/Dhaka').state).toBe('valid');
    expect(expiryStatusInTimeZone('2026-12-15', new Date('2026-12-01T06:00:00Z'), 30, 'Asia/Dhaka').state).toBe('expiring');
  });

  it('extracts batch and expiry candidate when readable, and returns null when unreadable', () => {
    expect(extractExpiryAndBatch('MFG 01/2025\nBatch No: BX-2409\nEXP 15/08/2027')).toEqual({
      expiryDate: '2027-08-15',
      monthOnly: false,
      batchNo: 'BX-2409',
    });
    expect(extractExpiryAndBatch('LOT 991A\nExpiry: 02/2028')).toEqual({
      expiryDate: '2028-02-29',
      monthOnly: true,
      batchNo: '991A',
    });
    expect(extractExpiryAndBatch('Blurry smudged foil label without date')).toEqual({
      expiryDate: null,
      monthOnly: false,
      batchNo: null,
    });
  });

  it('filters, sorts by nearest expiry, groups by month, and deduplicates daily notifications', async () => {
    const rows = [
      { id: '1', user_medicine_id: 'u1', brand_name: 'Zimax', batch_no: 'B2', expiry_date: '2027-05-01', quantity: 5, unit: 'pcs', archived: false },
      { id: '2', user_medicine_id: 'u2', brand_name: 'Napa', batch_no: 'B1', expiry_date: '2026-11-20', quantity: 10, unit: 'pcs', archived: false },
      { id: '3', user_medicine_id: 'u3', brand_name: 'Seclo', batch_no: 'B3', expiry_date: '2026-12-10', quantity: 8, unit: 'cap', archived: true },
    ];
    const now = new Date('2026-12-01T06:00:00Z');
    const active = filterAndSortInventory(rows, (r) => r.brand_name || '', { now, thresholdDays: 30, timeZone: 'Asia/Dhaka' });
    expect(active.map((a) => a.item.id)).toEqual(['2', '1']);
    expect(active[0].state).toBe('expired');
    expect(active[1].state).toBe('valid');
    expect(groupInventoryByMonth(active).map((g) => g.month)).toEqual(['2026-11', '2027-05']);

    // Deduplicate notifications within the same day/counts
    localStorage.clear();
    const notifCtor = vi.fn();
    Object.defineProperty(window, 'Notification', {
      configurable: true,
      value: Object.assign(notifCtor, { permission: 'granted' }),
    });
    const sent1 = await dispatchExpiryAlertsOnce('u-1', '2026-12-01', 1, 0, 30, { enabled: true, expiryAlerts: true });
    const sent2 = await dispatchExpiryAlertsOnce('u-1', '2026-12-01', 1, 0, 30, { enabled: true, expiryAlerts: true });
    expect(sent1).toBe(true);
    expect(sent2).toBe(false);
    expect(notifCtor).toHaveBeenCalledTimes(1);
  });
});

describe('Phase 8 MediTranslate leaflet segmentation, provider abstraction & integrity audit', () => {
  it('segments English, Bangla, and mixed leaflets across clinical headings without omitting paragraphs', () => {
    const enLeaflet = [
      'Napa 500 mg Tablet',
      'Active ingredient: Each tablet contains Paracetamol 500 mg.',
      'Uses: Relief of mild-to-moderate pain and fever.',
      'Dosage & Instructions: Follow your doctor instructions.',
      'Warnings: Overdose can cause severe liver injury.',
      'Side effects: Rare skin rash or hypersensitivity reactions.',
      'Contraindications: Severe hepatic impairment.',
      'Storage: Store below 30 C away from children.',
      'Manufactured by Beximco Pharmaceuticals Ltd.',
      'Additional regulatory leaflet note.',
    ].join('\n\n');

    const sections = extractLeafletSections(enLeaflet, { ocrConfidence: 88, isBlurry: false });
    expect(sections.map((s) => s.key)).toEqual([
      'product_name',
      'active_ingredients',
      'uses',
      'instructions',
      'warnings',
      'side_effects',
      'contraindications',
      'storage',
      'manufacturer',
      'other',
    ]);
    expect(sections.every((s) => !s.uncertain)).toBe(true);

    const bnText = 'নাপা ৫০০ মি.গ্রা.\nসতর্কতা: লিভারের রোগে চিকিৎসকের পরামর্শ নিন।';
    expect(detectTextLanguage(bnText)).toBe('bn');
    expect(detectTextLanguage('Napa 500 mg — সতর্কতা: খাবারের পর সেবন করুন।')).toBe('mixed');
    const uncertainSecs = extractLeafletSections('Napa ??? ###', { ocrConfidence: 42, isBlurry: true });
    expect(uncertainSecs[0].uncertain).toBe(true);
  });

  it('audits translated clinical numbers and negations and detects medical terminology', () => {
    expect(auditTranslationIntegrity('Contains 500 mg Paracetamol.', 'এতে ৫০০ মিলিগ্রাম প্যারাসিটামল আছে।').flagged).toBe(false);
    const numDrop = auditTranslationIntegrity('Contains 500 mg Paracetamol.', 'এতে প্যারাসিটামল আছে।');
    expect(numDrop.flagged).toBe(true);

    const negDrop = auditTranslationIntegrity('Do not take with alcohol.', 'অ্যালকোহলের সাথে নিন।');
    expect(negDrop.flagged).toBe(true);

    const terms = detectMedicalTerms('Contraindications: hypersensitivity, hepatotoxicity, renal impairment.');
    expect(terms.map((t) => t.term)).toEqual(['Contraindication', 'Hypersensitivity', 'Hepatic impairment / Hepatotoxicity', 'Renal impairment']);
  });

  it('supports LibreTranslate, self-hosted NMT, MyMemory, and throws TranslationUnavailableError when unconfigured', async () => {
    expect(resolveTranslationProvider({ VITE_TRANSLATE_PROVIDER: 'none' }).configured).toBe(false);
    expect(resolveTranslationProvider({ VITE_TRANSLATE_PROVIDER: 'libretranslate', VITE_LIBRETRANSLATE_URL: 'http://localhost:5000/' })).toMatchObject({
      id: 'libretranslate',
      endpoint: 'http://localhost:5000',
      configured: true,
    });
    expect(resolveTranslationProvider({ VITE_TRANSLATE_PROVIDER: 'self_hosted', VITE_SELF_HOSTED_TRANSLATE_URL: 'http://localhost:8000/translate' }).configured).toBe(true);

    await expect(
      translateWithProvider('Napa 500 mg', 'en', 'bn', { providerOverride: resolveTranslationProvider({ VITE_TRANSLATE_PROVIDER: 'none' }) }),
    ).rejects.toBeInstanceOf(TranslationUnavailableError);

    const ltFetch = vi.fn(async () => new Response(JSON.stringify({ translatedText: 'নাপা ৫০০ মি.গ্রা.' })));
    const ltRes = await translateWithProvider('Napa 500 mg', 'en', 'bn', {
      providerOverride: resolveTranslationProvider({ VITE_TRANSLATE_PROVIDER: 'libretranslate', VITE_LIBRETRANSLATE_URL: 'http://localhost:5000' }),
      fetchImpl: ltFetch as any,
    });
    expect(ltRes).toEqual({ translatedText: 'নাপা ৫০০ মি.গ্রা.', engine: 'libretranslate', engineVersion: 'libretranslate-v1' });
  });
});

describe('Phase 9 MediSafe safety logic', () => {
  it('separates confirmed vs potential/incomplete interactions, ignores unverified rows, and rejects invalid severities', () => {
    const items = [
      { medicine_id: 'm1', normalized_name: 'amlodipine', ingredient_name: 'Amlodipine' },
      { medicine_id: 'm2', normalized_name: 'simvastatin', ingredient_name: 'Simvastatin' },
      { medicine_id: 'm3', normalized_name: 'ibuprofen', ingredient_name: 'Ibuprofen' },
    ];
    const rows = [
      {
        id: 'i1',
        ingredient_a: 'amlodipine',
        ingredient_b: 'simvastatin',
        severity: 'moderate',
        description: 'Increases simvastatin exposure.',
        description_bn: 'সিমভাস্ট্যাটিনের মাত্রা বাড়তে পারে।',
        evidence_level: 'confirmed' as const,
        source_id: 'src1',
        verified: true,
      },
      {
        id: 'i2',
        ingredient_a: 'amlodipine',
        ingredient_b: 'ibuprofen',
        severity: 'unknown-custom',
        description: 'Potential additive blood pressure effect.',
        evidence_level: 'potential' as const,
        source_id: 'src1',
        verified: true,
      },
      {
        id: 'i3',
        ingredient_a: 'ibuprofen',
        ingredient_b: 'simvastatin',
        severity: 'major',
        description: 'Unverified draft row must be ignored.',
        evidence_level: 'confirmed' as const,
        source_id: null,
        verified: false,
      },
    ];

    const res = findCategorizedInteractions(items, rows);
    expect(res.confirmed).toHaveLength(1);
    expect(res.potential).toHaveLength(1);
    expect(res.all).toHaveLength(2);
    expect(interactionSeverityLabel(rows[0])).toBe('moderate');
    expect(interactionSeverityLabel(rows[1])).toBeNull();
    expect(interactionSeverityLabel(rows[2])).toBeNull();
    expect(coverage(items, rows)).toEqual({ total: 3, covered: 2 });
  });

  it('never infers interactions from similar brand/ingredient names and detects external watch-outs for single-medicine checks', () => {
    const singleMed = [{ medicine_id: 'm1', normalized_name: 'ciprofloxacin', ingredient_name: 'Ciprofloxacin' }];
    const rows = [
      {
        id: 'i-caf',
        ingredient_a: 'caffeine',
        ingredient_b: 'ciprofloxacin',
        severity: 'moderate',
        description: 'Ciprofloxacin prolongs caffeine effects.',
        evidence_level: 'confirmed' as const,
        source_id: 'nlm',
        verified: true,
      },
    ];
    expect(findCategorizedInteractions(singleMed, rows).all).toHaveLength(0);
    const watchouts = findExternalWatchouts(singleMed, rows);
    expect(watchouts).toHaveLength(1);
    expect(watchouts[0].otherIngredient).toBe('caffeine');

    // Similar names ("naproxen" vs "napa") do not create false interaction or duplicate hits
    expect(
      duplicateIngredients([
        { medicine_id: 'm1', normalized_name: 'paracetamol', ingredient_name: 'Paracetamol' },
        { medicine_id: 'm2', normalized_name: 'naproxen', ingredient_name: 'Naproxen' },
      ]),
    ).toHaveLength(0);

    const report = buildSafetySummaryText({
      medicineNames: ['Ciprocin 500'],
      unknownMedicines: ['Herbal Tonic'],
      duplicateCount: 0,
      confirmedCount: 0,
      potentialCount: 0,
      coverageCovered: 0,
      coverageTotal: 0,
      lang: 'en',
    });
    expect(report).toContain('Herbal Tonic');
    expect(report).toContain('never establishes safety');
  });
});

describe('Phase 9 MediCompare comparison logic', () => {
  it('builds all 14 comparison rows, detects differences, avoids fake prices, and distinguishes source-listed vs pharmacist-reviewed', () => {
    const medA: Medicine = {
      id: 'a',
      brand_name: 'Napa',
      brand_name_bn: 'নাপা',
      generic_name: 'Paracetamol',
      generic_name_bn: 'প্যারাসিটামল',
      normalized_brand: 'napa',
      normalized_generic: 'paracetamol',
      strength: '500 mg',
      dosage_form: 'Tablet',
      manufacturer: 'Beximco Pharmaceuticals',
      price_bdt: null,
      source_id: 'src1',
      verification: 'source_listed',
    };
    const medB: Medicine = {
      id: 'b',
      brand_name: 'Napa Extend',
      generic_name: 'Paracetamol',
      normalized_brand: 'napa extend',
      normalized_generic: 'paracetamol',
      strength: '665 mg',
      dosage_form: 'Extended-release tablet',
      release_mechanism: 'Extended-release',
      manufacturer: 'Beximco Pharmaceuticals',
      price_bdt: 2.0,
      source_id: 'src1',
      verification: 'verified',
    };

    expect(extractReleaseMechanism(medA, null)).toBeNull();
    expect(extractReleaseMechanism(medB, null)).toBe('Extended-release');

    const rows = buildComparisonRows(
      [medA, medB],
      {
        a: [{ id: '1', medicine_id: 'a', ingredient_name: 'Paracetamol', normalized_name: 'paracetamol', strength: '500 mg' }],
        b: [{ id: '2', medicine_id: 'b', ingredient_name: 'Paracetamol', normalized_name: 'paracetamol', strength: '665 mg' }],
      },
      {
        a: {
          id: 'ga',
          medicine_id: 'a',
          uses: 'Fever and mild pain.',
          warnings: '[Serious adverse effects]\nLiver toxicity in overdose.\n\n[Precautions]\nAvoid duplicate paracetamol.',
          source_id: 'src1',
          verification: 'source_listed',
          reviewed_at: null,
        },
        b: {
          id: 'gb',
          medicine_id: 'b',
          uses: 'Extended analgesia.',
          side_effects: 'Rare rash.',
          contraindications: 'Severe hepatic impairment.',
          source_id: 'src1',
          verification: 'verified',
          reviewed_at: '2026-04-01',
        },
      },
      { src1: { id: 'src1', name: 'NLM DailyMed' } },
      'en',
    );

    expect(rows).toHaveLength(14);
    expect(rows.map((r) => r.key)).toEqual([
      'brand',
      'generic',
      'ingredients',
      'strength',
      'dosage_form',
      'release_mechanism',
      'manufacturer',
      'price',
      'uses',
      'side_effects',
      'warnings',
      'contraindications',
      'sources',
      'verification',
    ]);

    const priceRow = rows.find((r) => r.key === 'price')!;
    expect(priceRow.values).toEqual([null, '৳2.00']);
    expect(priceRow.differs).toBe(true);

    const verRow = rows.find((r) => r.key === 'verification')!;
    expect(verRow.verificationStates).toEqual(['source_listed', 'pharmacist_reviewed']);

    const diffSummary = analyzeComparisonDifferences([medA, medB], rows);
    expect(diffSummary.allSameGeneric).toBe(true);
    expect(diffSummary.differingKeys).toContain('strength');
    expect(diffSummary.differingKeys).toContain('release_mechanism');

    const exported = formatComparisonExport([medA, medB], rows, 'en');
    expect(exported).toContain('automatically interchangeable');
    expect(exported).toContain('Not available');
  });
});

describe('MyMemory email parameter & quota/API failure handling', () => {
  it('appends de= email query param and throws clear errors on HTTP 429/503 or quota-exceeded payloads', async () => {
    const okFetch = vi.fn(async () => new Response(JSON.stringify({ responseStatus: 200, responseData: { translatedText: 'নাপা' } })));
    const okRes = await translate('Napa', 'en', 'bn', okFetch as any, 'rafeulislam03@gmail.com');
    expect(okRes).toBe('নাপা');
    expect(String((okFetch.mock.calls[0] as any)[0])).toContain('de=rafeulislam03%40gmail.com');

    const httpErrFetch = vi.fn(async () => new Response('Rate limited', { status: 429 }));
    await expect(translate('Napa', 'en', 'bn', httpErrFetch as any)).rejects.toThrow(/Translation service error \(429\)/);

    const quotaJsonFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          responseStatus: 429,
          responseDetails: 'MYMEMORY WARNING: YOU USED ALL AVAILABLE FREE TRANSLATIONS FOR TODAY.',
        }),
      ),
    );
    await expect(translate('Napa', 'en', 'bn', quotaJsonFetch as any)).rejects.toThrow(/MYMEMORY WARNING/);
  });
});

describe('critical repair — MediGuide generic resolution, MediSafe overlaps, MediLens OCR & MediFind Overpass/Nominatim', () => {
  it('resolves direct DB guides, live generic DB inheritance (Ace -> Paracetamol), and NLM source-listed references without inventing missing drugs', () => {
    expect(DETAIL_CLINICAL_SECTIONS).toHaveLength(10);
    const preg = parsePregnancyBreastfeedingBlock('[Pregnancy]\nConsult physician.\n\n[Breastfeeding]\nLow milk transfer.');
    expect(preg.separated).toBe(true);
    expect(preg.pregnancy).toContain('Consult physician');
    expect(preg.breastfeeding).toContain('Low milk transfer');

    const napa: Medicine = {
      id: 'm-napa',
      brand_name: 'Napa',
      generic_name: 'Paracetamol',
      normalized_brand: 'napa',
      normalized_generic: 'paracetamol',
      strength: '500 mg',
      verification: 'source_listed',
    };
    const ace: Medicine = {
      id: 'm-ace',
      brand_name: 'Ace',
      generic_name: 'Paracetamol',
      normalized_brand: 'ace',
      normalized_generic: 'paracetamol',
      strength: '500 mg',
      verification: 'source_listed',
    };
    const alatrol: Medicine = {
      id: 'm-alatrol',
      brand_name: 'Alatrol',
      generic_name: 'Cetirizine Dihydrochloride',
      normalized_brand: 'alatrol',
      normalized_generic: 'cetirizine dihydrochloride',
      strength: '10 mg',
      verification: 'source_listed',
    };
    const unknownDrug: Medicine = {
      id: 'm-unk',
      brand_name: 'UnmappedX',
      generic_name: 'NovelCompoundZ',
      normalized_brand: 'unmappedx',
      normalized_generic: 'novelcompoundz',
      strength: '10 mg',
      verification: 'unverified',
    };
    const dbGuides = [
      {
        id: 'g-napa',
        medicine_id: 'm-napa',
        uses: 'Pain and fever.',
        source_id: 'src-nlm',
        verification: 'source_listed' as const,
        reviewed_at: null,
      },
    ];

    const rAce = resolveClinicalGuide(ace, [napa, ace, alatrol, unknownDrug], dbGuides);
    expect(rAce.origin).toBe('generic_db');
    expect(rAce.inheritedFromBrand).toBe('Napa');
    expect(rAce.guide?.uses).toBe('Pain and fever.');

    const rAlatrol = resolveClinicalGuide(alatrol, [napa, ace, alatrol, unknownDrug], dbGuides);
    expect(rAlatrol.origin).toBe('generic_reference');
    expect(rAlatrol.guide?.verification).toBe('source_listed');
    expect(rAlatrol.guide?.reviewed_at).toBeNull();
    expect(rAlatrol.externalSource?.url).toContain('medlineplus.gov');

    const rUnk = resolveClinicalGuide(unknownDrug, [napa, ace, alatrol, unknownDrug], dbGuides);
    expect(rUnk.origin).toBe('missing');
    expect(rUnk.guide).toBeNull();
  });

  it('detects same-class therapeutic overlaps and strictly exact unlisted ingredient interaction hits', () => {
    const overlaps = findTherapeuticOverlaps([
      { medicine_id: 'm1', normalized_name: 'omeprazole', ingredient_name: 'Omeprazole' },
      { medicine_id: 'm2', normalized_name: 'esomeprazole', ingredient_name: 'Esomeprazole' },
    ]);
    expect(overlaps).toHaveLength(1);
    expect(overlaps[0].className).toContain('PPI');

    const verifiedRows = [
      {
        id: 'int1',
        ingredient_a: 'azithromycin',
        ingredient_b: 'warfarin',
        severity: 'major',
        description: 'Bleeding risk',
        source_id: 'src1',
        verified: true,
        evidence_level: 'confirmed' as const,
      },
      {
        id: 'int2',
        ingredient_a: 'azithromycin',
        ingredient_b: 'aspirin',
        severity: 'minor',
        description: 'Unverified',
        source_id: 'src1',
        verified: false,
        evidence_level: 'potential' as const,
      },
    ];
    const unlistedHits = findUnlistedIngredientHits(
      [{ medicine_id: 'm-zimax', normalized_name: 'azithromycin', ingredient_name: 'Azithromycin' }],
      ['Warfarin', 'Aspirin'],
      verifiedRows,
    );
    expect(unlistedHits).toHaveLength(1);
    expect(unlistedHits[0].row.id).toBe('int1');
  });

  it('repairs OCR confusables, applies adaptive thresholding & sharpening, and caps low-confidence OCR matches', () => {
    expect(repairOcrConfusables('N4pa')).toBe('napa');
    expect(repairOcrConfusables('500')).toBe('500');
    const gray = new Uint8ClampedArray([240, 240, 240, 240, 20, 240, 240, 240, 240]);
    const sharp = applyUnsharpMask(gray, 3, 3, 0.5);
    expect(sharp[4]).toBeLessThanOrEqual(gray[4]);
    const bin = applyAdaptiveThreshold(gray, 3, 3, 1, 10);
    expect(bin[4]).toBe(0);

    const catalogue = [
      {
        id: 'med-napa',
        brand_name: 'Napa',
        brand_name_bn: 'নাপা',
        generic_name: 'Paracetamol',
        generic_name_bn: 'প্যারাসিটামল',
        normalized_brand: 'napa',
        normalized_generic: 'paracetamol',
        strength: '500 mg',
        dosage_form: 'Tablet',
        manufacturer: 'Beximco Pharmaceuticals Ltd.',
        verification: 'source_listed' as const,
      },
      cat('med-seclo', 'Seclo', 'Omeprazole', '20 mg'),
    ];
    const ocrNapaHit = matchMedicines('N4pa\nParacetamoI BP 500 mg\nBeximco', catalogue);
    expect(ocrNapaHit[0].medicine.id).toBe('med-napa');
    expect(ocrNapaHit[0].confidence).toBe('high');

    const lowConfCap = matchMedicines('N4pa 500 mg Beximco', catalogue, 5, { ocrConfidence: 34 });
    expect(lowConfCap[0].medicine.id).toBe('med-napa');
    expect(lowConfCap[0].confidence).not.toBe('high');

    const bnHit = matchMedicines('নাপা ৫০০ মি.গ্রা.', catalogue);
    expect(bnHit[0].medicine.id).toBe('med-napa');
  });

  it('deduplicates co-located OSM nodes & ways, fails over on primary Overpass error, and classifies timeouts', async () => {
    clearOsmCache();
    const deduped = parseOverpassElements(
      [
        { type: 'node', id: 1, lat: 23.8042, lon: 90.3667, tags: { amenity: 'pharmacy', name: 'Lazz Pharma' } },
        {
          type: 'way',
          id: 2,
          center: { lat: 23.80422, lon: 90.36672 },
          tags: { amenity: 'pharmacy', name: 'Lazz Pharma', 'addr:street': 'Mirpur Road', phone: '+8801700000000' },
        },
      ],
      { lat: 23.8042, lng: 90.3667 },
      5,
    );
    expect(deduped).toHaveLength(1);
    expect(deduped[0].address).toBe('Mirpur Road');

    const failoverFetch = vi
      .fn()
      .mockResolvedValueOnce(new Response('Bad Gateway', { status: 502 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            elements: [{ type: 'node', id: 9, lat: 23.805, lon: 90.367, tags: { amenity: 'pharmacy', name: 'Mirpur Model Pharmacy' } }],
          }),
          { status: 200 },
        ),
      );

    const res = await fetchNearbyOsmPharmaciesDetailed({ lat: 23.8042, lng: 90.3667 }, 3, failoverFetch as any, {
      bypassCache: true,
      backoffBaseMs: 0,
      endpoints: [
        { url: 'https://primary.test/api', timeoutMs: 2000 },
        { url: 'https://fallback.test/api', timeoutMs: 2000 },
      ],
    });
    expect(res.endpoint).toBe('https://fallback.test/api');
    expect(res.items[0].name).toBe('Mirpur Model Pharmacy');

    clearOsmCache();
    const timeoutFetch = vi.fn().mockRejectedValue(Object.assign(new Error('timeout'), { name: 'TimeoutError' }));
    await expect(
      fetchNearbyOsmPharmaciesDetailed({ lat: 23.8042, lng: 90.3667 }, 3, timeoutFetch as any, {
        bypassCache: true,
        backoffBaseMs: 0,
        endpoints: [{ url: 'https://slow.test/api', timeoutMs: 100 }],
      }),
    ).rejects.toMatchObject({ name: OverpassError.name, kind: 'timeout' });
  });

  it('geocodes Bangladesh addresses with Nominatim caching and rate-limited fallback to seeded service areas', async () => {
    clearGeocodeCache();
    resetGeocodeRateLimitForTests();
    const mockGeoFetch = vi.fn(async () =>
      new Response(JSON.stringify([{ lat: '23.8083', lon: '90.3682', display_name: 'Mirpur 10, Dhaka, Bangladesh' }])),
    );
    const first = await geocodeAddress('Mirpur 10, Dhaka', [], mockGeoFetch as any, { minIntervalMs: 0 });
    const second = await geocodeAddress('mirpur 10,   dhaka', [], mockGeoFetch as any, { minIntervalMs: 0 });
    expect(first?.source).toBe('nominatim');
    expect(second?.fromCache).toBe(true);
    expect(mockGeoFetch).toHaveBeenCalledTimes(1);

    clearGeocodeCache();
    const errGeoFetch = vi.fn(async () => new Response('rate limit', { status: 429 }));
    const areaFallback = await geocodeAddress(
      'Dhanmondi',
      [{ id: 'a1', district: 'Dhaka', locality: 'Dhanmondi', lat: 23.7465, lng: 90.376 }],
      errGeoFetch as any,
      { minIntervalMs: 0 },
    );
    expect(areaFallback?.source).toBe('service_area');
    expect(areaFallback?.lat).toBeCloseTo(23.7465, 4);
  });
});
