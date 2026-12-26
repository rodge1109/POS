/**
 * Centralized API Base URL Configuration
 * Supports environment variable overrides with a safe automatic fallback to relative '/api'.
 */

const getApiBaseUrl = () => {
  const envUrl = import.meta.env.VITE_API_BASE_URL || import.meta.env.VITE_API_URL;
  if (envUrl && envUrl.trim() !== '') {
    return envUrl.trim().replace(/\/+$/, '');
  }
  return '/api';
};

export const API_BASE_URL = getApiBaseUrl();
export const API_URL = API_BASE_URL;

export default API_BASE_URL;
