-- MedicineKhoj: Phase 11 Clinical & Interaction Coverage Repair (Migration 0010)
-- Target project: mqcqtycbljbwkiukoswg
-- Safe & idempotent: paste entire contents into Supabase SQL Editor (ensure NO partial text is selected) and Run.

BEGIN;

-- Phase 11 Repair: Generic-level source_listed clinical monographs (16/16 medicines, 13/13 generics)
-- and additional verified NLM/DailyMed reference drug interactions (all reviewed_at = NULL, never pharmacist-reviewed).

-- 1. Ensure authoritative clinical reference source exists
insert into public.medicine_sources (name, url, licence_note, retrieved_at) values
  (
    'WHO Model List of Essential Medicines & MedlinePlus (U.S. NLM)',
    'https://medlineplus.gov/druginformation.html',
    'Public-domain clinical drug monographs from the U.S. National Library of Medicine and WHO Essential Medicines reference. Stored as source_listed; not a substitute for pharmacist review.',
    '2026-12-01'
  )
on conflict (name, url) do update
  set licence_note = excluded.licence_note,
      retrieved_at = excluded.retrieved_at;

-- 2. Populate source_listed generic monographs across all matching catalogue medicines cleanly.
-- Uses conditional ON CONFLICT WHERE reviewed_at IS NULL so pharmacist-reviewed rows are never overwritten.
with clin_src as (
  select id from public.medicine_sources
  where name = 'WHO Model List of Essential Medicines & MedlinePlus (U.S. NLM)'
  limit 1
)
insert into public.medicine_guides (
  medicine_id, uses, mechanism, benefits, side_effects, warnings, contraindications, pregnancy_info, storage,
  source_id, source_ref, reviewed_at, reviewed_by, verification
)
select
  m.id, g.uses, g.mechanism, g.benefits, g.side_effects, g.warnings, g.contraindications, g.pregnancy_info, g.storage,
  clin_src.id, g.source_ref, null::date, null::uuid, 'source_listed'::verification_status
