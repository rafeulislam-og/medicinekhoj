/**
 * Probes official Bangladesh medicine / terminology endpoints without inventing URLs:
 *  - DGDA / DGHS FHIR IG & server: https://fhir.dghs.gov.bd/
 *  - DGHS Open Concept Lab (OCL): https://tr.ocl.dghs.gov.bd/
 * Run: npx tsx scripts/check-official-sources.ts
 */
const PROBES = [
  { name: 'DGHS FHIR root', url: 'https://fhir.dghs.gov.bd/' },
  { name: 'DGHS FHIR R4 CapabilityStatement (/metadata)', url: 'https://fhir.dghs.gov.bd/metadata' },
  { name: 'DGHS FHIR Core IG (/core/index.html)', url: 'https://fhir.dghs.gov.bd/core/index.html' },
  { name: 'DGHS OCL root', url: 'https://tr.ocl.dghs.gov.bd/' },
  { name: 'DGHS OCL public sources API (/api/orgs/)', url: 'https://tr.ocl.dghs.gov.bd/orgs/' },
];

async function main() {
  for (const p of PROBES) {
    try {
      const res = await fetch(p.url, { redirect: 'follow', signal: AbortSignal.timeout(15000), headers: { Accept: 'application/fhir+json, application/json, text/html' } });
      const ct = res.headers.get('content-type') ?? 'unknown';
      console.log(`[${res.status}] ${p.name} -> ${res.url} (${ct})`);
    } catch (e) {
      console.log(`[ERR] ${p.name} -> ${(e as Error).message}`);
    }
  }
  console.log('\nNote: Do not scrape or bulk-import without verifying DGDA/DGHS redistribution terms. Use scripts/import-medicines.ts with authorized CSV exports.');
}

void main();
