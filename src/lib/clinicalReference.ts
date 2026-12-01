/**
 * Source-listed, generic-level clinical monographs derived exclusively from public-domain U.S. NLM MedlinePlus
 * Drug Information and WHO Model List of Essential Medicines references.
 * - All entries carry `verification = 'source_listed'` and `reviewed_at = null` (NEVER pharmacist-reviewed).
 * - Never fabricates brand-specific dosing or unverified efficacy claims.
 */
import type { Guide, Medicine, Source } from './medicines';

export interface GenericClinicalReference {
  normalized_generic: string;
  generic_label: string;
  uses: string;
  mechanism: string;
  benefits: string;
  side_effects: string;
  warnings: string;
  contraindications: string;
  pregnancy_info: string;
  storage: string;
  source_name: string;
  source_url: string;
  source_ref: string;
}

export const CLINICAL_REFERENCE_SOURCE_NAME = 'WHO Model List of Essential Medicines & MedlinePlus (U.S. NLM)';
export const CLINICAL_REFERENCE_LICENCE_NOTE =
  'Public-domain clinical drug monographs from the U.S. National Library of Medicine (MedlinePlus) and WHO Essential Medicines reference. Displayed as source-listed generic reference; not a substitute for pharmacist review.';

const MEDLINE_SOURCE_BASE = 'WHO EML 23rd List & U.S. NLM MedlinePlus';

