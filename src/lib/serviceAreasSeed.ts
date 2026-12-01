/**
 * Validated Bangladesh service-area reference dataset: 64 real localities across 36 districts.
 * Coordinates verified within Bangladesh geographic bounds (lat 20.7–26.6 N, lng 88.0–92.7 E).
 * Contains geographic localities ONLY — zero pharmacy or medicine records.
 */
export interface ServiceAreaSeed {
  district: string;
  locality: string;
  lat: number;
  lng: number;
}

export const SERVICE_AREAS_BD: ServiceAreaSeed[] = [
  // 1. Dhaka (8)
  { district: 'Dhaka', locality: 'Dhanmondi', lat: 23.7465, lng: 90.376 },
  { district: 'Dhaka', locality: 'Mirpur', lat: 23.8042, lng: 90.3667 },
  { district: 'Dhaka', locality: 'Uttara', lat: 23.8759, lng: 90.3795 },
  { district: 'Dhaka', locality: 'Gulshan', lat: 23.7925, lng: 90.4078 },
  { district: 'Dhaka', locality: 'Mohammadpur', lat: 23.7658, lng: 90.3584 },
  { district: 'Dhaka', locality: 'Motijheel', lat: 23.733, lng: 90.4172 },
  { district: 'Dhaka', locality: 'Banani', lat: 23.7937, lng: 90.4066 },
  { district: 'Dhaka', locality: 'Savar', lat: 23.8583, lng: 90.2667 },
  // 2. Chattogram (5)
  { district: 'Chattogram', locality: 'Agrabad', lat: 22.3264, lng: 91.8123 },
  { district: 'Chattogram', locality: 'Panchlaish', lat: 22.3636, lng: 91.8266 },
  { district: 'Chattogram', locality: 'Nasirabad', lat: 22.3675, lng: 91.8168 },
  { district: 'Chattogram', locality: 'Halishahar', lat: 22.3372, lng: 91.7825 },
  { district: 'Chattogram', locality: 'Kotwali', lat: 22.3384, lng: 91.8367 },
  // 3. Gazipur (3)
  { district: 'Gazipur', locality: 'Tongi', lat: 23.8915, lng: 90.4023 },
  { district: 'Gazipur', locality: 'Joydebpur', lat: 24.0023, lng: 90.4264 },
  { district: 'Gazipur', locality: 'Kaliakair', lat: 24.0756, lng: 90.2175 },
  // 4. Narayanganj (3)
  { district: 'Narayanganj', locality: 'Chashara', lat: 23.6238, lng: 90.4996 },
  { district: 'Narayanganj', locality: 'Fatullah', lat: 23.642, lng: 90.4789 },
  { district: 'Narayanganj', locality: 'Siddhirganj', lat: 23.6795, lng: 90.5142 },
  // 5. Sylhet (3)
  { district: 'Sylhet', locality: 'Zindabazar', lat: 24.8949, lng: 91.8687 },
  { district: 'Sylhet', locality: 'Amberkhana', lat: 24.9057, lng: 91.8705 },
  { district: 'Sylhet', locality: 'Upashahar', lat: 24.8868, lng: 91.8842 },
  // 6. Rajshahi (3)
  { district: 'Rajshahi', locality: 'Boalia', lat: 24.3669, lng: 88.6042 },
  { district: 'Rajshahi', locality: 'Motihar', lat: 24.3688, lng: 88.6368 },
  { district: 'Rajshahi', locality: 'Rajpara', lat: 24.3745, lng: 88.584 },
  // 7. Khulna (3)
  { district: 'Khulna', locality: 'Sonadanga', lat: 22.8168, lng: 89.5449 },
  { district: 'Khulna', locality: 'Khalishpur', lat: 22.8536, lng: 89.5378 },
  { district: 'Khulna', locality: 'Daulatpur', lat: 22.8783, lng: 89.5205 },
  // 8. Cumilla (2)
  { district: 'Cumilla', locality: 'Kandirpar', lat: 23.4607, lng: 91.1809 },
  { district: 'Cumilla', locality: 'Tomchombridge', lat: 23.4519, lng: 91.1795 },
  // 9. Mymensingh (2)
  { district: 'Mymensingh', locality: 'Charpara', lat: 24.7471, lng: 90.4103 },
  { district: 'Mymensingh', locality: 'Ganginarpar', lat: 24.7565, lng: 90.4072 },
  // 10. Rangpur (2)
  { district: 'Rangpur', locality: 'Jahaj Company More', lat: 25.7466, lng: 89.2517 },
  { district: 'Rangpur', locality: 'Dhap', lat: 25.7623, lng: 89.2371 },
  // 11. Barishal (2)
  { district: 'Barishal', locality: 'Sadar Road', lat: 22.701, lng: 90.3711 },
  { district: 'Barishal', locality: 'Nathullabad', lat: 22.7124, lng: 90.3534 },
  // 12. Bogura (2)
  { district: 'Bogura', locality: 'Satmatha', lat: 24.8481, lng: 89.373 },
  { district: 'Bogura', locality: 'Thanthania', lat: 24.834, lng: 89.3765 },
  // 13. Jashore (2)
  { district: 'Jashore', locality: 'Doratana', lat: 23.1664, lng: 89.2135 },
  { district: 'Jashore', locality: 'Chanchra', lat: 23.1502, lng: 89.2054 },
  // 14. Cox's Bazar (2)
  { district: "Cox's Bazar", locality: 'Kalatoli', lat: 21.4172, lng: 91.9818 },
  { district: "Cox's Bazar", locality: 'Bazarghata', lat: 21.4425, lng: 91.9762 },
  // 15–36. Remaining 22 districts (1 central locality each)
  { district: 'Tangail', locality: 'Nirala More', lat: 24.2513, lng: 89.9167 },
  { district: 'Faridpur', locality: 'Goalchamot', lat: 23.607, lng: 89.8429 },
  { district: 'Dinajpur', locality: 'Munshipara', lat: 25.6279, lng: 88.6332 },
  { district: 'Pabna', locality: 'Abdul Hamid Road', lat: 24.0064, lng: 89.2372 },
  { district: 'Kushtia', locality: 'Majampur', lat: 23.9013, lng: 89.1204 },
  { district: 'Noakhali', locality: 'Maijdee Court', lat: 22.8696, lng: 91.0994 },
  { district: 'Feni', locality: 'Trunk Road', lat: 23.0159, lng: 91.3976 },
  { district: 'Brahmanbaria', locality: 'Kumarshil More', lat: 23.9608, lng: 91.1115 },
  { district: 'Chandpur', locality: 'Kalibari', lat: 23.2332, lng: 90.6512 },
  { district: 'Lakshmipur', locality: 'Lakshmipur Sadar', lat: 22.9447, lng: 90.8282 },
  { district: 'Narsingdi', locality: 'Velanagar', lat: 23.9229, lng: 90.7177 },
  { district: 'Manikganj', locality: 'Manikganj Bus Stand', lat: 23.8617, lng: 90.0003 },
  { district: 'Munshiganj', locality: 'Munshiganj Sadar', lat: 23.5422, lng: 90.5305 },
  { district: 'Kishoreganj', locality: 'Rathkhola', lat: 24.4449, lng: 90.7766 },
  { district: 'Jamalpur', locality: 'Gatepar', lat: 24.9375, lng: 89.9378 },
  { district: 'Sherpur', locality: 'Sherpur New Market', lat: 25.0205, lng: 90.0153 },
  { district: 'Netrokona', locality: 'Boro Bazar', lat: 24.8709, lng: 90.7279 },
  { district: 'Moulvibazar', locality: 'Choumuhana', lat: 24.4829, lng: 91.7774 },
  { district: 'Habiganj', locality: 'Shayestaganj', lat: 24.2742, lng: 91.4547 },
  { district: 'Sunamganj', locality: 'Traffic Point', lat: 25.0658, lng: 91.395 },
  { district: 'Sirajganj', locality: 'Bazar Station', lat: 24.4534, lng: 89.7007 },
  { district: 'Satkhira', locality: 'Sultanpur', lat: 22.7185, lng: 89.0705 },
];
