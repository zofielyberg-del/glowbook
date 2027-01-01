import crypto from 'crypto';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { verifyPassword } from '@/lib/password';
import { isAdminEmail, setSessionCookie } from '@/lib/session';

function safeTimingEqual(a: string, b: string): boolean {
    const bufA = Buffer.from(a);
    const bufB = Buffer.from(b);
    if (bufA.length !== bufB.length) return false;
    return crypto.timingSafeEqual(bufA, bufB);
}

export async function POST(req: Request) {
    try {
        const { email, password } = await req.json();
        const rawIdentifier = String(email || '').trim().toLowerCase();
        const rawPassword = String(password || '');

        if (!rawIdentifier || !rawPassword) {
            return NextResponse.json(
                { error: 'E-postadress och lösenord krävs för administratörsinloggning.' },
                { status: 400 }
            );
        }

        // Normalize legacy admin username to full email server-side
        const normalizedEmail = rawIdentifier === 'bibizola33' ? 'bibizola33@glowbook.se' : rawIdentifier;

        const profile = await prisma.profile.findFirst({
            where: { email: { equals: normalizedEmail, mode: 'insensitive' } },
            select: {
                id: true,
                email: true,
                first_name: true,
                last_name: true,
                role: true,
                password_hash: true,
            },
        });

        const isAllowedAdmin =
            profile?.role === 'admin' ||
            isAdminEmail(normalizedEmail);

        if (!isAllowedAdmin) {
            return NextResponse.json(
                { error: 'Åtkomst nekad. Kontot har inte administratörsbehörighet.' },
                { status: 403 }
            );
        }

        const envAdminPassword = process.env.ADMIN_PASSWORD;
        const matchesEnvPassword = Boolean(envAdminPassword && safeTimingEqual(rawPassword, envAdminPassword));
        const matchesProfilePassword = Boolean(profile?.password_hash && verifyPassword(rawPassword, profile.password_hash));

        if (!matchesProfilePassword && !matchesEnvPassword) {
            return NextResponse.json(
                { error: 'Felaktigt lösenord.' },
                { status: 401 }
            );
        }

        const response = NextResponse.json({
            success: true,
            admin: {
                id: profile?.id || 'env-admin',
                email: profile?.email || normalizedEmail,
                firstName: profile?.first_name || 'Admin',
                lastName: profile?.last_name || '',
                role: 'admin',
            },
        });

        return setSessionCookie(response, {
            sub: profile?.id || 'env-admin',
            email: profile?.email || normalizedEmail,
            role: 'admin',
        });
    } catch (error) {
        console.error('[Admin Login] Error:', error);
        return NextResponse.json({ error: 'Ett tekniskt fel uppstod vid inloggning.' }, { status: 500 });
    }
}
