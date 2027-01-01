import crypto from 'crypto';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

export const SESSION_COOKIE_NAME = 'glowbook_session';
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 14; // 14 days

export type SessionRole = 'admin' | 'salon_owner' | 'practitioner' | 'customer';

export interface SessionPayload {
    sub: string;
    email: string;
    role: SessionRole;
    salonId?: string;
    iat: number;
    exp: number;
}

const SERVER_ADMIN_EMAILS = new Set([
    'zofielyberg@gmail.com',
    'info@glowbook.se',
    'bibizola33@glowbook.se',
]);

export function isAdminEmail(email?: string | null): boolean {
    if (!email) return false;
    return SERVER_ADMIN_EMAILS.has(email.trim().toLowerCase());
}

function getSigningSecret(): string {
    const explicit = process.env.SESSION_SECRET || process.env.JWT_SECRET;
    if (explicit && explicit.length >= 16) {
        return explicit;
    }
    const fallbackSeed =
        process.env.DATABASE_URL ||
        process.env.STRIPE_SECRET_KEY ||
        'glowbook-local-dev-session-secret-v1';
    return crypto.createHash('sha256').update(`glowbook-session:${fallbackSeed}`).digest('hex');
}

function base64UrlEncode(input: string | Buffer): string {
    return Buffer.from(input)
        .toString('base64')
        .replace(/=/g, '')
        .replace(/\+/g, '-')
        .replace(/\//g, '_');
}

function base64UrlDecode(input: string): string {
    const pad = input.length % 4;
    const padded = input + (pad ? '='.repeat(4 - pad) : '');
    return Buffer.from(padded.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
}

export function createSessionToken(data: Omit<SessionPayload, 'iat' | 'exp'>, maxAgeSeconds = SESSION_MAX_AGE_SECONDS): string {
    const now = Math.floor(Date.now() / 1000);
    const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
    const payloadObj: SessionPayload = {
        ...data,
        iat: now,
        exp: now + maxAgeSeconds,
    };
    const payload = base64UrlEncode(JSON.stringify(payloadObj));
    const signingInput = `${header}.${payload}`;
    const signature = crypto
        .createHmac('sha256', getSigningSecret())
        .update(signingInput)
        .digest();
    return `${signingInput}.${base64UrlEncode(signature)}`;
}

export function verifySessionToken(token?: string | null): SessionPayload | null {
    if (!token || typeof token !== 'string') return null;
    const parts = token.split('.');
    if (parts.length !== 3) return null;

    const [header, payload, sig] = parts;
    const signingInput = `${header}.${payload}`;
    const expectedSig = base64UrlEncode(
        crypto.createHmac('sha256', getSigningSecret()).update(signingInput).digest()
    );

    const sigBuf = Buffer.from(sig);
    const expectedBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
        return null;
    }

    try {
        const decoded = JSON.parse(base64UrlDecode(payload)) as SessionPayload;
        const now = Math.floor(Date.now() / 1000);
        if (!decoded?.sub || !decoded?.role || typeof decoded.exp !== 'number' || decoded.exp < now) {
            return null;
        }
        return decoded;
    } catch {
        return null;
    }
}

export function setSessionCookie(
    response: NextResponse,
    data: Omit<SessionPayload, 'iat' | 'exp'>,
    maxAgeSeconds = SESSION_MAX_AGE_SECONDS
): NextResponse {
    const token = createSessionToken(data, maxAgeSeconds);
    response.cookies.set(SESSION_COOKIE_NAME, token, {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        path: '/',
        maxAge: maxAgeSeconds,
    });
    return response;
}

export function clearSessionCookie(response: NextResponse): NextResponse {
    response.cookies.set(SESSION_COOKIE_NAME, '', {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        path: '/',
        maxAge: 0,
    });
    return response;
}

function parseCookieHeader(cookieHeader: string | null, name: string): string | null {
    if (!cookieHeader) return null;
    const parts = cookieHeader.split(';');
    for (const part of parts) {
        const idx = part.indexOf('=');
        if (idx === -1) continue;
        const key = part.slice(0, idx).trim();
        if (key === name) {
            return decodeURIComponent(part.slice(idx + 1).trim());
        }
    }
    return null;
}

export async function getSession(req?: Request): Promise<SessionPayload | null> {
    let token: string | null = null;
    if (req) {
        token = parseCookieHeader(req.headers.get('cookie'), SESSION_COOKIE_NAME);
    }
    if (!token) {
        try {
            const cookieStore = await cookies();
            token = cookieStore.get(SESSION_COOKIE_NAME)?.value || null;
        } catch {
            // Outside request context
        }
    }
    return verifySessionToken(token);
}

export async function requireAuth(
    req?: Request
): Promise<{ session: SessionPayload; error?: never } | { session?: never; error: NextResponse }> {
    const session = await getSession(req);
    if (!session) {
        return {
            error: NextResponse.json(
                { error: 'Ej inloggad. Vänligen logga in på nytt.' },
                { status: 401 }
            ),
        };
    }
    return { session };
}

export async function requireAdmin(
    req?: Request
): Promise<{ session: SessionPayload; error?: never } | { session?: never; error: NextResponse }> {
    const session = await getSession(req);
    if (!session) {
        return {
            error: NextResponse.json(
                { error: 'Administratörsinloggning krävs.' },
                { status: 401 }
            ),
        };
    }
    if (session.role !== 'admin') {
        return {
            error: NextResponse.json(
                { error: 'Åtkomst nekad. Administratörsbehörighet krävs.' },
                { status: 403 }
            ),
        };
    }
    return { session };
}

export async function canManageSalon(session: SessionPayload | null, salonId: string): Promise<boolean> {
    if (!session || !salonId) return false;
    if (session.role === 'admin') return true;
    if (session.salonId && session.salonId === salonId) return true;

    const salon = await prisma.salon.findUnique({
        where: { id: salonId },
        select: { owner_id: true },
    });
    if (!salon) return false;
    return salon.owner_id === session.sub;
}

export async function requireSalonAccess(
    salonId: string,
    req?: Request
): Promise<{ session: SessionPayload; error?: never } | { session?: never; error: NextResponse }> {
    const session = await getSession(req);
    if (!session) {
        return {
            error: NextResponse.json(
                { error: 'Inloggning krävs för att hantera denna salong.' },
                { status: 401 }
            ),
        };
    }
    const allowed = await canManageSalon(session, salonId);
    if (!allowed) {
        return {
            error: NextResponse.json(
                { error: 'Åtkomst nekad. Du saknar behörighet för denna salong.' },
                { status: 403 }
            ),
        };
    }
    return { session };
}

export function sanitizeProfile<T extends Record<string, any> | null | undefined>(profile: T): T {
    if (!profile) return profile;
    const { password_hash, reset_token, reset_token_expires, ...safe } = profile;
    return safe as T;
}
