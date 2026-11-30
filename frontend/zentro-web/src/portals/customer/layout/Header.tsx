import { NotificationBell } from '@/shared/domain/notifications/NotificationBell';
import React, { useState, useRef, useEffect } from 'react';
import { NavLink } from 'react-router-dom';
import { Button, LogoPill, SunIcon, MoonIcon, UserIcon, useTheme } from '@/shared/ui';
import { useAuth } from '@/shared/auth/useAuth';

interface NavItem {
  to: string;
  label: string;
  exact?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { to: '/customer', label: 'Dashboard', exact: true },
  { to: '/customer/send', label: 'Send parcel' },
  { to: '/customer/track', label: 'Track' },
  { to: '/customer/history', label: 'History' },
  { to: '/customer/receipts', label: 'Receipts' },
  { to: '/customer/support', label: 'Support' },
];

export const Header: React.FC = () => {
  const { user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const [profileOpen, setProfileOpen] = useState(false);
  const profileRef = useRef<HTMLDivElement>(null);
  const profileButtonRef = useRef<HTMLButtonElement>(null);

  // Close profile dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (profileRef.current && !profileRef.current.contains(event.target as Node)) {
        setProfileOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const displayName = user?.name || 'Customer';
  const displayRole = user?.roles?.join(', ') || 'CUSTOMER';

  return (
    <header className="sd-header-wrap" role="banner">
      <div className="sd-header">
        {/* Logo pill "SwiftDrop Customer" */}
        <LogoPill to="/customer" role="Customer" ariaLabel="SwiftDrop Customer Home" />

        {/* Center pill nav */}
        <div className="sd-nav-scroll-wrap" role="region" aria-label="Main Navigation Scroll">
          <nav className="sd-nav-pill" aria-label="Customer Navigation">
            {NAV_ITEMS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.exact}
                className={({ isActive }) => `sd-nav-link ${isActive ? 'active is-active' : ''}`}
              >
                {item.label}
              </NavLink>
            ))}
          </nav>
        </div>

        {/* Right side actions */}
        <div className="sd-header-actions">
          {/* Theme toggle */}
          <Button
            type="button"
            onClick={toggleTheme}
            className="sd-icon-btn"
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
            title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
          >
            {theme === 'dark' ? (
              <SunIcon size={20} strokeWidth={2} />
            ) : (
              <MoonIcon size={20} strokeWidth={2} />
            )}
          </Button>

          {/* Notifications button */}
          <NotificationBell portal="CUSTOMER" />

          {/* User profile dropdown button */}
          <div
            className="sd-profile-menu-wrap"
            ref={profileRef}
            onKeyDown={(event) => {
              if (event.key === 'Escape' && profileOpen) {
                event.preventDefault();
                setProfileOpen(false);
                profileButtonRef.current?.focus();
              }
            }}
            onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) setProfileOpen(false);
            }}
          >
            <Button
              ref={profileButtonRef}
              type="button"
              onClick={() => setProfileOpen((prev) => !prev)}
              className="sd-icon-btn"
              aria-label="User profile options"
              aria-expanded={profileOpen}
              aria-controls="customer-profile-panel"
              title="Account"
            >
              <UserIcon size={20} strokeWidth={2} />
            </Button>

            {profileOpen && (
              <div className="sd-profile-dropdown" id="customer-profile-panel">
                <div className="sd-profile-user-info">
                  <div className="sd-profile-avatar-row">
                    <div className="sd-profile-avatar-icon" aria-hidden="true">
                      <UserIcon size={18} strokeWidth={1.75} />
                    </div>
                    <div className="sd-profile-text-col">
                      <strong className="sd-profile-name">{displayName}</strong>
                      {user?.email && <span className="sd-profile-email">{user.email}</span>}
                      <small className="sd-profile-role">{displayRole}</small>
                    </div>
                  </div>
                </div>
                <hr className="sd-dropdown-divider" />
                <Button
                  type="button"
                  className="sd-dropdown-logout-btn"
                  onClick={() => {
                    setProfileOpen(false);
                    void logout();
                  }}
                >
                  Sign out
                </Button>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
};

export default Header;
