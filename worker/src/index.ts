import { hashPassword, verifyPassword, signJwt, verifyJwt } from './auth';

export interface Env {
    DB: D1Database;
    JWT_SECRET: string;
    ALLOWED_ORIGIN: string;
}

interface DeckPayload {
    id: string;
    name: string;
    createdAt: string;
    updatedAt: string;
    deletedAt?: string | null;
}

interface CardPayload {
    id: string;
    deckId: string;
    front: string;
    back: string;
    interval: number;
    repetition: number;
    easeFactor: number;
    dueDate: string;
    createdAt: string;
    updatedAt: string;
    deletedAt?: string | null;
}

const TOKEN_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days

function corsHeaders(env: Env, request: Request): Record<string, string> {
    const allowed = env.ALLOWED_ORIGIN.split(',').map((o) => o.trim());
    const origin = request.headers.get('Origin') || '';
    const allowOrigin = allowed.includes(origin) ? origin : allowed[0];
    return {
        'Access-Control-Allow-Origin': allowOrigin,
        'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type,Authorization',
        'Access-Control-Max-Age': '86400',
        Vary: 'Origin',
    };
}

function json(data: unknown, status: number, extraHeaders: Record<string, string>): Response {
    return new Response(JSON.stringify(data), {
        status,
        headers: { 'Content-Type': 'application/json', ...extraHeaders },
    });
}

