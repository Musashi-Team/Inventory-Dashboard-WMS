import axios from 'axios';

const baseURL = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '';

export const cmmsApi = axios.create({
  baseURL,
  timeout: 15000,
  headers: {
    Accept: 'application/json',
  },
});
