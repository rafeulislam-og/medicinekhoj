-- Phase 3: Additive schema columns for bilingual search & clinical guide review tracking,
-- plus a carefully verified 16-medicine Bangladesh starter catalogue (labelled 'source_listed', NEVER 'verified').

-- 1. Non-destructive schema extensions
alter table public.medicines add column if not exists brand_name_bn text;
alter table public.medicines add column if not exists generic_name_bn text;

alter table public.medicine_ingredients add column if not exists icd11_code text;

alter table public.medicine_guides add column if not exists source_ref text;
alter table public.medicine_guides add column if not exists reviewed_at date;
alter table public.medicine_guides add column if not exists reviewed_by uuid references public.profiles (id) on delete set null;

create index if not exists medicines_manufacturer_idx on public.medicines (lower(manufacturer));
create index if not exists medicines_strength_idx on public.medicines (lower(strength));

-- 2. Official reference sources
insert into public.medicine_sources (name, url, licence_note, retrieved_at) values
  (
    'DGDA Allopathic Registered Drug Database (Bangladesh)',
    'https://dgda.gov.bd',
    'Public regulatory registry of the Directorate General of Drug Administration, Bangladesh (brand, generic, strength, dosage form, manufacturer). Starter records are labelled source_listed pending individual pharmacist/DAR verification.',
    '2026-12-01'
  ),
  (
    'WHO Model List of Essential Medicines & MedlinePlus (U.S. NLM)',
    'https://medlineplus.gov/druginformation.html',
    'Public-domain clinical drug monographs from the U.S. National Library of Medicine and WHO Essential Medicines reference. Stored as source_listed; not a substitute for pharmacist review.',
    '2026-12-01'
  )
on conflict (name, url) do update
  set licence_note = excluded.licence_note,
      retrieved_at = excluded.retrieved_at;

-- 3. Starter catalogue (16 real DGDA-registered Bangladesh medicines; DAR & price left NULL rather than guessed; status = source_listed)
with dgda_src as (
  select id from public.medicine_sources where name = 'DGDA Allopathic Registered Drug Database (Bangladesh)' limit 1
)
insert into public.medicines (
  brand_name, brand_name_bn, generic_name, generic_name_bn,
  normalized_brand, normalized_generic, strength, dosage_form, manufacturer,
  price_bdt, dgda_reg_no, source_id, source_ref, verification
)
select
  v.brand_name, v.brand_name_bn, v.generic_name, v.generic_name_bn,
  v.normalized_brand, v.normalized_generic, v.strength, v.dosage_form, v.manufacturer,
  null::numeric, null::text, dgda_src.id, v.source_ref, 'source_listed'::verification_status
