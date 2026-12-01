import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { Menu, Moon, Sun } from 'lucide-react';
import { useTheme } from '@/shared/ui';
import logo from '@/assets/zentro-logo.png';
import { PlainButton, cn, iconProps } from '../ui';
import { NotificationsMenu } from './NotificationsMenu';
import { AccountMenu } from './AccountMenu';
import { TrackSearch } from './TrackSearch';
import { NAV_ITEMS } from './navItems';


export function Header() {
  const { theme, toggleTheme } = useTheme();
  const { pathname } = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const nav = useRef<HTMLElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const next = theme === 'dark' ? 'light' : 'dark';

  useEffect(() => { setMenuOpen(false); }, [pathname]);
  useEffect(() => {
    if (!menuOpen) return;
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!nav.current?.contains(target) && !menuButton.current?.contains(target)) setMenuOpen(false);
    };
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') { setMenuOpen(false); menuButton.current?.focus(); } };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('pointerdown', onPointer); document.removeEventListener('keydown', onKey); };
  }, [menuOpen]);

  return (
    <header className="sw-nav">
      <div className="sw-nav-in">
        <PlainButton ref={menuButton} className="sw-icon-btn sw-menu-btn" aria-label={menuOpen ? 'Close menu' : 'Open menu'}
          aria-expanded={menuOpen} aria-controls="customer-nav" onClick={() => setMenuOpen((open) => !open)}>
          <Menu {...iconProps} />
        </PlainButton>
        <Link to="/customer" className="sw-brand" aria-label="SwiftDrop home"><img src={logo} alt="" />SwiftDrop</Link>
        <nav ref={nav} id="customer-nav" className={cn('sw-links', menuOpen && 'mobile')} aria-label="Customer Navigation">
          {NAV_ITEMS.map((item) => (
            <NavLink key={item.to} to={item.to} end={item.end}
              className={({ isActive }) => (isActive || item.alsoActive?.test(pathname) ? 'active' : undefined)}
              aria-current={item.alsoActive?.test(pathname) ? 'page' : undefined}>
              {item.label}
            </NavLink>
          ))}
        </nav>
        <div className="sw-nav-r">
          <TrackSearch />
          <PlainButton className="sw-icon-btn sw-theme-btn" onClick={toggleTheme} aria-label={`Switch to ${next} mode`} title={`Switch to ${next} mode`}>
            <Moon {...iconProps} className="sw-ic sw-moon" /><Sun {...iconProps} className="sw-ic sw-sun" />
          </PlainButton>
          <NotificationsMenu />
          <AccountMenu />
        </div>
      </div>
    </header>
  );
}

export default Header;