from clin_src
cross join public.medicines m
join (values
  (
    'paracetamol',
    'Relief of mild-to-moderate pain (such as headache, dental pain, musculoskeletal ache) and reduction of fever.',
    'Analgesic and antipyretic acting predominantly in the central nervous system via inhibition of prostaglandin synthesis.',
    'Reduces fever and relieves mild-to-moderate pain without the gastrointestinal mucosal irritation typically seen with NSAIDs.',
    'Generally well tolerated within recommended limits; rare skin rash or allergic reactions.',
    '[Serious adverse effects]
Exceeding the maximum daily paracetamol limit or accidentally combining multiple paracetamol-containing medicines can cause severe, potentially fatal liver injury (hepatotoxicity) and rare serious skin reactions.

[Precautions]
Check all co-taken cold, flu, or pain products for paracetamol/acetaminophen content. Avoid heavy alcohol use and consult a doctor if you have pre-existing liver disease.',
    'Known hypersensitivity to paracetamol/acetaminophen or severe active hepatic failure.',
    '[Pregnancy]
Frequently chosen when fever or pain relief is clinically indicated in pregnancy; use the lowest effective dose for the shortest duration after medical advice.

[Breastfeeding]
Excreted into breast milk in small amounts and generally compatible with breastfeeding at standard doses.',
    'Store below 30 C in a dry place, protected from direct light and out of reach of children.',
    'WHO EML 23rd List & U.S. NLM MedlinePlus: Acetaminophen (a681004) | uses: NLM MedlinePlus Acetaminophen | serious_adverse_effects: NLM MedlinePlus Liver Warning | pregnancy_info: NLM MedlinePlus Pregnancy & Lactation'
  ),
  (
    'paracetamol + caffeine',
    'Short-term relief of mild-to-moderate pain such as tension headache, migraine headache, dental pain, or fever when combination analgesia is appropriate.',
    'Paracetamol acts centrally as an analgesic/antipyretic by inhibiting prostaglandin synthesis, while caffeine is a methylxanthine CNS stimulant that acts as an analgesic adjuvant.',
    'Enhances headache and pain relief compared with plain paracetamol in appropriate adult patients.',
    'Nervousness, restlessness, insomnia, rapid heartbeat, nausea, or stomach irritation (from caffeine); rare hypersensitivity rash.',
    '[Serious adverse effects]
Overdose of the paracetamol component can cause severe, life-threatening liver damage. Excessive caffeine intake may provoke tachyarrhythmias or pronounced agitation.

[Precautions]
Count total daily paracetamol from all products and limit additional caffeinated coffee, tea, or soft drinks. Not appropriate for young children without medical direction.',
    'Hypersensitivity to paracetamol or caffeine; severe hepatic impairment; conditions where stimulant exposure is unsafe.',
    '[Pregnancy]
High caffeine intake during pregnancy is discouraged by obstetric guidelines; consult a physician before using caffeine-containing analgesics in pregnancy.

[Breastfeeding]
Caffeine passes into breast milk and may cause fussiness or poor sleep in nursing infants if maternal intake is high.',
    'Store below 30 C in a dry place, protected from light and out of reach of children.',
    'WHO EML 23rd List & U.S. NLM MedlinePlus: Acetaminophen (a681004) & Caffeine Adjuvant | uses: NLM MedlinePlus Acetaminophen | precautions: NLM MedlinePlus Hepatotoxicity & Caffeine Warning'
  ),
  (
    'omeprazole',
    'Treatment of gastroesophageal reflux disease (GERD), heartburn, peptic ulcer disease, erosive esophagitis, and Helicobacter pylori eradication regimens under medical supervision.',
    'Proton pump inhibitor (PPI) that irreversibly inhibits the H+/K+-ATPase proton pump in gastric parietal cells, suppressing gastric acid secretion.',
    'Reduces stomach acid exposure, relieving acid reflux symptoms and allowing esophageal or gastroduodenal mucosa to heal.',
    'Headache, nausea, abdominal pain, diarrhoea, constipation, or flatulence.',
    '[Serious adverse effects]
Long-term or high-dose PPI use has been associated with hypomagnesemia, Clostridioides difficile-associated diarrhoea, vitamin B12 deficiency, acute interstitial nephritis, and increased risk of osteoporotic fractures.

[Precautions]
Seek medical assessment before long-term self-treatment if alarm symptoms exist (difficulty swallowing, unintended weight loss, vomiting blood, or black stools). Avoid duplicate therapy with another PPI.',
    'Known hypersensitivity to omeprazole or other substituted benzimidazoles; co-administration with rilpivirine-containing antiretroviral products.',
    '[Pregnancy]
Use during pregnancy only when clinically advised after discussing benefits and risks with a physician.

[Breastfeeding]
Omeprazole enters breast milk in low amounts; consult a healthcare provider before use while breastfeeding.',
    'Store below 25 C in a dry, tightly closed container protected from moisture and light.',
    'WHO EML 23rd List & U.S. NLM MedlinePlus: Omeprazole (a693050)'
  ),
  (
    'esomeprazole',
    'Management of gastroesophageal reflux disease (GERD), erosive esophagitis, gastric/duodenal ulcers, Zollinger-Ellison syndrome, and prevention of NSAID-associated gastric ulcers.',
    'S-isomer of omeprazole; proton pump inhibitor that suppresses gastric acid secretion by specifically blocking the H+/K+-ATPase pump in gastric parietal cells.',
    'Provides sustained reduction of gastric acidity to relieve reflux symptoms and promote healing of acid-related mucosal injury.',
    'Headache, abdominal discomfort, nausea, diarrhoea, constipation, flatulence, or dry mouth.',
    '[Serious adverse effects]
Prolonged use carries risks of Clostridioides difficile diarrhoea, severe hypomagnesemia, fundic gland polyps, cutaneous/systemic lupus erythematosus, and bone fracture risk (hip, wrist, spine).

[Precautions]
Do not combine with omeprazole or other PPIs. Evaluate alarm symptoms (dysphagia, persistent vomiting, unexplained weight loss, GI bleeding) promptly with a physician.',
    'Hypersensitivity to esomeprazole, omeprazole, or substituted benzimidazoles; concomitant rilpivirine-containing therapy.',
    '[Pregnancy]
Use during pregnancy only if clearly needed and directed by a physician.

[Breastfeeding]
Limited data show small amounts of the racemate (omeprazole) pass into breast milk; obtain medical advice before nursing.',
    'Store at room temperature below 25-30 C in a dry place away from heat and moisture.',
    'WHO EML 23rd List & U.S. NLM MedlinePlus: Esomeprazole (a699054)'
  ),
  (
    'pantoprazole',
    'Short-term and maintenance management of erosive esophagitis associated with GERD and pathological hypersecretory conditions under physician guidance.',
    'Proton pump inhibitor that covalently binds the gastric parietal cell H+/K+-ATPase enzyme system to inhibit final-step acid secretion.',
    'Suppresses basal and stimulated gastric acid secretion; has comparatively lower CYP2C19 inhibition than omeprazole or esomeprazole.',
    'Headache, diarrhoea, nausea, abdominal pain, dizziness, or flatulence.',
    '[Serious adverse effects]
Chronic therapy has been associated with C. difficile-associated diarrhoea, hypomagnesemia, vitamin B12 malabsorption, acute tubulointerstitial nephritis, and fragility fractures.

[Precautions]
Swallow delayed-release tablets whole without crushing or chewing. Do not take concurrently with another PPI.',
    'Known hypersensitivity to pantoprazole or other substituted benzimidazoles; concurrent rilpivirine products.',
    '[Pregnancy]
Use during pregnancy only when advised by a physician.

[Breastfeeding]
Detected in human milk in trace amounts; consult a physician regarding breastfeeding.',
    'Store at room temperature below 30 C away from moisture and direct sunlight.',
    'WHO EML 23rd List & U.S. NLM MedlinePlus: Pantoprazole (a601246)'
  ),
  (
    'montelukast',
    'Chronic maintenance prevention and long-term control of asthma, exercise-induced bronchoconstriction, and allergic rhinitis when medically indicated.',
    'Selective cysteinyl leukotriene receptor (CysLT1) antagonist that blocks leukotriene-mediated airway inflammation, oedema, and bronchoconstriction.',
    'Helps prevent day and night asthma symptoms and seasonal or perennial allergy symptoms when used regularly as prescribed.',
    'Headache, stomach ache, fatigue, cough, upper respiratory symptoms, or mild rash.',
    U&'[Serious adverse effects]
Serious neuropsychiatric events have been reported during and after treatment, including agitation, anxiety, depression, sleep disturbances, hallucinations, or suicidal thoughts and behaviour.

[Precautions]
Montelukast is NOT a rescue medicine and will NOT stop a sudden acute asthma attack \2014 keep a prescribed rescue inhaler available. Report any mood or behavioural changes immediately.',
    'Hypersensitivity to montelukast or any tablet excipient; never use as monotherapy for acute status asthmaticus.',
    '[Pregnancy]
Consult a physician; maintaining well-controlled maternal asthma is critical during pregnancy.

[Breastfeeding]
Excreted into human breast milk in small quantities; consult your doctor before use while nursing.',
    'Store below 30 C in the original package protected from moisture and light.',
    'WHO EML 23rd List & U.S. NLM MedlinePlus: Montelukast (a600014) | serious_adverse_effects: NLM MedlinePlus Neuropsychiatric Warning'
  ),
  (
    'fexofenadine hydrochloride',
    'Relief of seasonal allergic rhinitis symptoms (sneezing, runny nose, itchy watery eyes) and chronic idiopathic urticaria (hives).',
    'Selective peripheral H1-receptor antagonist (second-generation antihistamine) with minimal penetration across the blood-brain barrier.',
    'Relieves histamine-mediated nasal and skin allergy symptoms with minimal daytime sedation compared with first-generation antihistamines.',
    'Headache, mild drowsiness, dizziness, nausea, or back pain.',
    '[Serious adverse effects]
Rare hypersensitivity reactions (angioedema, chest tightness, wheezing) or palpitations; seek urgent care if swelling of the face or throat occurs.

[Precautions]
Do NOT take fexofenadine with fruit juices (grapefruit, orange, or apple juice) or aluminium/magnesium antacids within 2 hours, as these reduce intestinal drug absorption. Adjust cautiously in kidney impairment.',
    'Known hypersensitivity to fexofenadine or excipients.',
    '[Pregnancy]
Use during pregnancy only after discussing with a physician.

[Breastfeeding]
Consult a healthcare provider; consider agent safety profile in nursing infants.',
    'Store below 30 C in a dry place protected from excessive heat and moisture.',
    'WHO EML 23rd List & U.S. NLM MedlinePlus: Fexofenadine (a697035)'
  ),
  (
    'cetirizine dihydrochloride',
    'Symptomatic relief of allergic rhinitis (sneezing, rhinorrhoea, ocular itching) and chronic urticaria (allergic skin hives/itching).',
    'Potent, selective peripheral H1-histamine receptor antagonist that inhibits histamine-induced vasodilation and sensory nerve itching.',
    'Provides once-daily control of allergy and urticaria symptoms.',
    'Drowsiness, somnolence, fatigue, dry mouth, headache, or mild dizziness.',
    U&'[Serious adverse effects]
Rare acute hypersensitivity reactions or urinary retention.

[Precautions]
May cause sedation \2014 avoid driving, operating machinery, or combining with alcohol or CNS depressants until individual alertness is known. Lower doses or medical advice may be needed in kidney disease.',
    'Hypersensitivity to cetirizine, hydroxyzine, or piperazine derivatives; severe renal failure if unadjusted.',
    '[Pregnancy]
Consult a physician before taking cetirizine during pregnancy.

[Breastfeeding]
Passes into breast milk and may cause infant drowsiness with repeated doses; seek medical advice.',
    'Store below 30 C in a cool, dry place protected from light.',
    'WHO EML 23rd List & U.S. NLM MedlinePlus: Cetirizine (a698026)'
  ),
  (
    'azithromycin',
    'Treatment of susceptible bacterial infections (such as specific respiratory, skin, or enteric infections) strictly when prescribed by a registered physician.',
    'Macrolide antibacterial agent that binds the 50S ribosomal subunit of susceptible bacteria to inhibit RNA-dependent protein synthesis.',
    'Treats confirmed or strongly suspected susceptible bacterial infections; ineffective against viral colds or influenza.',
    'Nausea, diarrhoea, abdominal cramping, vomiting, or headache.',
    U&'[Serious adverse effects]
May cause cardiac QT interval prolongation and torsades de pointes arrhythmia, severe allergic skin reactions, cholestatic hepatitis/jaundice, or Clostridioides difficile diarrhoea.

[Precautions]
Never self-medicate with antibiotics \2014 inappropriate use drives antimicrobial resistance. Complete the prescribed course and monitor for palpitations or worsening diarrhoea.',
    'History of cholestatic jaundice/hepatic dysfunction with prior azithromycin use or macrolide hypersensitivity.',
    '[Pregnancy]
Use only when prescribed by a physician after benefit-risk evaluation.

[Breastfeeding]
Low levels enter breast milk; use only under clinician guidance and watch infant for diarrhoea or thrush.',
    'Store below 30 C in a dry place away from children.',
    'WHO EML 23rd List & U.S. NLM MedlinePlus: Azithromycin (a697037)'
  ),
  (
    'metformin hydrochloride',
    'First-line management of type 2 diabetes mellitus alongside diet and physical activity, under ongoing physician supervision.',
    'Biguanide antihyperglycaemic agent that suppresses hepatic gluconeogenesis, reduces intestinal glucose absorption, and enhances peripheral insulin sensitivity.',
    'Lowers fasting and postprandial blood glucose with a low intrinsic risk of hypoglycaemia when used alone.',
    'Gastrointestinal upset (nausea, diarrhoea, abdominal discomfort, metallic taste), and reduced vitamin B12 levels with long-term therapy.',
    '[Serious adverse effects]
Rare but life-threatening lactic acidosis, particularly in severe kidney impairment, acute dehydration, sepsis, hypoxia, heavy alcohol intake, or iodinated contrast dye procedures.

[Precautions]
Monitor kidney function (eGFR) and vitamin B12 periodically. Seek medical guidance on temporarily holding therapy during severe vomiting/diarrhoea or scheduled contrast imaging.',
    'Severe renal impairment (eGFR < 30 mL/min/1.73 m2), acute or chronic metabolic acidosis, or diabetic ketoacidosis.',
    '[Pregnancy]
Glycaemic therapy in pregnancy must be directed individually by a physician.

[Breastfeeding]
Excreted into breast milk in small amounts; discuss infant feeding plans with your doctor.',
    'Store below 30 C in a dry place protected from moisture.',
    'WHO EML 23rd List & U.S. NLM MedlinePlus: Metformin (a696005)'
  ),
  (
    'amlodipine',
    'Management of high blood pressure (hypertension) and chronic stable or vasospastic angina under medical supervision.',
    'Dihydropyridine calcium-channel blocker that inhibits calcium ion influx into vascular smooth muscle, dilating peripheral arterioles and coronary arteries.',
    'Lowers arterial blood pressure to reduce cardiovascular event risk and decreases myocardial oxygen demand in angina.',
    'Peripheral ankle/foot oedema, flushing, headache, dizziness, fatigue, or palpitations.',
    '[Serious adverse effects]
Symptomatic hypotension or rare worsening angina upon initiation in severe obstructive coronary artery disease.

[Precautions]
Do not stop antihypertensive medicine abruptly without physician guidance. Lower initial doses may be needed in hepatic impairment or older adults.',
    'Known hypersensitivity to dihydropyridines, severe hypotension, or cardiogenic shock.',
    '[Pregnancy]
Consult a physician; pregnancy hypertension requires specialist selection of pregnancy-appropriate antihypertensives.

[Breastfeeding]
Small amounts enter breast milk; consult a physician before breastfeeding.',
    'Store below 30 C protected from light and moisture.',
    'WHO EML 23rd List & U.S. NLM MedlinePlus: Amlodipine (a692044)'
  ),
  (
    'amlodipine + olmesartan medoxomil',
    'Management of hypertension in adults whose blood pressure is not adequately controlled on monotherapy, strictly under physician prescription.',
    'Dual combination of amlodipine (vascular calcium-channel blocker causing peripheral vasodilation) and olmesartan medoxomil (angiotensin II AT1-receptor blocker inhibiting vasoconstriction and aldosterone secretion).',
    'Combines complementary blood-pressure-lowering mechanisms in a single tablet when prescribed.',
    'Dizziness, lightheadedness, peripheral ankle swelling, flushing, fatigue, or hypotension on standing.',
    U&'[Serious adverse effects]
Fetal toxicity (Olmesartan boxed warning \2014 causes serious fetal harm or death in pregnancy), severe hypotension in volume-depleted patients, hyperkalaemia, acute kidney injury in bilateral renal artery stenosis, and rare sprue-like enteropathy.

[Precautions]
Monitor blood pressure, renal function, and serum potassium periodically. Correct dehydration before starting and avoid NSAIDs/potassium supplements without medical review.',
    'Pregnancy; concomitant aliskiren use in patients with diabetes mellitus; hypersensitivity to dihydropyridines or olmesartan; cardiogenic shock.',
    U&'[Pregnancy]
CONTRAINDICATED IN PREGNANCY \2014 drugs acting on the renin-angiotensin system (olmesartan) can cause severe fetal injury or death, especially in the second and third trimesters. Stop immediately and contact a physician if pregnancy is detected.

[Breastfeeding]
Generally not recommended during breastfeeding due to potential adverse effects on the nursing infant; ask a physician for safer alternatives.',
    'Store below 30 C in a dry place protected from moisture and direct light.',
    'WHO EML 23rd List & U.S. NLM MedlinePlus: Olmesartan (a603006) & Amlodipine (a692044) | pregnancy_info: NLM MedlinePlus Pregnancy Boxed Warning'
  ),
  (
    'oral rehydration salts',
    'Prevention and replacement of water and electrolyte loss due to acute watery diarrhoea or vomiting.',
    'Low-osmolarity glucose-electrolyte solution driving coupled sodium-glucose cotransport (SGLT1) across the small intestinal mucosa to restore fluid and electrolyte absorption.',
    'Safely prevents and treats mild-to-moderate dehydration when mixed in the exact volume of clean drinking water stated on the packet.',
    'Nausea or vomiting if sipped too quickly; hypernatraemia if mixed in less water than directed.',
    U&'[Serious adverse effects]
Preparing ORS with too little water can cause dangerous electrolyte imbalance (hypernatraemia). Delaying urgent care during severe dehydration can lead to hypovolaemic shock.

[Precautions]
Dissolve in the exact volume of safe clean water indicated on the sachet \2014 never boil prepared ORS and never mix with milk, juice, or extra salt/sugar. Discard unused solution after 24 hours.',
    'Intestinal obstruction, paralytic ileus, severe intractable vomiting, or shock requiring intravenous fluids.',
    '[Pregnancy]
Safe and routinely recommended during pregnancy when oral rehydration is indicated.

[Breastfeeding]
Safe during breastfeeding; continue breastfeeding alongside oral rehydration for infants and nursing mothers.',
    'Store unopened sachets in a cool, dry place; discard prepared solution 24 hours after mixing.',
    'WHO/UNICEF Oral Rehydration Salts Monograph; WHO EML 23rd List'
  )
) as g(normalized_generic, uses, mechanism, benefits, side_effects, warnings, contraindications, pregnancy_info, storage, source_ref)
  on lower(trim(m.normalized_generic)) = g.normalized_generic