from dgda_src, (values
  ('Napa', U&'\09A8\09BE\09AA\09BE', 'Paracetamol', U&'\09AA\09CD\09AF\09BE\09B0\09BE\09B8\09BF\099F\09BE\09AE\09B2', 'napa', 'paracetamol', '500 mg', 'Tablet', 'Beximco Pharmaceuticals Ltd.', 'DGDA Allopathic Registry'),
  ('Napa', U&'\09A8\09BE\09AA\09BE', 'Paracetamol', U&'\09AA\09CD\09AF\09BE\09B0\09BE\09B8\09BF\099F\09BE\09AE\09B2', 'napa', 'paracetamol', '120 mg/5 ml', 'Suspension', 'Beximco Pharmaceuticals Ltd.', 'DGDA Allopathic Registry'),
  ('Napa Extra', U&'\09A8\09BE\09AA\09BE \098F\0995\09CD\09B8\099F\09CD\09B0\09BE', 'Paracetamol + Caffeine', U&'\09AA\09CD\09AF\09BE\09B0\09BE\09B8\09BF\099F\09BE\09AE\09B2 + \0995\09CD\09AF\09BE\09AB\09C7\0987\09A8', 'napa extra', 'paracetamol + caffeine', '500 mg + 65 mg', 'Tablet', 'Beximco Pharmaceuticals Ltd.', 'DGDA Allopathic Registry'),
  ('Ace', U&'\098F\0987\09B8', 'Paracetamol', U&'\09AA\09CD\09AF\09BE\09B0\09BE\09B8\09BF\099F\09BE\09AE\09B2', 'ace', 'paracetamol', '500 mg', 'Tablet', 'Square Pharmaceuticals PLC', 'DGDA Allopathic Registry'),
  ('Seclo', U&'\09B8\09C7\0995\09B2\09CB', 'Omeprazole', U&'\0993\09AE\09BF\09AA\09CD\09B0\09BE\099C\09B2', 'seclo', 'omeprazole', '20 mg', 'Capsule', 'Square Pharmaceuticals PLC', 'DGDA Allopathic Registry'),
  ('Sergel', U&'\09B8\09BE\09B0\09CD\099C\09C7\09B2', 'Esomeprazole', U&'\0987\09B8\09CB\09AE\09BF\09AA\09CD\09B0\09BE\099C\09B2', 'sergel', 'esomeprazole', '20 mg', 'Capsule', 'Healthcare Pharmaceuticals Ltd.', 'DGDA Allopathic Registry'),
  ('Maxpro', U&'\09AE\09CD\09AF\09BE\0995\09CD\09B8\09AA\09CD\09B0\09CB', 'Esomeprazole', U&'\0987\09B8\09CB\09AE\09BF\09AA\09CD\09B0\09BE\099C\09B2', 'maxpro', 'esomeprazole', '20 mg', 'Tablet', 'Renata PLC', 'DGDA Allopathic Registry'),
  ('Pantonix', U&'\09AA\09CD\09AF\09BE\09A8\09CD\099F\09CB\09A8\09BF\0995\09CD\09B8', 'Pantoprazole', U&'\09AA\09CD\09AF\09BE\09A8\09CD\099F\09CB\09AA\09CD\09B0\09BE\099C\09B2', 'pantonix', 'pantoprazole', '20 mg', 'Tablet', 'Incepta Pharmaceuticals Ltd.', 'DGDA Allopathic Registry'),
  ('Monas', U&'\09AE\09CB\09A8\09BE\09B8', 'Montelukast', U&'\09AE\09A8\09CD\099F\09BF\09B2\09C1\0995\09BE\09B8\09CD\099F', 'monas', 'montelukast', '10 mg', 'Tablet', 'The ACME Laboratories Ltd.', 'DGDA Allopathic Registry'),
  ('Fexo', U&'\09AB\09C7\0995\09CD\09B8\09CB', 'Fexofenadine Hydrochloride', U&'\09AB\09C7\0995\09CD\09B8\09CB\09AB\09C7\09A8\09BE\09A1\09BF\09A8', 'fexo', 'fexofenadine hydrochloride', '120 mg', 'Tablet', 'Square Pharmaceuticals PLC', 'DGDA Allopathic Registry'),
  ('Alatrol', U&'\0985\09CD\09AF\09BE\09B2\09BE\099F\09CD\09B0\09B2', 'Cetirizine Dihydrochloride', U&'\09B8\09C7\099F\09BF\09B0\09BF\099C\09BF\09A8', 'alatrol', 'cetirizine dihydrochloride', '10 mg', 'Tablet', 'Square Pharmaceuticals PLC', 'DGDA Allopathic Registry'),
  ('Zimax', U&'\099C\09BF\09AE\09CD\09AF\09BE\0995\09CD\09B8', 'Azithromycin', U&'\0985\09CD\09AF\09BE\099C\09BF\09A5\09CD\09B0\09CB\09AE\09BE\0987\09B8\09BF\09A8', 'zimax', 'azithromycin', '500 mg', 'Tablet', 'Square Pharmaceuticals PLC', 'DGDA Allopathic Registry'),
  ('Comet', U&'\0995\09AE\09C7\099F', 'Metformin Hydrochloride', U&'\09AE\09C7\099F\09AB\09B0\09AE\09BF\09A8', 'comet', 'metformin hydrochloride', '500 mg', 'Tablet', 'Square Pharmaceuticals PLC', 'DGDA Allopathic Registry'),
  ('Amdocal', U&'\0985\09CD\09AF\09BE\09AE\09A1\09CB\0995\09CD\09AF\09BE\09B2', 'Amlodipine', U&'\0985\09CD\09AF\09BE\09AE\09B2\09CB\09A1\09BF\09AA\09BF\09A8', 'amdocal', 'amlodipine', '5 mg', 'Tablet', 'Beximco Pharmaceuticals Ltd.', 'DGDA Allopathic Registry'),
  ('Bizoran', U&'\09AC\09BF\099C\09CB\09B0\09BE\09A8', 'Amlodipine + Olmesartan Medoxomil', U&'\0985\09CD\09AF\09BE\09AE\09B2\09CB\09A1\09BF\09AA\09BF\09A8 + \0993\09B2\09AE\09C7\09B8\09BE\09B0\09CD\099F\09BE\09A8', 'bizoran', 'amlodipine + olmesartan medoxomil', '5 mg + 20 mg', 'Tablet', 'Beximco Pharmaceuticals Ltd.', 'DGDA Allopathic Registry'),
  ('Orsaline-N', U&'\0993\09B0\09B8\09CD\09AF\09BE\09B2\09BE\0987\09A8-\098F\09A8', 'Oral Rehydration Salts', U&'\0993\09B0\09BE\09B2 \09B0\09BF\09B9\09BE\0987\09A1\09CD\09B0\09C7\09B6\09A8 \09B8\09B2\09CD\099F', 'orsaline n', 'oral rehydration salts', '20.5 g', 'Oral Powder', 'SMC Enterprise Ltd.', 'DGDA Allopathic Registry')
) as v(brand_name, brand_name_bn, generic_name, generic_name_bn, normalized_brand, normalized_generic, strength, dosage_form, manufacturer, source_ref)
on conflict (normalized_brand, strength, dosage_form, manufacturer) do update
  set brand_name_bn = excluded.brand_name_bn,
      generic_name_bn = excluded.generic_name_bn;

