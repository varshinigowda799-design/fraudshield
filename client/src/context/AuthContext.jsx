import { createContext, useContext, useState, useEffect, useCallback } from 'react';
import axiosClient from '../api/axiosClient';

const AuthContext = createContext(null);

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(() => {
    try {
      const saved = localStorage.getItem('fraudshield_user');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });
  const [token, setToken] = useState(() => localStorage.getItem('fraudshield_token'));
  const [loading, setLoading] = useState(Boolean(localStorage.getItem('fraudshield_token')));

  const refreshProfile = useCallback(async () => {
    if (!localStorage.getItem('fraudshield_token')) {
      setLoading(false);
      return;
    }
    try {
      const res = await axiosClient.get('/auth/me');
      setUser(res.data.user);
      localStorage.setItem('fraudshield_user', JSON.stringify(res.data.user));
    } catch {
      localStorage.removeItem('fraudshield_token');
      localStorage.removeItem('fraudshield_user');
      setToken(null);
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshProfile();
  }, [refreshProfile]);

  const login = async (email, password) => {
    const res = await axiosClient.post('/auth/login', { email, password });
    const { token: jwt, user: userData } = res.data;
    localStorage.setItem('fraudshield_token', jwt);
    localStorage.setItem('fraudshield_user', JSON.stringify(userData));
    setToken(jwt);
    setUser(userData);
    return userData;
  };

  const register = async (payload) => {
    const res = await axiosClient.post('/auth/register', payload);
    const { token: jwt, user: userData } = res.data;
    localStorage.setItem('fraudshield_token', jwt);
    localStorage.setItem('fraudshield_user', JSON.stringify(userData));
    setToken(jwt);
    setUser(userData);
    return userData;
  };

  const logout = () => {
    if (localStorage.getItem('fraudshield_token')) {
      axiosClient.post('/auth/logout').catch(() => {});
    }
    localStorage.removeItem('fraudshield_token');
    localStorage.removeItem('fraudshield_user');
    setToken(null);
    setUser(null);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        loading,
        isAuthenticated: Boolean(token && user),
        isAdmin: user?.role === 'admin',
        isAnalyst: user?.role === 'analyst',
        login,
        register,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
};
