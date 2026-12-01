import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { User, UserRole, ModulePermissionKey, ModulePermissions, DEFAULT_STAFF_PERMISSIONS } from '../types';
import { authApi, GoogleAuthOptions } from '../api';

interface AuthContextType {
  user: User | null;
  token: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  hasPermission: (perm: ModulePermissionKey) => boolean;
  login: (username: string, password: string, captchaToken: string, captchaCode: string, shopAccountId?: string) => Promise<void>;
  loginWithGoogle: (credential: string, options?: GoogleAuthOptions | string) => Promise<any>;
  register: (payload: any) => Promise<any>;
  activateSubscription: (payload: any) => Promise<any>;
  logout: () => void;
}

function resolveUserPermissions(role: UserRole, raw?: Partial<ModulePermissions> | null): ModulePermissions {
  if (role === 'owner') {
    return Object.keys(DEFAULT_STAFF_PERMISSIONS).reduce((acc, k) => {
      acc[k as ModulePermissionKey] = true;
      return acc;
    }, {} as ModulePermissions);
  }
  const merged: ModulePermissions = { ...DEFAULT_STAFF_PERMISSIONS };
  if (raw) {
    for (const key of Object.keys(DEFAULT_STAFF_PERMISSIONS) as ModulePermissionKey[]) {
      if (typeof raw[key] === 'boolean') {
        merged[key] = raw[key] as boolean;
      }
    }
  }
  if (merged.inventory_manage || merged.inventory_refill) {
    merged.inventory_view = true;
  }
  return merged;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const initAuth = async () => {
      // Clean up legacy tokens and user cache from localStorage to prevent exposure or poisoning
      localStorage.removeItem('token');
      localStorage.removeItem('user');

      const hasSessionHint =
        typeof document !== 'undefined' &&
        document.cookie.split(';').some((c) => c.trim().startsWith('nb_auth_hint=1'));
      const pathname = typeof window !== 'undefined' ? window.location.pathname : '/';
      const isPublicAuthOptionalRoute =
        pathname === '/' || pathname === '/login' || pathname === '/register';

      if (isPublicAuthOptionalRoute && !hasSessionHint) {
        setUser(null);
        setIsLoading(false);
        return;
      }

      try {
        const sessionRes = await authApi.session();
        if (sessionRes?.authenticated && sessionRes.user) {
          const res = sessionRes.user;
          const role: UserRole = res.role === 'OWNER' ? 'owner' : 'operator';
          const userData: User = {
            id: res.id,
            username: res.username,
            full_name: res.name || (role === 'owner' ? 'Shop Owner' : 'Billing Operator'),
            role,
            email: res.email || undefined,
            phone: res.phone || undefined,
            subscription_status: res.subscription_status || 'PENDING',
            is_active: res.is_active ?? true,
            module_permissions: resolveUserPermissions(role, res.module_permissions),
          };
          setUser(userData);
        } else {
          localStorage.removeItem('shop_settings');
          setUser(null);
        }
      } catch {
        // Fallback or unauthenticated session
        localStorage.removeItem('shop_settings');
        setUser(null);
      } finally {
        setIsLoading(false);
      }
    };
    void initAuth();
  }, []);

  useEffect(() => {
    const handleUnauthorized = () => {
      localStorage.removeItem('token');
      localStorage.removeItem('user');
      localStorage.removeItem('shop_settings');
      setUser(null);
      setToken(null);
    };
    window.addEventListener('nockbill:unauthorized', handleUnauthorized);
    return () => window.removeEventListener('nockbill:unauthorized', handleUnauthorized);
  }, []);

  const login = async (
    username: string,
    password: string,
    captchaToken: string,
    captchaCode: string,
    shopAccountId?: string,
  ) => {
    localStorage.removeItem('shop_settings');
    const data = await authApi.login({
      username,
      password,
      captcha_token: captchaToken,
      captcha_code: captchaCode,
      shop_account_id: shopAccountId?.trim() || undefined,
    });
    // Remove token from localStorage: browser automatically stores and sends HttpOnly cookie
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    setToken(null);

    const role: UserRole = data.role === 'OWNER' ? 'owner' : 'operator';
    const userInfo: User = {
      id: data.user_id || 0,
      username: data.username,
      full_name: data.name || (role === 'owner' ? 'Shop Owner' : 'Billing Operator'),
      role,
      subscription_status: data.subscription_status || 'PENDING',
      is_active: true,
      module_permissions: resolveUserPermissions(role, (data as any).module_permissions),
    };
    setUser(userInfo);
  };

  const loginWithGoogle = async (
    credential: string, 
    options?: GoogleAuthOptions | string
  ) => {
    localStorage.removeItem('shop_settings');
    const data = await authApi.loginWithGoogle(credential, options);
    // Remove token from localStorage: browser automatically stores and sends HttpOnly cookie
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    setToken(null);

    const gRole: UserRole = data.role === 'OWNER' ? 'owner' : 'operator';
    const userInfo: User = {
      id: data.user_id || 1,
      username: data.username,
      full_name: data.name || data.username,
      role: gRole,
      subscription_status: data.subscription_status || 'ACTIVE',
      is_active: true,
      module_permissions: resolveUserPermissions(gRole, (data as any).module_permissions),
    };
    setUser(userInfo);
    return data;
  };

  const register = async (payload: any) => {
    localStorage.removeItem('shop_settings');
    const data = await authApi.register(payload);
    // Remove token from localStorage: browser automatically stores and sends HttpOnly cookie
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    setToken(null);

    const userInfo: User = {
      id: data.user_id,
      username: data.username,
      full_name: data.name,
      role: 'owner',
      subscription_status: data.subscription_status || 'PENDING',
      is_active: true,
      module_permissions: resolveUserPermissions('owner'),
    };
    setUser(userInfo);
    return data;
  };

  const activateSubscription = async (payload: any) => {
    const res = await authApi.activateSubscription(payload);
    if (user) {
      const updatedUser: User = {
        ...user,
        subscription_status: 'ACTIVE'
      };
      setUser(updatedUser);
    }
    return res;
  };

  const logout = () => {
    void authApi.logout().catch(() => {});
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    localStorage.removeItem('shop_settings');
    setUser(null);
    setToken(null);
  };

  const hasPermission = useCallback(
    (perm: ModulePermissionKey): boolean => {
      if (!user) return false;
      if (user.role === 'owner') return true;
      const resolved = resolveUserPermissions(user.role, user.module_permissions);
      return Boolean(resolved[perm]);
    },
    [user]
  );

  return (
    <AuthContext.Provider value={{ user, token, isAuthenticated: !!user, isLoading, hasPermission, login, loginWithGoogle, register, activateSubscription, logout }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within an AuthProvider');
  return context;
};