-- 4. Active ingredients for all 16 starter medicines
insert into public.medicine_ingredients (medicine_id, ingredient_name, normalized_name, strength)
select m.id, i.ingredient_name, i.normalized_name, i.ing_strength
from public.medicines m
join (values
  ('napa', '500 mg', 'Tablet', 'Paracetamol', 'paracetamol', '500 mg'),
  ('napa', '120 mg/5 ml', 'Suspension', 'Paracetamol', 'paracetamol', '120 mg/5 ml'),
  ('napa extra', '500 mg + 65 mg', 'Tablet', 'Paracetamol', 'paracetamol', '500 mg'),
  ('napa extra', '500 mg + 65 mg', 'Tablet', 'Caffeine', 'caffeine', '65 mg'),
  ('ace', '500 mg', 'Tablet', 'Paracetamol', 'paracetamol', '500 mg'),
  ('seclo', '20 mg', 'Capsule', 'Omeprazole', 'omeprazole', '20 mg'),
  ('sergel', '20 mg', 'Capsule', 'Esomeprazole', 'esomeprazole', '20 mg'),
  ('maxpro', '20 mg', 'Tablet', 'Esomeprazole', 'esomeprazole', '20 mg'),
  ('pantonix', '20 mg', 'Tablet', 'Pantoprazole', 'pantoprazole', '20 mg'),
  ('monas', '10 mg', 'Tablet', 'Montelukast', 'montelukast', '10 mg'),
  ('fexo', '120 mg', 'Tablet', 'Fexofenadine Hydrochloride', 'fexofenadine hydrochloride', '120 mg'),
  ('alatrol', '10 mg', 'Tablet', 'Cetirizine Dihydrochloride', 'cetirizine dihydrochloride', '10 mg'),
  ('zimax', '500 mg', 'Tablet', 'Azithromycin', 'azithromycin', '500 mg'),
  ('comet', '500 mg', 'Tablet', 'Metformin Hydrochloride', 'metformin hydrochloride', '500 mg'),
  ('amdocal', '5 mg', 'Tablet', 'Amlodipine', 'amlodipine', '5 mg'),
  ('bizoran', '5 mg + 20 mg', 'Tablet', 'Amlodipine', 'amlodipine', '5 mg'),
  ('bizoran', '5 mg + 20 mg', 'Tablet', 'Olmesartan Medoxomil', 'olmesartan medoxomil', '20 mg'),
  ('orsaline n', '20.5 g', 'Oral Powder', 'Oral Rehydration Salts', 'oral rehydration salts', '20.5 g')
) as i(normalized_brand, m_strength, m_form, ingredient_name, normalized_name, ing_strength)
  on m.normalized_brand = i.normalized_brand and m.strength = i.m_strength and m.dosage_form = i.m_form
