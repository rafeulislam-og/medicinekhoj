import type { ReactNode } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { useAuth, type Role } from '@/lib/auth';
import { EmptyState, Spinner, btn } from './ui';

export default function ProtectedRoute({
  roles,
  children,
}: {
  roles?: Role[];
  children: ReactNode;
}) {
  const { user, profile, loading } = useAuth();
  const loc = useLocation();

  if (loading) return <Spinner label="Loading" />;

  if (!user) {
    const next = encodeURIComponent(loc.pathname + loc.search);
    return <Navigate to={`/auth?next=${next}`} replace />;
  }

  if (roles && (!profile || !roles.includes(profile.role))) {
    const needed = roles.includes('pharmacy') ? 'Pharmacy owner or Administrator' : 'Administrator';
    return (
      <EmptyState
        title="Access restricted"
        text={`This area requires a ${needed} role. Your current role is "${profile?.role ?? 'user'}".`}
        action={
          <Link to="/app" className={btn.primary}>
            Back to dashboard
          </Link>
        }
      />
    );
  }

  return <>{children}</>;
}
