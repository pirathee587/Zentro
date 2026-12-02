import { useState, useRef, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import axios from 'axios';
import { X } from 'lucide-react';
import { useDialogFocus } from '@/shared/ui/useDialogFocus';
import { friendlyApiError } from '@/shared/api/apiClient';
import { createCourier } from '../api/adminApi';

export interface AddCourierModalProps {
  onClose: () => void;
  onCreated: (email: string) => void | Promise<void>;
}

function extractCreateCourierError(err: unknown): string {
  if (!axios.isAxiosError(err)) {
    return 'Failed to create courier. Please check details and try again.';
  }
  const status = err.response?.status;
  const data = err.response?.data as
    | { detail?: string; message?: string; fieldErrors?: Record<string, string> }
    | undefined;
  if (status === 409) {
    return (
      (typeof data?.detail === 'string' && data.detail.trim()) ||
      (typeof data?.message === 'string' && data.message.trim()) ||
      'A user or courier with this email address already exists in the system.'
    );
  }
  if (data?.fieldErrors && typeof data.fieldErrors === 'object') {
    const fieldMsgs = Object.values(data.fieldErrors).filter(
      (value): value is string => typeof value === 'string' && value.trim().length > 0,
    );
    if (fieldMsgs.length > 0) {
      return fieldMsgs.join(' ');
    }
  }
  if (status === 400 || status === 422) {
    return (
      (typeof data?.detail === 'string' && data.detail.trim()) ||
      (typeof data?.message === 'string' && data.message.trim()) ||
      'Please check the courier details and try again.'
    );
  }
  return friendlyApiError(
    err,
    (typeof data?.detail === 'string' && data.detail.trim()) ||
      (typeof data?.message === 'string' && data.message.trim()) ||
      'Failed to create courier. Please check details and try again.',
  );
}

export function AddCourierModal({ onClose, onCreated }: AddCourierModalProps) {
  const dialog = useRef<HTMLDivElement>(null);
  const submittingRef = useRef(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [assignedZone, setAssignedZone] = useState('Colombo Central');
  const [vehicleType, setVehicleType] = useState('MOTORCYCLE');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useDialogFocus(dialog, () => {
    if (!loading && !submittingRef.current) onClose();
  });

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submittingRef.current || loading) return;

    setError('');
    const trimmedName = name.trim();
    const trimmedEmail = email.trim();
    const trimmedPhone = phone.trim();

    if (trimmedName.length < 2) {
      setError('Courier name must be at least 2 characters.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError('Please enter a valid email address.');
      return;
    }
    if (trimmedPhone && !/^\+?[0-9]{9,15}$/.test(trimmedPhone)) {
      setError('Phone must be a valid phone number (9-15 digits, optional leading +).');
      return;
    }

    submittingRef.current = true;
    setLoading(true);
    let createdEmail = trimmedEmail.toLowerCase();
    try {
      const created = await createCourier({
        name: trimmedName,
        email: createdEmail,
        phone: trimmedPhone || undefined,
        assignedZone,
        vehicleType,
      });
      if (created?.email) {
        createdEmail = created.email;
      }
    } catch (err) {
      setError(extractCreateCourierError(err));
      submittingRef.current = false;
      setLoading(false);
      return;
    }

    submittingRef.current = false;
    setLoading(false);
    void onCreated(createdEmail);
  };

  return createPortal(
    <div
      className="user-edit-backdrop"
      data-testid="add-courier-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget && !loading) onClose();
      }}
    >
      <div
        role="dialog"
        ref={dialog}
        tabIndex={-1}
        aria-modal="true"
        aria-label="Add New Courier"
        className="staff-edit-panel user-edit-dialog"
        style={{ maxWidth: '520px' }}
      >
        <div className="staff-edit-panel-header">
          <div>
            <span className="staff-eyebrow">COURIER ONBOARDING</span>
            <h2>Add New Courier</h2>
            <small>Create courier account with real Gmail. A temporary password will be sent via email.</small>
          </div>
          <button type="button" aria-label="Close" className="staff-close-btn" disabled={loading} onClick={onClose}>
            <X size={20} aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="staff-edit-panel-body">
          <div className="staff-field">
            <label htmlFor="courier-name">Full Name *</label>
            <input
              id="courier-name"
              type="text"
              required
              value={name}
              placeholder="e.g. Priyantha Silva"
              onChange={(e) => setName(e.target.value)}
            />
          </div>

          <div className="staff-field">
            <label htmlFor="courier-email">Courier Real Gmail *</label>
            <input
              id="courier-email"
              type="email"
              required
              value={email}
              placeholder="courier@gmail.com"
              onChange={(e) => setEmail(e.target.value)}
            />
            <small style={{ color: 'var(--muted)', marginTop: '4px', display: 'block', fontSize: '12px' }}>
              A temporary password will be emailed to this address. On first sign-in, Keycloak will mandate choosing their own password.
            </small>
          </div>

          <div className="staff-field">
            <label htmlFor="courier-phone">Phone Number</label>
            <input
              id="courier-phone"
              type="tel"
              value={phone}
              placeholder="07XXXXXXXX or +947XXXXXXXX"
              onChange={(e) => setPhone(e.target.value)}
            />
          </div>

          <div className="staff-field">
            <label htmlFor="courier-zone">Assigned Delivery Zone</label>
            <select id="courier-zone" value={assignedZone} onChange={(e) => setAssignedZone(e.target.value)}>
              <option value="Colombo Central">Colombo Central</option>
              <option value="Colombo North">Colombo North</option>
              <option value="Colombo South">Colombo South</option>
              <option value="Dehiwala-Mount Lavinia">Dehiwala-Mount Lavinia</option>
              <option value="Moratuwa">Moratuwa</option>
              <option value="Kaduwela">Kaduwela</option>
              <option value="Gampaha">Gampaha</option>
              <option value="Negombo">Negombo</option>
              <option value="Kandy">Kandy</option>
              <option value="Galle">Galle</option>
              <option value="Jaffna">Jaffna</option>
              <option value="Kurunegala">Kurunegala</option>
            </select>
          </div>

          <div className="staff-field">
            <label htmlFor="courier-vehicle">Vehicle Type</label>
            <select id="courier-vehicle" value={vehicleType} onChange={(e) => setVehicleType(e.target.value)}>
              <option value="MOTORCYCLE">Motorcycle</option>
              <option value="VAN">Van</option>
              <option value="CAR">Car</option>
              <option value="BICYCLE">Bicycle</option>
              <option value="TRUCK">Truck</option>
            </select>
          </div>

          {error && <div className="staff-error" role="alert" style={{ marginBottom: '12px' }}>{error}</div>}

          <div className="staff-edit-panel-footer" style={{ marginTop: '16px' }}>
            <button type="button" className="staff-review-button" disabled={loading} onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="staff-review-button is-approve" disabled={loading} style={{ flex: 1 }}>
              {loading ? 'Creating & Sending Email...' : 'Create Courier & Send Password'}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}