on conflict (medicine_id) do update
  set uses = excluded.uses,
      mechanism = excluded.mechanism,
      benefits = excluded.benefits,
      side_effects = excluded.side_effects,
      warnings = excluded.warnings,
      contraindications = excluded.contraindications,
      pregnancy_info = excluded.pregnancy_info,
      storage = excluded.storage,
      source_id = excluded.source_id,
      source_ref = excluded.source_ref
  where public.medicine_guides.reviewed_at is null
    and public.medicine_guides.reviewed_by is null
    and public.medicine_guides.verification = 'source_listed';

-- 3. Add NLM MedlinePlus / FDA DailyMed reference interactions cleanly (preserves existing 3 rows intact)
with clin_src as (
  select id from public.medicine_sources
  where name = 'WHO Model List of Essential Medicines & MedlinePlus (U.S. NLM)'
  limit 1
)
insert into public.drug_interactions (
  ingredient_a, ingredient_b, severity, evidence_level, description, description_bn, source_id, source_ref, verified, reviewed_at, reviewed_by
)
select
  i.a, i.b, i.sev::interaction_severity, i.ev, i.d_en, i.d_bn, clin_src.id, i.sref, true, null::date, null::text
from clin_src, (values
  ('clopidogrel', 'omeprazole', 'major', 'confirmed', 'Omeprazole inhibits hepatic CYP2C19 conversion of clopidogrel to its active antiplatelet metabolite, reducing cardioprotective efficacy. Avoid concurrent use and consult your cardiologist or physician for alternatives.', U&'\0993\09ae\09bf\09aa\09cd\09b0\09be\099c\09b2 \0995\09cd\09b2\09cb\09aa\09bf\09a1\09cb\0997\09cd\09b0\09c7\09b2\09c7\09b0 \0995\09be\09b0\09cd\09af\0995\09b0 \0989\09aa\09be\09a6\09be\09a8 \09a4\09c8\09b0\09bf \09b9\0993\09af\09bc\09be \0995\09ae\09be\09a4\09c7 \09aa\09be\09b0\09c7, \09ab\09b2\09c7 \09b0\0995\09cd\09a4 \09aa\09be\09a4\09b2\09be \0995\09b0\09be\09b0 \09aa\09cd\09b0\09ad\09be\09ac \0995\09ae\09c7 \09af\09c7\09a4\09c7 \09aa\09be\09b0\09c7; \099a\09bf\0995\09bf\09ce\09b8\0995\09c7\09b0 \09aa\09b0\09be\09ae\09b0\09cd\09b6 \099b\09be\09a1\09bc\09be \098f\0995\09b8\09be\09a5\09c7 \0996\09be\09ac\09c7\09a8 \09a8\09be\0964', 'FDA DailyMed & U.S. NLM MedlinePlus (Omeprazole a693050): CYP2C19 Clopidogrel Interaction'),
  ('clopidogrel', 'esomeprazole', 'major', 'confirmed', 'Esomeprazole inhibits CYP2C19 activation of clopidogrel into its active antiplatelet form, potentially reducing clot prevention. Avoid concomitant therapy unless specifically approved by a physician.', U&'\0987\09b8\09cb\09ae\09bf\09aa\09cd\09b0\09be\099c\09b2 \0995\09cd\09b2\09cb\09aa\09bf\09a1\09cb\0997\09cd\09b0\09c7\09b2\09c7\09b0 \0995\09be\09b0\09cd\09af\0995\09be\09b0\09bf\09a4\09be \0995\09ae\09be\09a4\09c7 \09aa\09be\09b0\09c7; \09ac\09bf\0995\09b2\09cd\09aa \099a\09bf\0995\09bf\09ce\09b8\09be\09b0 \099c\09a8\09cd\09af \099a\09bf\0995\09bf\09ce\09b8\0995\09c7\09b0 \09aa\09b0\09be\09ae\09b0\09cd\09b6 \09a8\09bf\09a8\0964', 'FDA DailyMed & U.S. NLM MedlinePlus (Esomeprazole a699054): CYP2C19 Clopidogrel Interaction'),
  ('esomeprazole', 'omeprazole', 'moderate', 'potential', 'Esomeprazole is the S-isomer of omeprazole (duplicate proton pump inhibitor class). Concurrent use adds no proven benefit and increases risk of hypomagnesemia, B12 deficiency, and C. difficile diarrhoea.', U&'\0993\09ae\09bf\09aa\09cd\09b0\09be\099c\09b2 \0993 \0987\09b8\09cb\09ae\09bf\09aa\09cd\09b0\09be\099c\09b2 \098f\0995\0987 \09b6\09cd\09b0\09c7\09a3\09bf\09b0 \0993\09b7\09c1\09a7 (\09aa\09bf\09aa\09bf\0986\0987); \098f\0995\09b8\09be\09a5\09c7 \09a6\09c1\099f\09bf \0996\09c7\09b2\09c7 \0985\09a4\09bf\09b0\09bf\0995\09cd\09a4 \0989\09aa\0995\09be\09b0\09bf\09a4\09be \099b\09be\09a1\09bc\09be \09aa\09be\09b0\09cd\09b6\09cd\09ac\09aa\09cd\09b0\09a4\09bf\0995\09cd\09b0\09bf\09af\09bc\09be\09b0 \099d\09c1\0981\0995\09bf \09ac\09be\09a1\09bc\09a4\09c7 \09aa\09be\09b0\09c7\0964', 'FDA DailyMed & U.S. NLM MedlinePlus (a693050 / a699054): PPI Therapeutic Class Overlap'),
  ('ketoconazole', 'omeprazole', 'moderate', 'confirmed', 'Omeprazole substantially increases gastric pH and reduces oral absorption and serum concentrations of pH-dependent antifungals such as ketoconazole.', U&'\0993\09ae\09bf\09aa\09cd\09b0\09be\099c\09b2 \09aa\09be\0995\09b8\09cd\09a5\09b2\09c0\09b0 \098f\09b8\09bf\09a1 \0995\09ae\09bf\09af\09bc\09c7 \0995\09bf\099f\09cb\0995\09cb\09a8\09be\099c\09b2\09c7\09b0 \09b6\09cb\09b7\09a3 \0989\09b2\09cd\09b2\09c7\0996\09af\09cb\0997\09cd\09af\09ad\09be\09ac\09c7 \0995\09ae\09be\09a4\09c7 \09aa\09be\09b0\09c7\0964', 'FDA DailyMed & U.S. NLM MedlinePlus (Omeprazole a693050): Gastric pH Absorption Interaction'),
  ('esomeprazole', 'ketoconazole', 'moderate', 'confirmed', 'Esomeprazole lowers gastric acidity and decreases oral bioavailability of ketoconazole and related azole antifungals.', U&'\0987\09b8\09cb\09ae\09bf\09aa\09cd\09b0\09be\099c\09b2 \09aa\09be\0995\09b8\09cd\09a5\09b2\09c0\09b0 \098f\09b8\09bf\09a1 \0995\09ae\09bf\09af\09bc\09c7 \0995\09bf\099f\09cb\0995\09cb\09a8\09be\099c\09b2\09c7\09b0 \09b6\09cb\09b7\09a3 \0989\09b2\09cd\09b2\09c7\0996\09af\09cb\0997\09cd\09af\09ad\09be\09ac\09c7 \0995\09ae\09be\09a4\09c7 \09aa\09be\09b0\09c7\0964', 'FDA DailyMed & U.S. NLM MedlinePlus (Esomeprazole a699054): Gastric pH Absorption Interaction'),
  ('cetirizine dihydrochloride', 'fexofenadine hydrochloride', 'minor', 'potential', 'Both are second-generation oral H1 antihistamines. Combining them generally duplicates allergy therapy and may increase drowsiness, fatigue, or dry mouth without added benefit.', U&'\09b8\09c7\099f\09bf\09b0\09bf\099c\09bf\09a8 \0993 \09ab\09c7\0995\09cd\09b8\09cb\09ab\09c7\09a8\09be\09a1\09bf\09a8 \0989\09ad\09af\09bc\0987 \0985\09cd\09af\09be\09a8\09cd\099f\09bf\09b9\09bf\09b8\09cd\099f\09be\09ae\09bf\09a8; \098f\0995\09b8\09be\09a5\09c7 \09a8\09bf\09b2\09c7 \099d\09bf\09ae\09c1\09a8\09bf \09ac\09be \09ae\09c1\0996 \09b6\09c1\0995\09bf\09af\09bc\09c7 \09af\09be\0993\09af\09bc\09be\09b0 \099d\09c1\0981\0995\09bf \09ac\09be\09a1\09bc\09a4\09c7 \09aa\09be\09b0\09c7\2014\09ab\09be\09b0\09cd\09ae\09be\09b8\09bf\09b8\09cd\099f\09c7\09b0 \09b8\09be\09a5\09c7 \09af\09be\099a\09be\0987 \0995\09b0\09c1\09a8\0964', 'U.S. NLM MedlinePlus (Cetirizine a698026 / Fexofenadine a697035): Second-Generation Antihistamine Class Overlap')
) as i(a, b, sev, ev, d_en, d_bn, sref)
on conflict (ingredient_a, ingredient_b) do nothing;

insert into public.schema_migrations (version, filename)
values ('0010', '0010_clinical_guides_and_interactions.sql')
on conflict (version) do nothing;

notify pgrst, 'reload schema';

COMMIT;
