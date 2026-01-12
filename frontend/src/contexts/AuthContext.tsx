// frontend/src/contexts/AuthContext.tsx
import React, { createContext, useContext, useState, useEffect } from 'react';
import { api } from '../services/api';
import { socketService } from '../services/socket';

interface User {
  id: string;
  email: string;
  name: string;
  role: 'owner' | 'manager' | 'staff' | 'viewer';
  permissions: {
    canViewProducts: boolean;
    canEditProducts: boolean;
    canViewOrders: boolean;
    canEditOrders: boolean;
    canViewCustomers: boolean;
    canEditCustomers: boolean;
    canViewReports: boolean;
    canManageUsers: boolean;
    canManageSettings: boolean;
  };
  tenantId: string;
  tenantName: string;
  tenantSlug: string;
  tenantSettings: any;
}

interface AuthContextType {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (tenant: any, user: any) => Promise<void>;
  logout: () => void;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return context;
};

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const initAuth = async () => {
      const token = localStorage.getItem('accessToken');
      const userData = localStorage.getItem('user');

      if (token && userData) {
        try {
          const response = await api.getCurrentUser();
          setUser(response.user);
          
          // Initialize socket connection
          socketService.connect(token);
        } catch (error) {
          console.error('Failed to restore session:', error);
          localStorage.clear();
        }
      }
      setLoading(false);
    };

    initAuth();
  }, []);

  const login = async (email: string, password: string) => {
    try {
      const data = await api.login(email, password);
      
      localStorage.setItem('accessToken', data.tokens.access);
      localStorage.setItem('refreshToken', data.tokens.refresh);
      localStorage.setItem('user', JSON.stringify(data.user));
      localStorage.setItem('tenantSlug', data.user.tenantSlug);
      
      setUser(data.user);
      
      // Connect socket
      socketService.connect(data.tokens.access);
      
    } catch (error: any) {
      throw error.response?.data?.error || 'Login failed';
    }
  };

  const register = async (tenant: any, user: any) => {
    try {
      const data = await api.register(tenant, user);
      
      localStorage.setItem('accessToken', data.tokens.access);
      localStorage.setItem('refreshToken', data.tokens.refresh);
      localStorage.setItem('user', JSON.stringify(data.user));
      localStorage.setItem('tenantSlug', data.user.tenantSlug);
      
      setUser(data.user);
      
      // Connect socket
      socketService.connect(data.tokens.access);
      
    } catch (error: any) {
      throw error.response?.data?.error || 'Registration failed';
    }
  };

  const logout = () => {
    localStorage.removeItem('accessToken');
    localStorage.removeItem('refreshToken');
    localStorage.removeItem('user');
    localStorage.removeItem('tenantSlug');
    
    setUser(null);
    
    // Disconnect socket
    socketService.disconnect();
    
    window.location.href = '/login';
  };

  const refreshUser = async () => {
    try {
      const response = await api.getCurrentUser();
      setUser(response.user);
      localStorage.setItem('user', JSON.stringify(response.user));
    } catch (error) {
      console.error('Failed to refresh user:', error);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        login,
        register,
        logout,
        refreshUser
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};