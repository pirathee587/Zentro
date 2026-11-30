import { Outlet, useLocation } from 'react-router-dom';
import { RouteAccessibility } from '@/shared/ui/RouteAccessibility';

export function PublicLayout() {
  const { pathname } = useLocation();
  if (pathname === '/') return <><RouteAccessibility portal="SwiftDrop home" /><Outlet /></>;
  if (pathname.startsWith('/track')) return <><RouteAccessibility portal="Track a parcel" /><main id="main-content"><Outlet /></main></>;
  const portalName = pathname.startsWith('/register') || pathname.startsWith('/signup') ? 'Register' : pathname === '/merchant' ? 'Merchant' : 'Sign in';
  return (
    <>
      <RouteAccessibility portal={portalName} />
      <main id="main-content">
        <Outlet />
      </main>
    </>
  );
}
