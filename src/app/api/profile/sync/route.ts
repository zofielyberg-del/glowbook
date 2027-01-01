import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth, sanitizeProfile } from '@/lib/session';

export async function POST(req: Request) {
    try {
        const auth = await requireAuth(req);
        if (auth.error) return auth.error;
        const { session } = auth;

        const { email, firstName, lastName, phone } = await req.json();

        const normalizedEmail = String(email || session.email || '').trim().toLowerCase();
        if (!normalizedEmail) {
            return NextResponse.json({ error: 'Email is required' }, { status: 400 });
        }

        if (session.role !== 'admin' && normalizedEmail !== session.email.toLowerCase()) {
            return NextResponse.json({ error: 'Åtkomst nekad.' }, { status: 403 });
        }

        const profile = await prisma.profile.upsert({
            where: { email: normalizedEmail },
            update: {
                ...(firstName !== undefined ? { first_name: firstName } : {}),
                ...(lastName !== undefined ? { last_name: lastName } : {}),
                ...(phone !== undefined ? { phone } : {}),
            },
            create: {
                email: normalizedEmail,
                first_name: firstName || null,
                last_name: lastName || null,
                phone: phone || null,
                role: 'customer',
            },
        });

        return NextResponse.json({ success: true, profile: sanitizeProfile(profile) });
    } catch (error) {
        console.error('Sync error:', error);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