function isValidEmail(email: string): boolean {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

async function requireAuth(request: Request, env: Env): Promise<{ userId: string; email: string } | null> {
    const authHeader = request.headers.get('Authorization') || '';
    const match = authHeader.match(/^Bearer (.+)$/);
    if (!match) return null;
    const payload = await verifyJwt(match[1], env.JWT_SECRET);
    if (!payload) return null;
    return { userId: payload.sub, email: payload.email };
}

export default {
    async fetch(request: Request, env: Env): Promise<Response> {
        const url = new URL(request.url);
        const headers = corsHeaders(env, request);

        if (request.method === 'OPTIONS') {
            return new Response(null, { status: 204, headers });
        }

        try {
            if (url.pathname === '/api/auth/register' && request.method === 'POST') {
                return await handleRegister(request, env, headers);
            }
            if (url.pathname === '/api/auth/login' && request.method === 'POST') {
                return await handleLogin(request, env, headers);
            }
            if (url.pathname === '/api/me' && request.method === 'GET') {
                return await handleMe(request, env, headers);
            }
            if (url.pathname === '/api/sync' && request.method === 'POST') {
                return await handleSync(request, env, headers);
            }
            return json({ error: 'Not found' }, 404, headers);
        } catch (err) {
            console.error(err);
            return json({ error: 'Internal server error' }, 500, headers);
        }
    },
};

async function handleRegister(request: Request, env: Env, headers: Record<string, string>): Promise<Response> {
    const body = await request.json<{ email?: string; password?: string }>().catch(() => null);
    const email = body?.email?.trim().toLowerCase();
    const password = body?.password;

    if (!email || !isValidEmail(email)) return json({ error: 'A valid email is required' }, 400, headers);
    if (!password || password.length < 8) return json({ error: 'Password must be at least 8 characters' }, 400, headers);

    const existing = await env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(email).first();
    if (existing) return json({ error: 'An account with that email already exists' }, 409, headers);

    const id = crypto.randomUUID();
    const { hash, salt } = await hashPassword(password);
    const now = new Date().toISOString();

    await env.DB.prepare('INSERT INTO users (id, email, password_hash, salt, created_at) VALUES (?, ?, ?, ?, ?)')
        .bind(id, email, hash, salt, now)
        .run();

    const token = await signJwt({ sub: id, email }, env.JWT_SECRET, TOKEN_TTL_SECONDS);
    return json({ token, email }, 201, headers);
}

async function handleLogin(request: Request, env: Env, headers: Record<string, string>): Promise<Response> {
    const body = await request.json<{ email?: string; password?: string }>().catch(() => null);
    const email = body?.email?.trim().toLowerCase();
    const password = body?.password;

    if (!email || !password) return json({ error: 'Email and password are required' }, 400, headers);

    const user = await env.DB.prepare('SELECT id, password_hash, salt FROM users WHERE email = ?').bind(email).first<{
        id: string;
        password_hash: string;
        salt: string;
    }>();
    if (!user) return json({ error: 'Invalid email or password' }, 401, headers);

    const valid = await verifyPassword(password, user.salt, user.password_hash);
    if (!valid) return json({ error: 'Invalid email or password' }, 401, headers);

    const token = await signJwt({ sub: user.id, email }, env.JWT_SECRET, TOKEN_TTL_SECONDS);
    return json({ token, email }, 200, headers);
}

async function handleMe(request: Request, env: Env, headers: Record<string, string>): Promise<Response> {
    const auth = await requireAuth(request, env);
    if (!auth) return json({ error: 'Unauthorized' }, 401, headers);
    return json({ email: auth.email }, 200, headers);
}

async function handleSync(request: Request, env: Env, headers: Record<string, string>): Promise<Response> {
    const auth = await requireAuth(request, env);
    if (!auth) return json({ error: 'Unauthorized' }, 401, headers);

    const body = await request.json<{ since?: string | null; decks?: DeckPayload[]; cards?: CardPayload[] }>().catch(() => null);
    if (!body) return json({ error: 'Invalid request body' }, 400, headers);

    const since = body.since || null;
    const incomingDecks = body.decks || [];
    const incomingCards = body.cards || [];

    const statements: D1PreparedStatement[] = [];

    for (const deck of incomingDecks) {
        if (!deck.id || !deck.name || !deck.updatedAt) continue;
        statements.push(
            env.DB.prepare(
                `INSERT INTO decks (id, user_id, name, created_at, updated_at, deleted_at)
                 VALUES (?, ?, ?, ?, ?, ?)
                 ON CONFLICT(id) DO UPDATE SET
                    name = excluded.name,
                    updated_at = excluded.updated_at,
                    deleted_at = excluded.deleted_at
                 WHERE decks.user_id = ? AND excluded.updated_at > decks.updated_at`
            ).bind(deck.id, auth.userId, deck.name, deck.createdAt || deck.updatedAt, deck.updatedAt, deck.deletedAt || null, auth.userId)
        );
    }

    for (const card of incomingCards) {
        if (!card.id || !card.deckId || !card.updatedAt) continue;
        statements.push(
            env.DB.prepare(
                `INSERT INTO cards (id, deck_id, user_id, front, back, interval, repetition, ease_factor, due_date, created_at, updated_at, deleted_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                 ON CONFLICT(id) DO UPDATE SET
                    front = excluded.front,
                    back = excluded.back,
                    interval = excluded.interval,
                    repetition = excluded.repetition,
                    ease_factor = excluded.ease_factor,
                    due_date = excluded.due_date,
                    updated_at = excluded.updated_at,
                    deleted_at = excluded.deleted_at
                 WHERE cards.user_id = ? AND excluded.updated_at > cards.updated_at`
            ).bind(
                card.id,
                card.deckId,
                auth.userId,
                card.front,
                card.back,
                card.interval ?? 0,
                card.repetition ?? 0,
                card.easeFactor ?? 2.5,
                card.dueDate,
                card.createdAt || card.updatedAt,
                card.updatedAt,
                card.deletedAt || null,
                auth.userId
            )
        );
    }

    if (statements.length > 0) {
        await env.DB.batch(statements);
    }

    const serverTime = new Date().toISOString();
    const deckRows = since
        ? await env.DB.prepare('SELECT * FROM decks WHERE user_id = ? AND updated_at > ?').bind(auth.userId, since).all()
        : await env.DB.prepare('SELECT * FROM decks WHERE user_id = ?').bind(auth.userId).all();
    const cardRows = since
        ? await env.DB.prepare('SELECT * FROM cards WHERE user_id = ? AND updated_at > ?').bind(auth.userId, since).all()
        : await env.DB.prepare('SELECT * FROM cards WHERE user_id = ?').bind(auth.userId).all();

    return json(
        {
            serverTime,
            decks: deckRows.results.map(mapDeckRow),
            cards: cardRows.results.map(mapCardRow),
        },
        200,
        headers
    );
}

function mapDeckRow(row: Record<string, unknown>): DeckPayload {
    return {
        id: row.id as string,
        name: row.name as string,
        createdAt: row.created_at as string,
        updatedAt: row.updated_at as string,
        deletedAt: (row.deleted_at as string | null) ?? null,
    };
}

function mapCardRow(row: Record<string, unknown>): CardPayload {
    return {
        id: row.id as string,
        deckId: row.deck_id as string,
        front: row.front as string,
        back: row.back as string,
        interval: row.interval as number,
        repetition: row.repetition as number,
        easeFactor: row.ease_factor as number,
        dueDate: row.due_date as string,
        createdAt: row.created_at as string,
        updatedAt: row.updated_at as string,
        deletedAt: (row.deleted_at as string | null) ?? null,
    };
}
