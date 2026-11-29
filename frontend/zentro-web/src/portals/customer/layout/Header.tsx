import { NotificationBell } from '@/shared/domain/notifications/NotificationBell';
import React, { useState, useRef, useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Button as BaseButton, LogoPill } from '@/shared/ui';
import { useAuth } from '@/shared/auth/useAuth';
import { useTheme } from './useTheme';
import {
  SunIcon,
  MoonIcon,
  UserIcon,
} from '../components/icons';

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
  const location = useLocation();
  const [profileOpen, setProfileOpen] = useState(false);
  const profileRef = useRef<HTMLDivElement>(null);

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

        {/* Center pill nav (scrolls horizontally on small screens) */}
        <div className="sd-nav-scroll-wrap" role="region" aria-label="Main Navigation Scroll">
          <nav className="sd-nav-pill" aria-label="Customer Navigation">
            {NAV_ITEMS.map((item) => {
              const isActive = item.exact
                ? location.pathname === item.to
                : location.pathname.startsWith(item.to);

              return (
                <Link
                  key={item.to}
                  to={item.to}
                  className={`sd-nav-link ${isActive ? 'active is-active' : ''}`}
                  aria-current={isActive ? 'page' : undefined}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>

        {/* Right side actions */}
        <div className="sd-header-actions">
          {/* Theme toggle */}
          <BaseButton
            type="button"
            onClick={toggleTheme}
            className="sd-icon-btn"
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
            title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
          >
            {theme === 'dark' ? <SunIcon size={19} strokeWidth={1.75} /> : <MoonIcon size={19} strokeWidth={1.75} />}
          </BaseButton>

          {/* Notifications button */}
          <NotificationBell portal="CUSTOMER" />

          {/* Profile button (circular, --card background) */}
          <div
            className="sd-profile-menu-wrap"
            ref={profileRef}
            onKeyDown={(event) => {
              if (event.key === 'Escape' && profileOpen) {
                event.preventDefault();
                setProfileOpen(false);
                profileRef.current?.querySelector('button')?.focus();
              }
            }}
            onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) setProfileOpen(false);
            }}
          >
            <BaseButton
              type="button"
              onClick={() => setProfileOpen((prev) => !prev)}
              className="sd-icon-btn sd-profile-btn"
              aria-label="User profile options"
              aria-expanded={profileOpen}
              aria-controls="customer-profile-panel"
            >
              <UserIcon size={19} strokeWidth={1.75} />
            </BaseButton>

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
                <BaseButton
                  type="button"
                  className="sd-dropdown-logout-btn"
                  onClick={() => {
                    setProfileOpen(false);
                    void logout();
                  }}
                >
                  Sign out
                </BaseButton>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
};