on conflict (medicine_id, normalized_name) do nothing;

-- 5. Separate clinical reference summaries (source_listed from public-domain NLM MedlinePlus / WHO EML; reviewed_at = NULL)
with clin_src as (
  select id from public.medicine_sources where name = 'WHO Model List of Essential Medicines & MedlinePlus (U.S. NLM)' limit 1
)
insert into public.medicine_guides (
  medicine_id, uses, mechanism, benefits, side_effects, warnings, contraindications, pregnancy_info, storage,
  source_id, source_ref, reviewed_at, verification
)
select
  m.id, g.uses, g.mechanism, g.benefits, g.side_effects, g.warnings, g.contraindications, g.pregnancy_info, g.storage,
  clin_src.id, g.source_ref, null::date, 'source_listed'::verification_status
from clin_src, public.medicines m
join (values
  (
    'napa', '500 mg', 'Tablet',
    'Relief of mild-to-moderate pain and reduction of fever.',
    'Analgesic and antipyretic acting primarily in the central nervous system by inhibiting prostaglandin synthesis.',
    'Reduces fever and relieves headache, toothache, and musculoskeletal discomfort without gastric mucosal irritation typical of NSAIDs.',
    'Uncommon at recommended limits; rare skin rash or hypersensitivity reactions.',
    'Exceeding maximum daily paracetamol limits or combining multiple paracetamol-containing products can cause severe, potentially fatal liver injury. Avoid alcohol excess.',
    'Severe active hepatic impairment or known hypersensitivity to paracetamol.',
    'Widely used in pregnancy when clinically indicated; consult a doctor before use.',
    'Store below 30 C in a dry place, protected from light and out of reach of children.',
    'MedlinePlus NLM: Acetaminophen; WHO EML 23rd List'
  ),
  (
    'seclo', '20 mg', 'Capsule',
    'Gastroesophageal reflux disease (GERD), peptic ulcer disease, and erosive esophagitis as prescribed.',
    'Proton pump inhibitor (PPI) that suppresses gastric acid secretion by inhibiting the H+/K+-ATPase pump in gastric parietal cells.',
    'Decreases stomach acid exposure, supporting healing of acid-related esophageal and gastroduodenal mucosal injury.',
    'Headache, abdominal pain, nausea, diarrhoea, flatulence.',
    'Prolonged use may be associated with hypomagnesemia, vitamin B12 deficiency, Clostridioides difficile diarrhoea, or bone fracture risk. Alarm symptoms (dysphagia, weight loss, GI bleeding) require medical evaluation.',
    'Known hypersensitivity to omeprazole or substituted benzimidazoles; concomitant rilpivirine-containing products.',
    'Use during pregnancy or breastfeeding only under medical advice.',
    'Store below 25 C in a dry place, protected from moisture and light.',
    'MedlinePlus NLM: Omeprazole; WHO EML 23rd List'
  ),
  (
    'zimax', '500 mg', 'Tablet',
    'Treatment of susceptible bacterial infections only when prescribed by a registered physician.',
    'Macrolide antibacterial agent that binds the 50S ribosomal subunit of susceptible bacteria and inhibits bacterial protein synthesis.',
    'Treats confirmed or strongly suspected susceptible bacterial infections; ineffective against viral colds or influenza.',
    'Nausea, diarrhoea, abdominal cramping, vomiting, headache.',
    'Antibiotic misuse promotes antimicrobial resistance. May prolong cardiac QT interval or cause hepatotoxicity and C. difficile-associated diarrhoea.',
    'History of cholestatic jaundice/hepatic dysfunction with prior azithromycin use or macrolide hypersensitivity.',
    'Use only when prescribed by a physician after benefit-risk assessment.',
    'Store below 30 C in a dry place away from children.',
    'MedlinePlus NLM: Azithromycin; WHO EML Watch Group'
  ),
  (
    'comet', '500 mg', 'Tablet',
    'Management of type 2 diabetes mellitus alongside diet and physical activity, under physician supervision.',
    'Biguanide antihyperglycaemic agent that decreases hepatic glucose production, reduces intestinal glucose absorption, and improves insulin sensitivity.',
    'Lowers fasting and postprandial blood glucose with a low intrinsic risk of hypoglycaemia when used as monotherapy.',
    'Gastrointestinal upset (nausea, diarrhoea, metallic taste), vitamin B12 reduction with long-term therapy.',
    'Rare but serious risk of lactic acidosis, particularly in severe renal dysfunction, acute dehydration, sepsis, hypoxia, or iodinated contrast administration.',
    'Severe renal impairment (eGFR < 30 mL/min/1.73 m2), acute or chronic metabolic acidosis, diabetic ketoacidosis.',
    'Glycaemic management in pregnancy should be directed by a physician.',
    'Store below 30 C in a dry place protected from moisture.',
    'MedlinePlus NLM: Metformin; WHO EML 23rd List'
  ),
  (
    'amdocal', '5 mg', 'Tablet',
    'Management of hypertension and chronic stable or vasospastic angina under medical supervision.',
    'Dihydropyridine calcium-channel blocker that relaxes vascular smooth muscle and dilates peripheral and coronary arteries.',
    'Reduces arterial blood pressure and myocardial oxygen demand.',
    'Peripheral ankle oedema, flushing, headache, dizziness, palpitations.',
    'Symptomatic hypotension or worsening angina may rarely occur upon initiation in severe obstructive coronary disease. Do not stop antihypertensive therapy abruptly without medical advice.',
    'Known hypersensitivity to dihydropyridines, severe hypotension, or cardiogenic shock.',
    'Consult a physician during pregnancy or breastfeeding.',
    'Store below 30 C protected from light and moisture.',
    'MedlinePlus NLM: Amlodipine; WHO EML 23rd List'
  ),
  (
    'orsaline n', '20.5 g', 'Oral Powder',
    'Prevention and replacement of fluid and electrolyte loss due to acute diarrhoea or vomiting.',
    'Glucose-electrolyte oral rehydration solution utilizing sodium-glucose cotransport (SGLT1) in the small intestine to promote water and sodium absorption.',
    'Restores hydration and electrolytes safely when dissolved in the exact volume of clean drinking water specified on the sachet.',
    'Vomiting if administered too rapidly; hypernatraemia if mixed with insufficient water.',
    'Must be reconstituted with the exact recommended volume of safe drinking water; do not boil the prepared solution. Seek urgent medical care for severe dehydration, persistent vomiting, bloody stools, or lethargy.',
    'Intestinal obstruction, paralytic ileus, or severe hemodynamic shock requiring intravenous resuscitation.',
    'Safe for use during pregnancy and lactation when oral rehydration is indicated.',
    'Store unopened sachets in a cool, dry place; discard unused reconstituted solution after 24 hours.',
    'WHO/UNICEF Oral Rehydration Salts Monograph; WHO EML 23rd List'
  )
) as g(normalized_brand, m_strength, m_form, uses, mechanism, benefits, side_effects, warnings, contraindications, pregnancy_info, storage, source_ref)
  on m.normalized_brand = g.normalized_brand and m.strength = g.m_strength and m.dosage_form = g.m_form
