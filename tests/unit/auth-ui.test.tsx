import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import ProtectedRoute from '@/components/ProtectedRoute';
import Auth from '@/pages/Auth';
import { LangProvider } from '@/lib/i18n';
import * as authMod from '@/lib/auth';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function makeAuth(overrides: Partial<ReturnType<typeof authMod.useAuth>> = {}): ReturnType<typeof authMod.useAuth> {
  return {
    user: null,
    profile: null,
    loading: false,
    configured: true,
    recoveryMode: false,
    authNotice: null,
    authError: null,
    signIn: vi.fn(async () => null),
    signUp: vi.fn(async () => ({ error: null, needsConfirmation: true })),
    resendConfirmation: vi.fn(async () => null),
    requestPasswordReset: vi.fn(async () => null),
    updatePassword: vi.fn(async () => null),
    updateProfile: vi.fn(async () => null),
    signOut: vi.fn(async () => {}),
    clearAuthMessages: vi.fn(),
    ...overrides,
  };
}

describe('ProtectedRoute role-based authorization', () => {
  it('shows loading spinner while session/profile is resolving', () => {
    vi.spyOn(authMod, 'useAuth').mockReturnValue(makeAuth({ loading: true }));
    render(
      <LangProvider>
        <MemoryRouter initialEntries={['/app/script']}>
          <ProtectedRoute><div>Secret Rx</div></ProtectedRoute>
        </MemoryRouter>
      </LangProvider>,
    );
    expect(screen.getByRole('status')).toBeTruthy();
    expect(screen.queryByText('Secret Rx')).toBeNull();
  });

  it('enforces user vs pharmacy vs admin role matrix', () => {
    const u = { id: 'u1', email: 'u@test.tld' };
    // 1. 'user' role blocked from pharmacy & admin
    vi.spyOn(authMod, 'useAuth').mockReturnValue(makeAuth({ user: u, profile: { id: 'u1', full_name: 'User One', role: 'user' } }));
    const { unmount } = render(
      <LangProvider>
        <MemoryRouter initialEntries={['/app/pharmacy']}>
          <ProtectedRoute roles={['pharmacy', 'admin']}><div>Pharmacy Panel</div></ProtectedRoute>
        </MemoryRouter>
      </LangProvider>,
    );
    expect(screen.getByText('Access restricted')).toBeTruthy();
    expect(screen.queryByText('Pharmacy Panel')).toBeNull();
    unmount();

    // 2. 'pharmacy' role allowed on pharmacy, blocked on admin
    vi.spyOn(authMod, 'useAuth').mockReturnValue(makeAuth({ user: u, profile: { id: 'u1', full_name: 'Pharma', role: 'pharmacy' } }));
    const r2 = render(
      <LangProvider>
        <MemoryRouter>
          <ProtectedRoute roles={['pharmacy', 'admin']}><div>Pharmacy Panel</div></ProtectedRoute>
          <ProtectedRoute roles={['admin']}><div>Admin Panel</div></ProtectedRoute>
        </MemoryRouter>
      </LangProvider>,
    );
    expect(screen.getByText('Pharmacy Panel')).toBeTruthy();
    expect(screen.queryByText('Admin Panel')).toBeNull();
    r2.unmount();

    // 3. 'admin' role allowed on both pharmacy and admin
    vi.spyOn(authMod, 'useAuth').mockReturnValue(makeAuth({ user: u, profile: { id: 'u1', full_name: 'Admin', role: 'admin' } }));
    render(
      <LangProvider>
        <MemoryRouter>
          <ProtectedRoute roles={['pharmacy', 'admin']}><div>Pharmacy Panel</div></ProtectedRoute>
          <ProtectedRoute roles={['admin']}><div>Admin Panel</div></ProtectedRoute>
        </MemoryRouter>
      </LangProvider>,
    );
    expect(screen.getByText('Pharmacy Panel')).toBeTruthy();
    expect(screen.getByText('Admin Panel')).toBeTruthy();
  });
});

describe('Auth email confirmation, resend, forgot password, and recovery update flows', () => {
  it('displays email confirmation screen on signup and triggers resendConfirmation', async () => {
    const signUp = vi.fn(async () => ({ error: null, needsConfirmation: true }));
    const resendConfirmation = vi.fn(async () => null);
    vi.spyOn(authMod, 'useAuth').mockReturnValue(makeAuth({ signUp, resendConfirmation }));

    render(
      <LangProvider>
        <MemoryRouter initialEntries={['/auth?mode=up']}>
          <Auth />
        </MemoryRouter>
      </LangProvider>,
    );

    fireEvent.change(screen.getByLabelText('Full name'), { target: { value: 'Rafeul User' } });
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'rafeul@domain.tld' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'strongpass123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign up' }));

    await waitFor(() => expect(signUp).toHaveBeenCalledWith('rafeul@domain.tld', 'strongpass123', 'Rafeul User', 'user'));
    expect(screen.getByText(/click the confirmation link/i)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Resend confirmation email' }));
    await waitFor(() => expect(resendConfirmation).toHaveBeenCalledWith('rafeul@domain.tld'));
    expect(screen.getByText(/A new confirmation email has been sent/i)).toBeTruthy();
  });

  it('sends password reset link and validates recovery password update', async () => {
    const requestPasswordReset = vi.fn(async () => null);
    const updatePassword = vi.fn(async () => null);
    const spy = vi.spyOn(authMod, 'useAuth').mockReturnValue(makeAuth({ requestPasswordReset }));

    const { unmount } = render(
      <LangProvider>
        <MemoryRouter initialEntries={['/auth?mode=forgot']}>
          <Auth />
        </MemoryRouter>
      </LangProvider>,
    );

    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'user@domain.tld' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send reset link' }));
    await waitFor(() => expect(requestPasswordReset).toHaveBeenCalledWith('user@domain.tld'));
    expect(screen.getByText(/password reset link has been sent/i)).toBeTruthy();
    unmount();

    // Recovery session authorized -> test mismatch then valid password update
    spy.mockReturnValue(makeAuth({ user: { id: 'u1', email: 'user@domain.tld' }, recoveryMode: true, updatePassword }));
    render(
      <LangProvider>
        <MemoryRouter initialEntries={['/auth?mode=reset']}>
          <Routes>
            <Route path="/auth" element={<Auth />} />
            <Route path="/app" element={<div>App Home</div>} />
          </Routes>
        </MemoryRouter>
      </LangProvider>,
    );

    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'newpassword123' } });
    fireEvent.change(screen.getByLabelText('Confirm new password'), { target: { value: 'different123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Update password' }));
    expect(screen.getByText('Passwords do not match.')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Confirm new password'), { target: { value: 'newpassword123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Update password' }));
    await waitFor(() => expect(updatePassword).toHaveBeenCalledWith('newpassword123'));
    expect(screen.getByText('Your password has been updated.')).toBeTruthy();
  });

  it('blocks open-redirect URLs in ?next= parameter upon login', () => {
    vi.spyOn(authMod, 'useAuth').mockReturnValue(
      makeAuth({ user: { id: 'u1', email: 'u@test.tld' }, profile: { id: 'u1', full_name: 'U', role: 'user' } }),
    );
    render(
      <LangProvider>
        <MemoryRouter initialEntries={['/auth?next=//evil.example.com']}>
          <Routes>
            <Route path="/auth" element={<Auth />} />
            <Route path="/app" element={<div>Safe App Home</div>} />
          </Routes>
        </MemoryRouter>
      </LangProvider>,
    );
    expect(screen.getByText('Safe App Home')).toBeTruthy();
  });
});
