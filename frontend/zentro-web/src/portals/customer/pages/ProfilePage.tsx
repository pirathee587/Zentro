import { useEffect, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { isAxiosError } from 'axios';
import { UserRound } from 'lucide-react';
import { useAuth } from '@/shared/auth/useAuth';
import { principalCacheScope } from '@/shared/api/queryKeys';
import * as customerApi from '../services/customerApi';
import { initials } from '../layout/accountActions';
import { normalizePhone } from './sendParcelForm';
import { useToast } from '../components/Toast';
import { Button, Card, ErrorState, Field, Input, Skeleton, describedBy, iconProps, EmptyState } from '../ui';

const NAME_MAX = 200;
const SL_PHONE = /^(\+94|0)\d{9}$/;

function validate(name: string, phone: string) {
  const errors: { name?: string; phone?: string } = {};
  if (!name.trim()) errors.name = 'Enter your name.';
  else if (name.trim().length > NAME_MAX) errors.name = `Name must be at most ${NAME_MAX} characters.`;
  if (phone.trim() && !SL_PHONE.test(normalizePhone(phone.trim()))) errors.phone = 'Enter a Sri Lankan number, e.g. 0771234567 or +94771234567.';
  return errors;
}

/**
 * Design "Account · My profile": name and phone (S1 PATCH /users/me); the email is read-only. Saved addresses
 * and notification settings have no backend and are hidden (brief §2).
 */
export function ProfilePage() {
  const { user, setUser, login } = useAuth();
  const scope = principalCacheScope(user?.id);
  const client = useQueryClient();
  const { showToast } = useToast();
  const profile = useQuery({ queryKey: ['customer-profile', scope], queryFn: ({ signal }) => customerApi.getProfile(signal), staleTime: 60000 });
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [errors, setErrors] = useState<{ name?: string; phone?: string }>({});
  const loaded = profile.data;
  useEffect(() => { if (loaded) { setName(loaded.name ?? ''); setPhone(loaded.phone ?? ''); } }, [loaded]);

  const save = useMutation({
    mutationFn: () => customerApi.updateProfile({ name: name.trim(), phone: phone.trim() }),
    onSuccess: (saved) => {
      client.setQueryData(['customer-profile', scope], saved);
      if (user) setUser({ ...user, name: saved.name });
      showToast({ title: 'Profile saved', type: 'success' });
    },
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const found = validate(name, phone);
    setErrors(found);
    const first = Object.keys(found)[0];
    if (first) { document.getElementById(first === 'name' ? 'profile-name' : 'profile-phone')?.focus(); return; }
    save.mutate();
  };

  const status = isAxiosError(profile.error) ? profile.error.response?.status : undefined;
  const saveStatus = isAxiosError(save.error) ? save.error.response?.status : undefined;
  const shownName = loaded?.name || user?.name || '';

  return (
    <div className="sw-page">
      <div className="sw-head"><div><p className="sw-crumb">Account</p><h1 className="sw-h1">My <em className="sw-serif">profile</em></h1></div></div>
      <div className="sw-grid">
        <Card className="sw-c7">
          {profile.isPending ? (
            <div className="sw-card-b" aria-busy="true"><Skeleton height={56} width={220} /><div style={{ marginTop: 18 }}><Skeleton height={200} width="100%" /></div></div>
          ) : status === 401 || status === 403 ? (
            <div role="alert"><EmptyState tone="err" icon={<UserRound {...iconProps} />} title="Your session has expired" description="Sign in again to see your profile."
              actions={<Button variant="dark" size="sm" onClick={() => void login('/customer/profile')}>Sign in again</Button>} /></div>
          ) : profile.isError ? (
            <ErrorState title="We couldn't load your profile" onRetry={() => void profile.refetch()} retrying={profile.isFetching} />
          ) : (
            <form className="sw-card-b" noValidate onSubmit={submit} aria-label="Your details">
              <div className="sw-person" style={{ marginBottom: 18 }}>
                <span className="sw-avatar sw-avatar-lg" aria-hidden="true">{initials(shownName) || 'C'}</span>
                <div><div className="sw-p-n">{shownName}</div><div className="sw-p-m">SwiftDrop customer</div></div>
              </div>
              {save.isError && (
                <div className="sw-alert" role="alert"><div>{saveStatus === 400 || saveStatus === 422 ? 'Check your details and try again.' : "We couldn't save your profile. Try again."}</div></div>
              )}
              <div className="sw-row2">
                <Field id="profile-name" label="Full name" error={errors.name}>
                  <Input id="profile-name" value={name} autoComplete="name" maxLength={NAME_MAX} invalid={!!errors.name} aria-describedby={describedBy('profile-name', errors.name)}
                    onChange={(event) => { setName(event.target.value); setErrors((previous) => ({ ...previous, name: undefined })); }} />
                </Field>
                <Field id="profile-phone" label="Phone" error={errors.phone}>
                  <Input id="profile-phone" type="tel" inputMode="tel" value={phone} autoComplete="tel" placeholder="077 123 4567" invalid={!!errors.phone}
                    aria-describedby={describedBy('profile-phone', errors.phone)}
                    onChange={(event) => { setPhone(event.target.value); setErrors((previous) => ({ ...previous, phone: undefined })); }} />
                </Field>
              </div>
              <Field id="profile-email" label="Email" hint="Email is managed by your sign-in account.">
                <Input id="profile-email" value={loaded?.email ?? user?.email ?? ''} disabled aria-describedby="profile-email-hint" />
              </Field>
              <Button variant="dark" type="submit" disabled={save.isPending} aria-busy={save.isPending || undefined}>{save.isPending ? 'Saving…' : 'Save changes'}</Button>
            </form>
          )}
        </Card>
      </div>
    </div>
  );
}
