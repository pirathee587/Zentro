import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search } from 'lucide-react';
import { Input as BaseInput } from '@/shared/ui';
import { iconProps } from '../ui';

const INPUT_ID = 'customer-track-search';
const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

/** Design `.cmd`: "Track a parcel…" with ⌘K / Ctrl+K, opening /customer/track/:ref. */
export function TrackSearch() {
  const [value, setValue] = useState('');
  const navigate = useNavigate();

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        document.getElementById(INPUT_ID)?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const ref = value.trim().toUpperCase();
    if (!ref) return;
    navigate(`/customer/track/${encodeURIComponent(ref)}`);
    setValue('');
  };

  return (
    <form className="sw-cmd" role="search" aria-label="Track a parcel" onSubmit={submit}
      onClick={() => document.getElementById(INPUT_ID)?.focus()}>
      <Search {...iconProps} />
      <BaseInput id={INPUT_ID} className="sw-cmd-input" value={value} onChange={(event) => setValue(event.target.value)}
        placeholder="Track a parcel…" aria-label="Track a parcel" autoComplete="off" spellCheck={false}
        aria-keyshortcuts={isMac ? 'Meta+K' : 'Control+K'} />
      <kbd aria-hidden="true">{isMac ? '⌘K' : 'Ctrl K'}</kbd>
    </form>
  );
}
