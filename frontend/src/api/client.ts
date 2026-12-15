import axios from 'axios';

const resolveBaseUrl = (): string => {
  const envUrl = import.meta.env.VITE_API_URL as string | undefined;
  if (envUrl && envUrl !== '/api') {
    return envUrl;
  }
  if (
    typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') &&
    window.location.port !== '8000'
  ) {
    return 'http://localhost:8000/api';
  }
  return envUrl || '/api';
};

const api = axios.create({
  baseURL: resolveBaseUrl(),
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Browser auth relies exclusively on the HttpOnly session cookie (no token in Web Storage).
api.interceptors.request.use((config) => {
  config.withCredentials = true;
  return config;
}, (error) => {
  return Promise.reject(error);
});

// Response interceptor to handle 401 unauthorized
api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 503 && error.response?.data?.maintenance_mode === true) {
      window.dispatchEvent(
        new CustomEvent('nockbill:maintenance', {
          detail: {
            maintenance_mode: true,
            title: error.response.data.title || 'Scheduled Platform Maintenance',
            message: error.response.data.message || error.response.data.detail || 'Platform is under maintenance.',
            expected_end_at: error.response.data.expected_end_at || null,
          },
        })
      );
    }
    if (error.response?.status === 401) {
      const url = error.config?.url || '';
      const isAuthEndpoint =
        url.includes('/auth/login') ||
        url.includes('/auth/register') ||
        url.includes('/auth/forgot-password') ||
        url.includes('/auth/google') ||
        url.includes('/auth/me') ||
        url.includes('/auth/logout');
      const isAuthPage =
        window.location.pathname.includes('/login') ||
        window.location.pathname.includes('/register');
      if (!isAuthEndpoint && !isAuthPage) {
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        window.dispatchEvent(new CustomEvent('nockbill:unauthorized'));
      }
    }
    return Promise.reject(error);
  }
);

export default api;
