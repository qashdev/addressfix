export const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';

export const getToken = () => (typeof window === 'undefined' ? null : localStorage.getItem('af_token'));
export const setToken = (t) => localStorage.setItem('af_token', t);
export const logout = () => localStorage.removeItem('af_token');

export async function api(path, { body, method, headers = {} } = {}) {
  const token = getToken();
  const res = await fetch(API + path, {
    method: method || (body ? 'POST' : 'GET'),
    headers: {
      'Content-Type': 'application/json',
      ...(token && { Authorization: `Bearer ${token}` }),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || (res.status === 429 ? 'Too many checks in a minute — wait a few seconds and try again.' : `Request failed (${res.status})`)), { status: res.status, data });
  return data;
}
