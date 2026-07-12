// api.js — thin wrapper around the lrn-api Cloudflare Worker.

const API_BASE = 'https://lrn-api.cole-colesr-sam.workers.dev';

async function request(path, { method = 'GET', body, token } = {}) {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;

    const res = await fetch(`${API_BASE}${path}`, {
        method,
        headers,
        body: body ? JSON.stringify(body) : undefined,
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
        throw new Error(data.error || `Request failed with status ${res.status}`);
    }
    return data;
}

export function register(email, password) {
    return request('/api/auth/register', { method: 'POST', body: { email, password } });
}

export function login(email, password) {
    return request('/api/auth/login', { method: 'POST', body: { email, password } });
}

export function me(token) {
    return request('/api/me', { token });
}

export function sync(token, { since, decks, cards }) {
    return request('/api/sync', { method: 'POST', token, body: { since, decks, cards } });
}
