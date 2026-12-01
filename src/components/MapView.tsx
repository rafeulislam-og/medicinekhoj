import { useEffect } from 'react';
import { MapContainer, Marker, Popup, TileLayer, useMap } from 'react-leaflet';
import L from 'leaflet';
import { directionsUrl } from '@/lib/geo';

export interface MapPoint {
  id: string;
  lat: number;
  lng: number;
  name: string;
  sub?: string;
  verified?: boolean;
}

const verifiedPin = L.divIcon({
  className: '',
  html: '<div class="mk-pin" style="width:26px;height:26px;background:#0b5d45"></div>',
  iconSize: [26, 26],
  iconAnchor: [13, 26],
  popupAnchor: [0, -24],
});

const osmPin = L.divIcon({
  className: '',
  html: '<div class="mk-pin" style="width:24px;height:24px;background:#b45309"></div>',
  iconSize: [24, 24],
  iconAnchor: [12, 24],
  popupAnchor: [0, -22],
});

const me = L.divIcon({
  className: '',
  html: '<div style="width:16px;height:16px;border-radius:50%;background:#2563eb;border:3px solid #fff;box-shadow:0 0 0 4px rgba(37,99,235,.3)"></div>',
  iconSize: [16, 16],
  iconAnchor: [8, 8],
});

function Fit({
  points,
  center,
}: {
  points: MapPoint[];
  center: { lat: number; lng: number } | null;
}) {
  const map = useMap();
  useEffect(() => {
    const pts: [number, number][] = points.map((p) => [p.lat, p.lng]);
    if (center) pts.push([center.lat, center.lng]);
    if (pts.length === 1) {
      map.setView(pts[0], 14);
    } else if (pts.length > 1) {
      map.fitBounds(L.latLngBounds(pts), { padding: [32, 32], maxZoom: 15 });
    }
  }, [points, center, map]);
  return null;
}

export default function MapView({
  points,
  user,
  areaCenter,
}: {
  points: MapPoint[];
  user: { lat: number; lng: number } | null;
  areaCenter?: { lat: number; lng: number } | null;
}) {
  return (
    <MapContainer
      center={[23.78, 90.4]}
      zoom={11}
      scrollWheelZoom={false}
      className="h-[300px] w-full rounded-2xl border border-mint-200 sm:h-[400px]"
      aria-label="Pharmacy map"
    >
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      <Fit points={points} center={user ?? areaCenter ?? null} />
      {user && (
        <Marker position={[user.lat, user.lng]} icon={me}>
          <Popup>Your location</Popup>
        </Marker>
      )}
      {points.map((p) => (
        <Marker key={p.id} position={[p.lat, p.lng]} icon={p.verified === false ? osmPin : verifiedPin}>
          <Popup>
            <strong>{p.name}</strong>
            <br />
            <span>{p.verified === false ? 'Unverified OpenStreetMap listing' : 'Verified MedicineKhoj pharmacy'}</span>
            {p.sub && (
              <>
                <br />
                {p.sub}
              </>
            )}
            <br />
            <a href={directionsUrl(p)} target="_blank" rel="noreferrer noopener">
              Google Maps Directions
            </a>
          </Popup>
        </Marker>
      ))}
    </MapContainer>
  );
}
