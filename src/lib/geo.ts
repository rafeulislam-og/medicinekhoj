export const directionsUrl = (p: {
  lat?: number | null;
  lng?: number | null;
  name: string;
  sub?: string;
  address?: string;
}) =>
  `https://www.google.com/maps/dir/?api=1&destination=${
    p.lat != null && p.lng != null
      ? `${p.lat},${p.lng}`
      : encodeURIComponent(`${p.name} ${p.address ?? p.sub ?? ''}`.trim())
  }`;

export const haversineKm = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => {
  const r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r;
  const dLng = (b.lng - a.lng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
};

export const BANGLADESH_DIVISIONS = [
  'Barishal',
  'Chattogram',
  'Dhaka',
  'Khulna',
  'Mymensingh',
  'Rajshahi',
  'Rangpur',
  'Sylhet',
] as const;

export type BangladeshDivision = (typeof BANGLADESH_DIVISIONS)[number];

/** Complete official mapping of Bangladesh's 64 districts (including all 36 seeded service_areas districts) to their 8 Divisions. */
export const DISTRICT_TO_DIVISION: Record<string, BangladeshDivision> = {
  // Dhaka Division (13)
  Dhaka: 'Dhaka',
  Faridpur: 'Dhaka',
  Gazipur: 'Dhaka',
  Gopalganj: 'Dhaka',
  Kishoreganj: 'Dhaka',
  Madaripur: 'Dhaka',
  Manikganj: 'Dhaka',
  Munshiganj: 'Dhaka',
  Narayanganj: 'Dhaka',
  Narsingdi: 'Dhaka',
  Rajbari: 'Dhaka',
  Shariatpur: 'Dhaka',
  Tangail: 'Dhaka',
  // Chattogram Division (11)
  Bandarban: 'Chattogram',
  Brahmanbaria: 'Chattogram',
  Chandpur: 'Chattogram',
  Chattogram: 'Chattogram',
  "Cox's Bazar": 'Chattogram',
  Cumilla: 'Chattogram',
  Feni: 'Chattogram',
  Khagrachhari: 'Chattogram',
  Lakshmipur: 'Chattogram',
  Noakhali: 'Chattogram',
  Rangamati: 'Chattogram',
  // Rajshahi Division (8)
  Bogura: 'Rajshahi',
  Chapainawabganj: 'Rajshahi',
  Joypurhat: 'Rajshahi',
  Naogaon: 'Rajshahi',
  Natore: 'Rajshahi',
  Pabna: 'Rajshahi',
  Rajshahi: 'Rajshahi',
  Sirajganj: 'Rajshahi',
  // Khulna Division (10)
  Bagerhat: 'Khulna',
  Chuadanga: 'Khulna',
  Jashore: 'Khulna',
  Jhenaidah: 'Khulna',
  Khulna: 'Khulna',
  Kushtia: 'Khulna',
  Magura: 'Khulna',
  Meherpur: 'Khulna',
  Narail: 'Khulna',
  Satkhira: 'Khulna',
  // Barishal Division (6)
  Barguna: 'Barishal',
  Barishal: 'Barishal',
  Bhola: 'Barishal',
  Jhalokati: 'Barishal',
  Patuakhali: 'Barishal',
  Pirojpur: 'Barishal',
  // Sylhet Division (4)
  Habiganj: 'Sylhet',
  Moulvibazar: 'Sylhet',
  Sunamganj: 'Sylhet',
  Sylhet: 'Sylhet',
  // Rangpur Division (8)
  Dinajpur: 'Rangpur',
  Gaibandha: 'Rangpur',
  Kurigram: 'Rangpur',
  Lalmonirhat: 'Rangpur',
  Nilphamari: 'Rangpur',
  Panchagarh: 'Rangpur',
  Rangpur: 'Rangpur',
  Thakurgaon: 'Rangpur',
  // Mymensingh Division (4)
  Jamalpur: 'Mymensingh',
  Mymensingh: 'Mymensingh',
  Netrokona: 'Mymensingh',
  Sherpur: 'Mymensingh',
};

export const divisionOfDistrict = (district: string): BangladeshDivision | null =>
  DISTRICT_TO_DIVISION[district] ?? null;

/** Computes a geographic bounding box [south, west, north, east] around (lat, lng) for a given radius in km. */
export function bboxAround(center: { lat: number; lng: number }, radiusKm: number): [number, number, number, number] {
  const clampedKm = Math.max(0.5, Math.min(10, radiusKm));
  const dLat = clampedKm / 110.574;
  const dLng = clampedKm / (111.32 * Math.max(0.2, Math.cos((center.lat * Math.PI) / 180)));
  return [
    Number((center.lat - dLat).toFixed(5)),
    Number((center.lng - dLng).toFixed(5)),
    Number((center.lat + dLat).toFixed(5)),
    Number((center.lng + dLng).toFixed(5)),
  ];
}
