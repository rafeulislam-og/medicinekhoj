export interface ModuleDef { key: string; path: string; icon: string; title: string; desc: string; auth?: boolean }

export const MODULES: ModuleDef[] = [
  { key: 'lens', path: '/app/lens', icon: 'scan', title: 'MediLens', desc: 'Scan a medicine package and match it to the catalogue.' },
  { key: 'find', path: '/app/find', icon: 'pin', title: 'MediFind', desc: 'Find nearby pharmacies and check stock updates.' },
  { key: 'guide', path: '/app/guide', icon: 'book', title: 'MediGuide', desc: 'Read source-labelled medicine information.' },
  { key: 'script', path: '/app/script', icon: 'file', title: 'MediScript', desc: 'Store prescriptions privately and read them as text.', auth: true },
  { key: 'reminder', path: '/app/reminders', icon: 'bell', title: 'MediReminder', desc: 'Reminders for the schedule your doctor gave you.', auth: true },
  { key: 'expiry', path: '/app/expiry', icon: 'box', title: 'MediExpiry', desc: 'Track your home medicines and their expiry dates.', auth: true },
  { key: 'translate', path: '/app/translate', icon: 'lang', title: 'MediTranslate', desc: 'Translate medicine leaflets from English to Bangla.' },
  { key: 'safe', path: '/app/safe', icon: 'shield', title: 'MediSafe', desc: 'Check duplicate ingredients and verified interactions.' },
  { key: 'compare', path: '/app/compare', icon: 'scale', title: 'MediCompare', desc: 'Compare medicines side by side.' },
];
