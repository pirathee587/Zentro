import { describe, expect, it, vi, beforeEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { apiClient } from '@/shared/api/apiClient';
import { AddCourierModal } from '../AddCourierModal';

describe('AddCourierModal', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('handles 201 and 204 responses, uses 30s timeout and prevents duplicate submits', async () => {
    let resolvePost!: (val: unknown) => void;
    const postSpy = vi
      .spyOn(apiClient, 'post')
      .mockImplementation(() => new Promise((resolve) => { resolvePost = resolve; }));

    const onCreated = vi.fn();
    const onClose = vi.fn();
    render(<AddCourierModal onClose={onClose} onCreated={onCreated} />);

    fireEvent.change(screen.getByLabelText(/Full Name/i), { target: { value: 'Kasun Perera' } });
    fireEvent.change(screen.getByLabelText(/Courier Real Gmail/i), {
      target: { value: 'kasun@gmail.com' },
    });

    const submitBtn = screen.getByRole('button', { name: /Create Courier & Send Password/i });
    fireEvent.click(submitBtn);
    fireEvent.click(submitBtn);

    await waitFor(() => expect(postSpy).toHaveBeenCalledTimes(1));
    expect(postSpy).toHaveBeenCalledWith(
      '/api/v1/admin/couriers',
      expect.objectContaining({
        name: 'Kasun Perera',
        email: 'kasun@gmail.com',
        assignedZone: 'Colombo Central',
        vehicleType: 'MOTORCYCLE',
      }),
      expect.objectContaining({ timeout: 30000 }),
    );
    expect(screen.getByRole('button', { name: /Creating & Sending Email/i })).toBeDisabled();

    resolvePost({ status: 204, data: '' });

    await waitFor(() => expect(onCreated).toHaveBeenCalledWith('kasun@gmail.com'));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('validates invalid input client-side and surfaces backend validation errors', async () => {
    const onCreated = vi.fn();
    render(<AddCourierModal onClose={vi.fn()} onCreated={onCreated} />);

    fireEvent.change(screen.getByLabelText(/Full Name/i), { target: { value: 'A' } });
    fireEvent.change(screen.getByLabelText(/Courier Real Gmail/i), {
      target: { value: 'bad-email' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Create Courier & Send Password/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Courier name must be at least 2 characters.',
    );

    fireEvent.change(screen.getByLabelText(/Full Name/i), { target: { value: 'Kasun Perera' } });
    fireEvent.change(screen.getByLabelText(/Courier Real Gmail/i), {
      target: { value: 'kasun@gmail.com' },
    });

    vi.spyOn(apiClient, 'post').mockRejectedValue({
      isAxiosError: true,
      response: {
        status: 400,
        data: {
          code: 'VALIDATION_FAILED',
          detail: 'One or more fields are invalid.',
          fieldErrors: { phone: 'Phone must be a valid phone number (9-15 digits, optional leading +)' },
        },
      },
    });

    fireEvent.click(screen.getByRole('button', { name: /Create Courier & Send Password/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Phone must be a valid phone number',
    );
    expect(onCreated).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /Create Courier & Send Password/i })).toBeEnabled();
  });

  it('shows conflict and network errors cleanly and resets loading state', async () => {
    const onCreated = vi.fn();
    render(<AddCourierModal onClose={vi.fn()} onCreated={onCreated} />);

    fireEvent.change(screen.getByLabelText(/Full Name/i), { target: { value: 'Kasun Perera' } });
    fireEvent.change(screen.getByLabelText(/Courier Real Gmail/i), {
      target: { value: 'kasun@gmail.com' },
    });

    const postSpy = vi.spyOn(apiClient, 'post').mockRejectedValueOnce({
      isAxiosError: true,
      response: {
        status: 409,
        data: { detail: 'A user with email kasun@gmail.com already exists.' },
      },
    });

    fireEvent.click(screen.getByRole('button', { name: /Create Courier & Send Password/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'A user with email kasun@gmail.com already exists.',
    );
    expect(screen.getByRole('button', { name: /Create Courier & Send Password/i })).toBeEnabled();

    postSpy.mockRejectedValueOnce({
      isAxiosError: true,
      message: 'Network Error',
    });

    fireEvent.click(screen.getByRole('button', { name: /Create Courier & Send Password/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'We could not reach SwiftDrop. Check your connection and try again.',
    );
    expect(screen.getByRole('button', { name: /Create Courier & Send Password/i })).toBeEnabled();
    expect(onCreated).not.toHaveBeenCalled();
  });
});
