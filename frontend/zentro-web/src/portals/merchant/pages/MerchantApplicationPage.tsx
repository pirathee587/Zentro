import { useEffect, useState, type FormEvent } from 'react';
import axios from 'axios';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '@/shared/auth/useAuth';
import { friendlyApiError } from '@/shared/api/apiClient';
import { Button, EmptyState, ErrorState, Input, Spinner } from '@/shared/ui';
import {
  createMerchantApplication,
  type CreateMerchantApplicationRequest,
} from '../api/merchantApi';
import { merchantQueryKeys, useMerchantApplicationQuery } from '../hooks/useMerchantQueries';

function responseStatus(error: unknown): number | undefined {
  if (axios.isAxiosError(error)) return error.response?.status;
  if (typeof error !== 'object' || error === null || !('response' in error)) return undefined;
  const response = error.response;
  if (typeof response !== 'object' || response === null || !('status' in response)) return undefined;
  return typeof response.status === 'number' ? response.status : undefined;
}

export function MerchantApplicationPage() {
  const { user, refreshAccessToken } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const application = useMerchantApplicationQuery();
  const [form, setForm] = useState({ businessName: '', businessRegNo: '', contactPhone: '' });
  const [formError, setFormError] = useState('');
  const [forcedPending, setForcedPending] = useState(false);
  const [attemptedRoleRefresh, setAttemptedRoleRefresh] = useState(false);
  const [isReapplying, setIsReapplying] = useState(false);
  const auth = { accessToken: user?.accessToken, refreshAccessToken };

  const createApplication = useMutation({
    mutationFn: (request: CreateMerchantApplicationRequest) => createMerchantApplication(auth, request),
    onSuccess: async (result) => {
      setForcedPending(false);
      queryClient.setQueryData(merchantQueryKeys.application(user?.id), result);
      await queryClient.invalidateQueries({ queryKey: ['current-user', user?.id] });
      navigate('/merchant/status', { replace: true });
    },
  });

  const status = forcedPending ? 'PENDING' : application.data?.status;
  const isNotFound = responseStatus(application.error) === 404;

  useEffect(() => {
    if (application.data && location.pathname !== '/merchant/status') {
      navigate('/merchant/status', { replace: true });
    }
  }, [application.data, location.pathname, navigate]);

  useEffect(() => {
    if (status === 'APPROVED') {
      if (user?.roles.includes('MERCHANT')) {
        navigate('/merchant/dashboard', { replace: true });
      } else if (!attemptedRoleRefresh && refreshAccessToken) {
        setAttemptedRoleRefresh(true);
        void refreshAccessToken(true).then(() =>
          queryClient.invalidateQueries({ queryKey: ['current-user', user?.id] }),
        );
      }
    }
  }, [status, user?.roles, user?.id, attemptedRoleRefresh, refreshAccessToken, navigate, queryClient]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const contactPhone = form.contactPhone.replace(/[\s()-]/g, '');
    if (!/^\+?[0-9]{9,15}$/.test(contactPhone)) {
      setFormError('Enter a phone number with 9 to 15 digits.');
      return;
    }

    setFormError('');
    createApplication.mutate({
      businessName: form.businessName.trim(),
      businessRegNo: form.businessRegNo.trim(),
      contactPhone,
    }, {
      onError: async (error) => {
        if (responseStatus(error) === 409) {
          setForcedPending(true);
          await queryClient.invalidateQueries({ queryKey: merchantQueryKeys.application(user?.id) });
          navigate('/merchant/status', { replace: true });
        }
      },
    });
  }

  if (application.isLoading) {
    return <section className="auth-card merchant-application-card"><Spinner /><p>Checking your business status...</p></section>;
  }

  if (application.isError && !isNotFound) {
    return <section className="auth-card merchant-application-card"><ErrorState message={friendlyApiError(application.error, 'We could not load your business status. Please try again.')} /></section>;
  }

  if (status === 'APPROVED') {
    return <section className="auth-card merchant-application-card">
      <h1>Your business is approved.</h1>
      <p>Your merchant profile is approved. Continue to your merchant dashboard or sign in again to refresh your access token.</p>
      <Button
        className="auth-submit"
        onClick={async () => {
          if (refreshAccessToken) {
            await refreshAccessToken(true);
            await queryClient.invalidateQueries({ queryKey: ['current-user', user?.id] });
          }
          if (user?.roles.includes('MERCHANT')) {
            navigate('/merchant/dashboard', { replace: true });
          } else {
            navigate('/login', { state: { from: '/merchant/dashboard', mode: 'merchant' } });
          }
        }}
      >
        Open merchant dashboard
      </Button>
      <EmptyState message="Merchant access requires the MERCHANT role." />
    </section>;
  }

  if (status === 'PENDING') {
    const businessName = application.data?.businessName || form.businessName;
    const businessRegNo = application.data?.businessRegNo || form.businessRegNo;
    const contactPhone = application.data?.contactPhone || form.contactPhone;

    return (
      <section className="auth-card merchant-application-card" aria-labelledby="status-heading">
        <span className="eyebrow">APPLICATION STATUS</span>
        <h1 id="status-heading">Your application is <em>PENDING.</em></h1>
        <p>Your business profile is pending review. We'll update this page when a decision is made.</p>

        {/* Real Backend Status Progress Indicator */}
        <div className="merchant-status-stepper">
          <div className="merchant-status-step-header">
            <span className="merchant-status-pulse-dot" aria-hidden="true" />
            <strong>Step 2 of 3: Dispatcher Review in Progress</strong>
          </div>

          <div className="merchant-status-steps-list">
            <div className="merchant-status-step-done">
              <span>✓</span>
              <span>1. Registration details submitted</span>
            </div>
            <div className="merchant-status-step-current">
              <span>●</span>
              <span>2. Operations verification &amp; approval</span>
            </div>
            <div className="merchant-status-step-pending">
              <span>○</span>
              <span>3. Dashboard &amp; API credentials activation</span>
            </div>
          </div>
        </div>

        {/* Submitted Business Details (if available) */}
        {businessName && (
          <div className="merchant-status-details-card">
            <div className="merchant-status-details-row">
              <span className="merchant-status-details-label">Business name</span>
              <strong className="merchant-status-details-value">{businessName}</strong>
            </div>
            {businessRegNo && (
              <div className="merchant-status-details-row">
                <span className="merchant-status-details-label">Registration No</span>
                <strong className="merchant-status-details-value">{businessRegNo}</strong>
              </div>
            )}
            {contactPhone && (
              <div className="merchant-status-details-row">
                <span className="merchant-status-details-label">Contact Phone</span>
                <strong className="merchant-status-details-value">{contactPhone}</strong>
              </div>
            )}
          </div>
        )}

        <div className="merchant-status-actions">
          <Button
            variant="secondary"
            onClick={() => {
              setForcedPending(false);
              void application.refetch();
            }}
          >
            Refresh status
          </Button>
          <small className="merchant-status-hint">
            Decisions take effect immediately once approved by dispatch operations.
          </small>
        </div>
      </section>
    );
  }

  if (status === 'SUSPENDED') {
    return <section className="auth-card merchant-application-card">
      <span className="eyebrow">ACCOUNT STATUS</span>
      <h1>Your merchant account is suspended.</h1>
      <p>{application.data?.suspensionReason || application.data?.rejectionReason || 'Your merchant account has been suspended by a dispatcher.'}</p>
      <EmptyState message="Please contact a dispatcher to reinstate your merchant access." />
    </section>;
  }

  if (status === 'REJECTED' && !isReapplying) {
    return <section className="auth-card merchant-application-card">
      <span className="eyebrow">APPLICATION STATUS</span>
      <h1>A little more information, please.</h1>
      <p>{application.data?.rejectionReason || 'Your application was not approved. Please contact our team for next steps.'}</p>
      <div style={{ display: 'flex', gap: '12px', marginTop: '16px', marginBottom: '16px' }}>
        <Button variant="secondary" onClick={() => setIsReapplying(true)}>Update details &amp; Re-apply</Button>
      </div>
      <EmptyState message="Only a dispatcher can approve merchant access." />
    </section>;
  }

  return <form className="auth-card merchant-application-card" onSubmit={submit}>
    <span className="eyebrow">BUSINESS REGISTRATION</span>
    <h1>Let's get<br /><em>good things moving.</em></h1>
    <label>Business name<Input required maxLength={140} value={form.businessName} onChange={(event) => setForm({ ...form, businessName: event.target.value })} /></label>
    <label>Business registration number<Input maxLength={80} value={form.businessRegNo} onChange={(event) => setForm({ ...form, businessRegNo: event.target.value })} /></label>
    <label htmlFor="contact-phone">Contact phone</label>
    <Input id="contact-phone" required type="tel" aria-describedby="contact-phone-help" value={form.contactPhone} onChange={(event) => setForm({ ...form, contactPhone: event.target.value })} />
    <small id="contact-phone-help">Use 9 to 15 digits, with an optional + prefix.</small>
    {formError && <ErrorState message={formError} />}
    {createApplication.isError && responseStatus(createApplication.error) !== 409 && <ErrorState message={friendlyApiError(createApplication.error, 'We could not submit your business details. Please try again.')} />}
    <Button className="auth-submit" disabled={createApplication.isPending}>{createApplication.isPending ? <Spinner label="Submitting business details" /> : 'Submit for review'}</Button>
  </form>;
}