export const CLINICAL_REFERENCE_BY_GENERIC: Record<string, GenericClinicalReference> = {
  paracetamol: {
    normalized_generic: 'paracetamol',
    generic_label: 'Paracetamol (Acetaminophen)',
    uses: 'Relief of mild-to-moderate pain (such as headache, dental pain, musculoskeletal ache) and reduction of fever.',
    mechanism:
      'Analgesic and antipyretic acting predominantly in the central nervous system via inhibition of prostaglandin synthesis.',
    benefits:
      'Reduces fever and relieves mild-to-moderate pain without the gastrointestinal mucosal irritation typically seen with NSAIDs.',
    side_effects: 'Generally well tolerated within recommended limits; rare skin rash or allergic reactions.',
    warnings:
      '[Serious adverse effects]\nExceeding the maximum daily paracetamol limit or accidentally combining multiple paracetamol-containing medicines can cause severe, potentially fatal liver injury (hepatotoxicity) and rare serious skin reactions.\n\n[Precautions]\nCheck all co-taken cold, flu, or pain products for paracetamol/acetaminophen content. Avoid heavy alcohol use and consult a doctor if you have pre-existing liver disease.',
    contraindications: 'Known hypersensitivity to paracetamol/acetaminophen or severe active hepatic failure.',
    pregnancy_info:
      '[Pregnancy]\nFrequently chosen when fever or pain relief is clinically indicated in pregnancy; use the lowest effective dose for the shortest duration after medical advice.\n\n[Breastfeeding]\nExcreted into breast milk in small amounts and generally compatible with breastfeeding at standard doses.',
    storage: 'Store below 30 C in a dry place, protected from direct light and out of reach of children.',
    source_name: CLINICAL_REFERENCE_SOURCE_NAME,
    source_url: 'https://medlineplus.gov/druginfo/meds/a681004.html',
    source_ref:
      `${MEDLINE_SOURCE_BASE}: Acetaminophen (a681004) | uses: NLM MedlinePlus Acetaminophen | serious_adverse_effects: NLM MedlinePlus Liver Warning | pregnancy_info: NLM MedlinePlus Pregnancy & Lactation`,
  },
  'paracetamol + caffeine': {
    normalized_generic: 'paracetamol + caffeine',
    generic_label: 'Paracetamol + Caffeine',
    uses: 'Short-term relief of mild-to-moderate pain such as tension headache, migraine headache, dental pain, or fever when combination analgesia is appropriate.',
    mechanism:
      'Paracetamol acts centrally as an analgesic/antipyretic by inhibiting prostaglandin synthesis, while caffeine is a methylxanthine CNS stimulant that acts as an analgesic adjuvant.',
    benefits: 'Enhances headache and pain relief compared with plain paracetamol in appropriate adult patients.',
    side_effects: 'Nervousness, restlessness, insomnia, rapid heartbeat, nausea, or stomach irritation (from caffeine); rare hypersensitivity rash.',
    warnings:
      '[Serious adverse effects]\nOverdose of the paracetamol component can cause severe, life-threatening liver damage. Excessive caffeine intake may provoke tachyarrhythmias or pronounced agitation.\n\n[Precautions]\nCount total daily paracetamol from all products and limit additional caffeinated coffee, tea, or soft drinks. Not appropriate for young children without medical direction.',
    contraindications: 'Hypersensitivity to paracetamol or caffeine; severe hepatic impairment; conditions where stimulant exposure is unsafe.',
    pregnancy_info:
      '[Pregnancy]\nHigh caffeine intake during pregnancy is discouraged by obstetric guidelines; consult a physician before using caffeine-containing analgesics in pregnancy.\n\n[Breastfeeding]\nCaffeine passes into breast milk and may cause fussiness or poor sleep in nursing infants if maternal intake is high.',
    storage: 'Store below 30 C in a dry place, protected from light and out of reach of children.',
    source_name: CLINICAL_REFERENCE_SOURCE_NAME,
    source_url: 'https://medlineplus.gov/druginfo/meds/a681004.html',
    source_ref:
      `${MEDLINE_SOURCE_BASE}: Acetaminophen (a681004) & Caffeine Adjuvant | uses: NLM MedlinePlus Acetaminophen | precautions: NLM MedlinePlus Hepatotoxicity & Caffeine Warning`,
  },
  omeprazole: {
    normalized_generic: 'omeprazole',
    generic_label: 'Omeprazole',
    uses: 'Treatment of gastroesophageal reflux disease (GERD), heartburn, peptic ulcer disease, erosive esophagitis, and Helicobacter pylori eradication regimens under medical supervision.',
    mechanism:
      'Proton pump inhibitor (PPI) that irreversibly inhibits the H+/K+-ATPase proton pump in gastric parietal cells, suppressing gastric acid secretion.',
    benefits: 'Reduces stomach acid exposure, relieving acid reflux symptoms and allowing esophageal or gastroduodenal mucosa to heal.',
    side_effects: 'Headache, nausea, abdominal pain, diarrhoea, constipation, or flatulence.',
    warnings:
      '[Serious adverse effects]\nLong-term or high-dose PPI use has been associated with hypomagnesemia, Clostridioides difficile-associated diarrhoea, vitamin B12 deficiency, acute interstitial nephritis, and increased risk of osteoporotic fractures.\n\n[Precautions]\nSeek medical assessment before long-term self-treatment if alarm symptoms exist (difficulty swallowing, unintended weight loss, vomiting blood, or black stools). Avoid duplicate therapy with another PPI.',
    contraindications: 'Known hypersensitivity to omeprazole or other substituted benzimidazoles; co-administration with rilpivirine-containing antiretroviral products.',
    pregnancy_info:
      '[Pregnancy]\nUse during pregnancy only when clinically advised after discussing benefits and risks with a physician.\n\n[Breastfeeding]\nOmeprazole enters breast milk in low amounts; consult a healthcare provider before use while breastfeeding.',
    storage: 'Store below 25 C in a dry, tightly closed container protected from moisture and light.',
    source_name: CLINICAL_REFERENCE_SOURCE_NAME,
    source_url: 'https://medlineplus.gov/druginfo/meds/a693050.html',
    source_ref: `${MEDLINE_SOURCE_BASE}: Omeprazole (a693050)`,
  },
  esomeprazole: {
    normalized_generic: 'esomeprazole',
    generic_label: 'Esomeprazole',
    uses: 'Management of gastroesophageal reflux disease (GERD), erosive esophagitis, gastric/duodenal ulcers, Zollinger-Ellison syndrome, and prevention of NSAID-associated gastric ulcers.',
    mechanism:
      'S-isomer of omeprazole; proton pump inhibitor that suppresses gastric acid secretion by specifically blocking the H+/K+-ATPase pump in gastric parietal cells.',
    benefits: 'Provides sustained reduction of gastric acidity to relieve reflux symptoms and promote healing of acid-related mucosal injury.',
    side_effects: 'Headache, abdominal discomfort, nausea, diarrhoea, constipation, flatulence, or dry mouth.',
    warnings:
      '[Serious adverse effects]\nProlonged use carries risks of Clostridioides difficile diarrhoea, severe hypomagnesemia, fundic gland polyps, cutaneous/systemic lupus erythematosus, and bone fracture risk (hip, wrist, spine).\n\n[Precautions]\nDo not combine with omeprazole or other PPIs. Evaluate alarm symptoms (dysphagia, persistent vomiting, unexplained weight loss, GI bleeding) promptly with a physician.',
    contraindications: 'Hypersensitivity to esomeprazole, omeprazole, or substituted benzimidazoles; concomitant rilpivirine-containing therapy.',
    pregnancy_info:
      '[Pregnancy]\nUse during pregnancy only if clearly needed and directed by a physician.\n\n[Breastfeeding]\nLimited data show small amounts of the racemate (omeprazole) pass into breast milk; obtain medical advice before nursing.',
    storage: 'Store at room temperature below 25-30 C in a dry place away from heat and moisture.',
    source_name: CLINICAL_REFERENCE_SOURCE_NAME,
    source_url: 'https://medlineplus.gov/druginfo/meds/a699054.html',
    source_ref: `${MEDLINE_SOURCE_BASE}: Esomeprazole (a699054)`,
  },
  pantoprazole: {
    normalized_generic: 'pantoprazole',
    generic_label: 'Pantoprazole',
    uses: 'Short-term and maintenance management of erosive esophagitis associated with GERD and pathological hypersecretory conditions under physician guidance.',
    mechanism:
      'Proton pump inhibitor that covalently binds the gastric parietal cell H+/K+-ATPase enzyme system to inhibit final-step acid secretion.',
    benefits: 'Suppresses basal and stimulated gastric acid secretion; has comparatively lower CYP2C19 inhibition than omeprazole or esomeprazole.',
    side_effects: 'Headache, diarrhoea, nausea, abdominal pain, dizziness, or flatulence.',
    warnings:
      '[Serious adverse effects]\nChronic therapy has been associated with C. difficile-associated diarrhoea, hypomagnesemia, vitamin B12 malabsorption, acute tubulointerstitial nephritis, and fragility fractures.\n\n[Precautions]\nSwallow delayed-release tablets whole without crushing or chewing. Do not take concurrently with another PPI.',
    contraindications: 'Known hypersensitivity to pantoprazole or other substituted benzimidazoles; concurrent rilpivirine products.',
    pregnancy_info:
      '[Pregnancy]\nUse during pregnancy only when advised by a physician.\n\n[Breastfeeding]\nDetected in human milk in trace amounts; consult a physician regarding breastfeeding.',
    storage: 'Store at room temperature below 30 C away from moisture and direct sunlight.',
    source_name: CLINICAL_REFERENCE_SOURCE_NAME,
    source_url: 'https://medlineplus.gov/druginfo/meds/a601246.html',
    source_ref: `${MEDLINE_SOURCE_BASE}: Pantoprazole (a601246)`,
  },
  montelukast: {
    normalized_generic: 'montelukast',
    generic_label: 'Montelukast',
    uses: 'Chronic maintenance prevention and long-term control of asthma, exercise-induced bronchoconstriction, and allergic rhinitis when medically indicated.',
    mechanism:
      'Selective cysteinyl leukotriene receptor (CysLT1) antagonist that blocks leukotriene-mediated airway inflammation, oedema, and bronchoconstriction.',
    benefits: 'Helps prevent day and night asthma symptoms and seasonal or perennial allergy symptoms when used regularly as prescribed.',
    side_effects: 'Headache, stomach ache, fatigue, cough, upper respiratory symptoms, or mild rash.',
    warnings:
      '[Serious adverse effects]\nSerious neuropsychiatric events have been reported during and after treatment, including agitation, anxiety, depression, sleep disturbances, hallucinations, or suicidal thoughts and behaviour.\n\n[Precautions]\nMontelukast is NOT a rescue medicine and will NOT stop a sudden acute asthma attack — keep a prescribed rescue inhaler available. Report any mood or behavioural changes immediately.',
    contraindications: 'Hypersensitivity to montelukast or any tablet excipient; never use as monotherapy for acute status asthmaticus.',
    pregnancy_info:
      '[Pregnancy]\nConsult a physician; maintaining well-controlled maternal asthma is critical during pregnancy.\n\n[Breastfeeding]\nExcreted into human breast milk in small quantities; consult your doctor before use while nursing.',
    storage: 'Store below 30 C in the original package protected from moisture and light.',
    source_name: CLINICAL_REFERENCE_SOURCE_NAME,
    source_url: 'https://medlineplus.gov/druginfo/meds/a600014.html',
    source_ref: `${MEDLINE_SOURCE_BASE}: Montelukast (a600014) | serious_adverse_effects: NLM MedlinePlus Neuropsychiatric Warning`,
  },
  'fexofenadine hydrochloride': {
    normalized_generic: 'fexofenadine hydrochloride',
    generic_label: 'Fexofenadine Hydrochloride',
    uses: 'Relief of seasonal allergic rhinitis symptoms (sneezing, runny nose, itchy watery eyes) and chronic idiopathic urticaria (hives).',
    mechanism:
      'Selective peripheral H1-receptor antagonist (second-generation antihistamine) with minimal penetration across the blood-brain barrier.',
    benefits: 'Relieves histamine-mediated nasal and skin allergy symptoms with minimal daytime sedation compared with first-generation antihistamines.',
    side_effects: 'Headache, mild drowsiness, dizziness, nausea, or back pain.',
    warnings:
      '[Serious adverse effects]\nRare hypersensitivity reactions (angioedema, chest tightness, wheezing) or palpitations; seek urgent care if swelling of the face or throat occurs.\n\n[Precautions]\nDo NOT take fexofenadine with fruit juices (grapefruit, orange, or apple juice) or aluminium/magnesium antacids within 2 hours, as these reduce intestinal drug absorption. Adjust cautiously in kidney impairment.',
    contraindications: 'Known hypersensitivity to fexofenadine or excipients.',
    pregnancy_info:
      '[Pregnancy]\nUse during pregnancy only after discussing with a physician.\n\n[Breastfeeding]\nConsult a healthcare provider; consider agent safety profile in nursing infants.',
    storage: 'Store below 30 C in a dry place protected from excessive heat and moisture.',
    source_name: CLINICAL_REFERENCE_SOURCE_NAME,
    source_url: 'https://medlineplus.gov/druginfo/meds/a697035.html',
    source_ref: `${MEDLINE_SOURCE_BASE}: Fexofenadine (a697035)`,
  },
  'cetirizine dihydrochloride': {
    normalized_generic: 'cetirizine dihydrochloride',
    generic_label: 'Cetirizine Dihydrochloride',
    uses: 'Symptomatic relief of allergic rhinitis (sneezing, rhinorrhoea, ocular itching) and chronic urticaria (allergic skin hives/itching).',
    mechanism:
      'Potent, selective peripheral H1-histamine receptor antagonist that inhibits histamine-induced vasodilation and sensory nerve itching.',
    benefits: 'Provides once-daily control of allergy and urticaria symptoms.',
    side_effects: 'Drowsiness, somnolence, fatigue, dry mouth, headache, or mild dizziness.',
    warnings:
      '[Serious adverse effects]\nRare acute hypersensitivity reactions or urinary retention.\n\n[Precautions]\nMay cause sedation — avoid driving, operating machinery, or combining with alcohol or CNS depressants until individual alertness is known. Lower doses or medical advice may be needed in kidney disease.',
    contraindications: 'Hypersensitivity to cetirizine, hydroxyzine, or piperazine derivatives; severe renal failure if unadjusted.',
    pregnancy_info:
      '[Pregnancy]\nConsult a physician before taking cetirizine during pregnancy.\n\n[Breastfeeding]\nPasses into breast milk and may cause infant drowsiness with repeated doses; seek medical advice.',
    storage: 'Store below 30 C in a cool, dry place protected from light.',
    source_name: CLINICAL_REFERENCE_SOURCE_NAME,
    source_url: 'https://medlineplus.gov/druginfo/meds/a698026.html',
    source_ref: `${MEDLINE_SOURCE_BASE}: Cetirizine (a698026)`,
  },
  azithromycin: {
    normalized_generic: 'azithromycin',
    generic_label: 'Azithromycin',
    uses: 'Treatment of susceptible bacterial infections (such as specific respiratory, skin, or enteric infections) strictly when prescribed by a registered physician.',
    mechanism:
      'Macrolide antibacterial agent that binds the 50S ribosomal subunit of susceptible bacteria to inhibit RNA-dependent protein synthesis.',
    benefits: 'Treats confirmed or strongly suspected susceptible bacterial infections; ineffective against viral colds or influenza.',
    side_effects: 'Nausea, diarrhoea, abdominal cramping, vomiting, or headache.',
    warnings:
      '[Serious adverse effects]\nMay cause cardiac QT interval prolongation and torsades de pointes arrhythmia, severe allergic skin reactions, cholestatic hepatitis/jaundice, or Clostridioides difficile diarrhoea.\n\n[Precautions]\nNever self-medicate with antibiotics — inappropriate use drives antimicrobial resistance. Complete the prescribed course and monitor for palpitations or worsening diarrhoea.',
    contraindications: 'History of cholestatic jaundice/hepatic dysfunction with prior azithromycin use or macrolide hypersensitivity.',
    pregnancy_info:
      '[Pregnancy]\nUse only when prescribed by a physician after benefit-risk evaluation.\n\n[Breastfeeding]\nLow levels enter breast milk; use only under clinician guidance and watch infant for diarrhoea or thrush.',
    storage: 'Store below 30 C in a dry place away from children.',
    source_name: CLINICAL_REFERENCE_SOURCE_NAME,
    source_url: 'https://medlineplus.gov/druginfo/meds/a697037.html',
    source_ref: `${MEDLINE_SOURCE_BASE}: Azithromycin (a697037)`,
  },
  'metformin hydrochloride': {
    normalized_generic: 'metformin hydrochloride',
    generic_label: 'Metformin Hydrochloride',
    uses: 'First-line management of type 2 diabetes mellitus alongside diet and physical activity, under ongoing physician supervision.',
    mechanism:
      'Biguanide antihyperglycaemic agent that suppresses hepatic gluconeogenesis, reduces intestinal glucose absorption, and enhances peripheral insulin sensitivity.',
    benefits: 'Lowers fasting and postprandial blood glucose with a low intrinsic risk of hypoglycaemia when used alone.',
    side_effects: 'Gastrointestinal upset (nausea, diarrhoea, abdominal discomfort, metallic taste), and reduced vitamin B12 levels with long-term therapy.',
    warnings:
      '[Serious adverse effects]\nRare but life-threatening lactic acidosis, particularly in severe kidney impairment, acute dehydration, sepsis, hypoxia, heavy alcohol intake, or iodinated contrast dye procedures.\n\n[Precautions]\nMonitor kidney function (eGFR) and vitamin B12 periodically. Seek medical guidance on temporarily holding therapy during severe vomiting/diarrhoea or scheduled contrast imaging.',
    contraindications: 'Severe renal impairment (eGFR < 30 mL/min/1.73 m2), acute or chronic metabolic acidosis, or diabetic ketoacidosis.',
    pregnancy_info:
      '[Pregnancy]\nGlycaemic therapy in pregnancy must be directed individually by a physician.\n\n[Breastfeeding]\nExcreted into breast milk in small amounts; discuss infant feeding plans with your doctor.',
    storage: 'Store below 30 C in a dry place protected from moisture.',
    source_name: CLINICAL_REFERENCE_SOURCE_NAME,
    source_url: 'https://medlineplus.gov/druginfo/meds/a696005.html',
    source_ref: `${MEDLINE_SOURCE_BASE}: Metformin (a696005)`,
  },
  amlodipine: {
    normalized_generic: 'amlodipine',
    generic_label: 'Amlodipine',
    uses: 'Management of high blood pressure (hypertension) and chronic stable or vasospastic angina under medical supervision.',
    mechanism:
      'Dihydropyridine calcium-channel blocker that inhibits calcium ion influx into vascular smooth muscle, dilating peripheral arterioles and coronary arteries.',
    benefits: 'Lowers arterial blood pressure to reduce cardiovascular event risk and decreases myocardial oxygen demand in angina.',
    side_effects: 'Peripheral ankle/foot oedema, flushing, headache, dizziness, fatigue, or palpitations.',
    warnings:
      '[Serious adverse effects]\nSymptomatic hypotension or rare worsening angina upon initiation in severe obstructive coronary artery disease.\n\n[Precautions]\nDo not stop antihypertensive medicine abruptly without physician guidance. Lower initial doses may be needed in hepatic impairment or older adults.',
    contraindications: 'Known hypersensitivity to dihydropyridines, severe hypotension, or cardiogenic shock.',
    pregnancy_info:
      '[Pregnancy]\nConsult a physician; pregnancy hypertension requires specialist selection of pregnancy-appropriate antihypertensives.\n\n[Breastfeeding]\nSmall amounts enter breast milk; consult a physician before breastfeeding.',
    storage: 'Store below 30 C protected from light and moisture.',
    source_name: CLINICAL_REFERENCE_SOURCE_NAME,
    source_url: 'https://medlineplus.gov/druginfo/meds/a692044.html',
    source_ref: `${MEDLINE_SOURCE_BASE}: Amlodipine (a692044)`,
  },
  'amlodipine + olmesartan medoxomil': {
    normalized_generic: 'amlodipine + olmesartan medoxomil',
    generic_label: 'Amlodipine + Olmesartan Medoxomil',
    uses: 'Management of hypertension in adults whose blood pressure is not adequately controlled on monotherapy, strictly under physician prescription.',
    mechanism:
      'Dual combination of amlodipine (vascular calcium-channel blocker causing peripheral vasodilation) and olmesartan medoxomil (angiotensin II AT1-receptor blocker inhibiting vasoconstriction and aldosterone secretion).',
    benefits: 'Combines complementary blood-pressure-lowering mechanisms in a single tablet when prescribed.',
    side_effects: 'Dizziness, lightheadedness, peripheral ankle swelling, flushing, fatigue, or hypotension on standing.',
    warnings:
      '[Serious adverse effects]\nFetal toxicity (Olmesartan boxed warning — causes serious fetal harm or death in pregnancy), severe hypotension in volume-depleted patients, hyperkalaemia, acute kidney injury in bilateral renal artery stenosis, and rare sprue-like enteropathy.\n\n[Precautions]\nMonitor blood pressure, renal function, and serum potassium periodically. Correct dehydration before starting and avoid NSAIDs/potassium supplements without medical review.',
    contraindications: 'Pregnancy; concomitant aliskiren use in patients with diabetes mellitus; hypersensitivity to dihydropyridines or olmesartan; cardiogenic shock.',
    pregnancy_info:
      '[Pregnancy]\nCONTRAINDICATED IN PREGNANCY — drugs acting on the renin-angiotensin system (olmesartan) can cause severe fetal injury or death, especially in the second and third trimesters. Stop immediately and contact a physician if pregnancy is detected.\n\n[Breastfeeding]\nGenerally not recommended during breastfeeding due to potential adverse effects on the nursing infant; ask a physician for safer alternatives.',
    storage: 'Store below 30 C in a dry place protected from moisture and direct light.',
    source_name: CLINICAL_REFERENCE_SOURCE_NAME,
    source_url: 'https://medlineplus.gov/druginfo/meds/a603006.html',
    source_ref: `${MEDLINE_SOURCE_BASE}: Olmesartan (a603006) & Amlodipine (a692044) | pregnancy_info: NLM MedlinePlus Pregnancy Boxed Warning`,
  },
  'oral rehydration salts': {
    normalized_generic: 'oral rehydration salts',
    generic_label: 'Oral Rehydration Salts (ORS)',
    uses: 'Prevention and replacement of water and electrolyte loss due to acute watery diarrhoea or vomiting.',
    mechanism:
      'Low-osmolarity glucose-electrolyte solution driving coupled sodium-glucose cotransport (SGLT1) across the small intestinal mucosa to restore fluid and electrolyte absorption.',
    benefits: 'Safely prevents and treats mild-to-moderate dehydration when mixed in the exact volume of clean drinking water stated on the packet.',
    side_effects: 'Nausea or vomiting if sipped too quickly; hypernatraemia if mixed in less water than directed.',
    warnings:
      '[Serious adverse effects]\nPreparing ORS with too little water can cause dangerous electrolyte imbalance (hypernatraemia). Delaying urgent care during severe dehydration can lead to hypovolaemic shock.\n\n[Precautions]\nDissolve in the exact volume of safe clean water indicated on the sachet — never boil prepared ORS and never mix with milk, juice, or extra salt/sugar. Discard unused solution after 24 hours.',
    contraindications: 'Intestinal obstruction, paralytic ileus, severe intractable vomiting, or shock requiring intravenous fluids.',
    pregnancy_info:
      '[Pregnancy]\nSafe and routinely recommended during pregnancy when oral rehydration is indicated.\n\n[Breastfeeding]\nSafe during breastfeeding; continue breastfeeding alongside oral rehydration for infants and nursing mothers.',
    storage: 'Store unopened sachets in a cool, dry place; discard prepared solution 24 hours after mixing.',
    source_name: CLINICAL_REFERENCE_SOURCE_NAME,
    source_url: 'https://list.essentialmeds.org/',
    source_ref: 'WHO/UNICEF Oral Rehydration Salts Monograph; WHO EML 23rd List',
  },
};

export function synthesizeReferenceGuide(medicine: Medicine): {
  guide: Guide;
  source: Source;
  genericLabel: string;
} | null {
  const key = (medicine.normalized_generic || medicine.generic_name || '').trim().toLowerCase();
  const ref = CLINICAL_REFERENCE_BY_GENERIC[key];
  if (!ref) return null;

  const sourceId = `ref-src-${ref.normalized_generic}`;
  const guide: Guide = {
    id: `ref-guide-${medicine.id}`,
    medicine_id: medicine.id,
    uses: ref.uses,
    mechanism: ref.mechanism,
    benefits: ref.benefits,
    side_effects: ref.side_effects,
    warnings: ref.warnings,
    contraindications: ref.contraindications,
    pregnancy_info: ref.pregnancy_info,
    storage: ref.storage,
    source_id: sourceId,
    source_ref: ref.source_ref,
    reviewed_at: null,
    reviewed_by: null,
    verification: 'source_listed',
  };

  const source: Source = {
    id: sourceId,
    name: ref.source_name,
    url: ref.source_url,
    licence_note: CLINICAL_REFERENCE_LICENCE_NOTE,
    retrieved_at: '2026-12-01',
  };

  return { guide, source, genericLabel: ref.generic_label };
}
