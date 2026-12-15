import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api, setUnauthorizedHandler } from './api';
import type { Role, User } from './types';

interface AuthState {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}
const AuthContext = createContext<AuthState>(null as unknown as AuthState);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const qc = useQueryClient();

  useEffect(() => {
    setUnauthorizedHandler(() => setUser(null));
    api<{ user: User }>('/auth/me')
      .then((r) => setUser(r.user))
      .catch(() => setUser(null))
      .finally(() => setLoading(false));
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const r = await api<{ user: User }>('/auth/login', { method: 'POST', body: { email, password } });
    qc.clear();
    setUser(r.user);
  }, [qc]);

  const logout = useCallback(async () => {
    await api('/auth/logout', { method: 'POST' });
    qc.clear();
    setUser(null);
  }, [qc]);

  return <AuthContext.Provider value={{ user, loading, login, logout }}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);

// Mirrors the server's role checks so people only see actions they can take.
// The server enforces these independently.
const PERMS = {
  registerPatient: ['ADMIN', 'RECEPTION'],
  bookAppointment: ['ADMIN', 'RECEPTION'],
  changeAppointment: ['ADMIN', 'RECEPTION', 'DOCTOR'],
  consult: ['ADMIN', 'DOCTOR'],
  admit: ['ADMIN', 'RECEPTION', 'NURSE'],
  bill: ['ADMIN', 'BILLING', 'RECEPTION'],
  discharge: ['ADMIN', 'DOCTOR', 'RECEPTION'],
  override: ['ADMIN'],
  bedStatus: ['ADMIN', 'NURSE', 'RECEPTION'],
  admin: ['ADMIN'],
} satisfies Record<string, Role[]>;
export type Permission = keyof typeof PERMS;

export function useCan() {
  const { user } = useAuth();
  return (p: Permission) => !!user && (PERMS[p] as Role[]).includes(user.role);
}