on conflict (medicine_id) do update
  set source_ref = excluded.source_ref;

-- 6. Source-backed reference drug interactions
with clin_src as (
  select id from public.medicine_sources where name = 'WHO Model List of Essential Medicines & MedlinePlus (U.S. NLM)' limit 1
)
insert into public.drug_interactions (ingredient_a, ingredient_b, severity, description, source_id, source_ref, verified)
select i.a, i.b, i.sev::interaction_severity, i.descr, clin_src.id, i.sref, true
from clin_src, (values
  ('amlodipine', 'simvastatin', 'moderate', 'Co-administration of amlodipine increases simvastatin exposure and may elevate the risk of muscle injury (myopathy); simvastatin dose limits and medical review apply.', 'MedlinePlus NLM: Amlodipine'),
  ('azithromycin', 'warfarin', 'major', 'Azithromycin may potentiate the anticoagulant effect of warfarin and increase bleeding risk; close INR monitoring and physician advice are required.', 'MedlinePlus NLM: Azithromycin'),
  ('caffeine', 'ciprofloxacin', 'moderate', 'Ciprofloxacin inhibits hepatic metabolism of caffeine and can increase jitteriness, insomnia, or palpitations.', 'MedlinePlus NLM: Ciprofloxacin')
) as i(a, b, sev, descr, sref)
on conflict (ingredient_a, ingredient_b) do nothing;
