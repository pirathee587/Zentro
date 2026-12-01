import { Outlet, useLocation } from 'react-router-dom';
import { RouteAccessibility } from '@/shared/ui/RouteAccessibility';
import { ZentroChatbot } from '@/components/ui/ZentroChatbot';
import { ToastProvider } from '../components/Toast';
import { BackgroundPaths } from '../ui';
import { Header } from './Header';
// Legacy page styles stay loaded until every page is rebuilt (removed in the clean-up phase).
import './customer.css';
import '../styles/swiftdrop.css';

/** The floating assistant is replaced by the inline one on the Support page only. */
const isSupportPage = (pathname: string) => pathname.replace(/\/+$/, '') === '/customer/support';

export function CustomerLayout() {
  const { pathname } = useLocation();
  return (
    <ToastProvider>
      <div className="customer-portal sw-root">
        <BackgroundPaths />
        <RouteAccessibility portal="Customer dashboard" />
        <Header />
        <main className="sw-main" id="main-content">
          <Outlet />
        </main>
        {!isSupportPage(pathname) && <ZentroChatbot />}
      </div>
    </ToastProvider>
  );
}

export default CustomerLayout;
