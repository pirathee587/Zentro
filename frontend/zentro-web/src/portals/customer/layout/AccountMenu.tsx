import { useLocation } from 'react-router-dom';
import { Bot, CircleHelp, Flag, LogOut, Receipt, User } from 'lucide-react';
import { useAuth } from '@/shared/auth/useAuth';
import { Dropdown, MenuButton, MenuLink, MenuSeparator, PlainButton, iconProps } from '../ui';
import { initials, openAssistant } from './accountActions';
import { useCustomerName } from '../services/useCustomerName';

/** Avatar dropdown (design `.prof-pop`). Saved addresses and notification settings are hidden: no endpoints. */
export function AccountMenu() {
  const { user, logout } = useAuth();
  const { pathname } = useLocation();
  const displayName = useCustomerName();
  const name = displayName || 'Customer';
  const short = initials(displayName, user?.email);
  return (
    <Dropdown kind="menu" label="Account" panelClassName="sw-prof-pop"
      renderTrigger={(props) => <PlainButton {...props} className="sw-avatar" aria-label="User profile options">{short}</PlainButton>}>
      <div className="sw-prof-h">
        <span className="sw-avatar" aria-hidden="true">{short}</span>
        <div><b>{name}</b>{user?.email && <span>{user.email}</span>}</div>
      </div>
      <MenuLink to="/customer/profile"><User {...iconProps} />My profile</MenuLink>
      <MenuLink to="/customer/receipts"><Receipt {...iconProps} />Receipts &amp; payments</MenuLink>
      <MenuSeparator />
      <MenuLink to="/customer/support/report"><Flag {...iconProps} />Report an issue</MenuLink>
      <MenuButton onClick={() => openAssistant(pathname.replace(/\/+$/, '') === '/customer/support')}><Bot {...iconProps} />Ask SwiftDrop AI</MenuButton>
      <MenuLink to="/customer/support"><CircleHelp {...iconProps} />Help centre</MenuLink>
      <MenuSeparator />
      <MenuButton danger onClick={() => void logout()}><LogOut {...iconProps} />Sign out</MenuButton>
    </Dropdown>
  );
}
