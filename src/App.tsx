import { lazy, Suspense } from 'react';
import { Route, Routes, Navigate } from 'react-router-dom';
import { AppShell, PublicLayout } from './components/Layout';
import ProtectedRoute from './components/ProtectedRoute';
import { Spinner } from './components/ui';
import Landing from './pages/Landing';
import Auth from './pages/Auth';
import Dashboard from './pages/Dashboard';
import { About, Contact, Disclaimer, FAQ, Privacy, Terms } from './pages/Static';

const MediLens = lazy(() => import('./pages/MediLens'));
const MediFind = lazy(() => import('./pages/MediFind'));
const MediGuide = lazy(() => import('./pages/MediGuide'));
const MedicineDetail = lazy(() => import('./pages/MedicineDetail'));
const MediScript = lazy(() => import('./pages/MediScript'));
const PrescriptionDetail = lazy(() => import('./pages/PrescriptionDetail'));
const MediReminder = lazy(() => import('./pages/MediReminder'));
const MediExpiry = lazy(() => import('./pages/MediExpiry'));
const InventoryDetail = lazy(() => import('./pages/InventoryDetail'));
const MediTranslate = lazy(() => import('./pages/MediTranslate'));
const TranslationDetail = lazy(() => import('./pages/TranslationDetail'));
const MediSafe = lazy(() => import('./pages/MediSafe'));
const MediCompare = lazy(() => import('./pages/MediCompare'));
const PharmacyDashboard = lazy(() => import('./pages/PharmacyDashboard'));
const AdminDashboard = lazy(() => import('./pages/AdminDashboard'));

export default function App() {
  return (
    <Suspense fallback={<Spinner />}>
      <Routes>
        <Route element={<PublicLayout />}>
          <Route path="/" element={<Landing />} />
          <Route path="/auth" element={<Auth />} />
          <Route path="/about" element={<About />} />
          <Route path="/faq" element={<FAQ />} />
          <Route path="/contact" element={<Contact />} />
          <Route path="/privacy" element={<Privacy />} />
          <Route path="/terms" element={<Terms />} />
          <Route path="/disclaimer" element={<Disclaimer />} />
        </Route>
        <Route path="/app" element={<AppShell />}>
          <Route index element={<Dashboard />} />
          <Route path="lens" element={<MediLens />} />
          <Route path="find" element={<MediFind />} />
          <Route path="guide" element={<MediGuide />} />
          <Route path="guide/:id" element={<MedicineDetail />} />
          <Route path="script" element={<ProtectedRoute><MediScript initialView="list" /></ProtectedRoute>} />
          <Route path="script/upload" element={<ProtectedRoute><MediScript initialView="upload" /></ProtectedRoute>} />
          <Route path="script/:id" element={<ProtectedRoute><PrescriptionDetail /></ProtectedRoute>} />
          <Route path="reminders" element={<ProtectedRoute><MediReminder /></ProtectedRoute>} />
          <Route path="expiry" element={<ProtectedRoute><MediExpiry initialTab="cabinet" /></ProtectedRoute>} />
          <Route path="expiry/add" element={<ProtectedRoute><MediExpiry initialTab="add" /></ProtectedRoute>} />
          <Route path="expiry/:id" element={<ProtectedRoute><InventoryDetail /></ProtectedRoute>} />
          <Route path="translate" element={<MediTranslate initialTab="upload" />} />
          <Route path="translate/upload" element={<MediTranslate initialTab="upload" />} />
          <Route path="translate/:id" element={<ProtectedRoute><TranslationDetail /></ProtectedRoute>} />
          <Route path="safe" element={<MediSafe />} />
          <Route path="compare" element={<MediCompare />} />
          <Route path="pharmacy" element={<ProtectedRoute roles={['pharmacy', 'admin']}><PharmacyDashboard /></ProtectedRoute>} />
          <Route path="admin" element={<ProtectedRoute roles={['admin']}><AdminDashboard /></ProtectedRoute>} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}
