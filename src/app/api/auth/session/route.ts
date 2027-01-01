import { NextResponse } from 'next/server';
import { getSession, clearSessionCookie } from '@/lib/session';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(req: Request) {
    try {
        const session = await getSession(req);
        if (!session) {
            return NextResponse.json(
                { authenticated: false, session: null },
                { headers: { 'Cache-Control': 'no-store' } }
            );
        }

        // Verify that the profile still exists for non-synthetic sessions
        if (session.sub && session.sub !== 'env-admin') {
            const profile = await prisma.profile.findUnique({
                where: { id: session.sub },
                select: {
                    id: true,
                    email: true,
                    first_name: true,
                    last_name: true,
                    phone: true,
                    role: true,
                    total_points_earned: true,
                },
            });

            if (!profile) {
                const res = NextResponse.json(
                    { authenticated: false, session: null },
                    { headers: { 'Cache-Control': 'no-store' } }
                );
                return clearSessionCookie(res);
            }

            const ownedSalon = await prisma.salon.findFirst({
                where: { owner_id: profile.id },
                select: { id: true, slug: true, name: true },
            });

            return NextResponse.json(
                {
                    authenticated: true,
                    session: {
                        sub: session.sub,
                        email: profile.email,
                        role: session.role,
                        salonId: session.salonId || ownedSalon?.id || null,
                    },
                    user: {
                        id: profile.id,
                        email: profile.email,
                        firstName: profile.first_name,
                        lastName: profile.last_name,
                        phone: profile.phone,
                        role: profile.role,
                        points: profile.total_points_earned || 0,
                    },
                },
                { headers: { 'Cache-Control': 'no-store' } }
            );
        }

        return NextResponse.json(
            {
                authenticated: true,
                session: {
                    sub: session.sub,
                    email: session.email,
                    role: session.role,
                    salonId: session.salonId || null,
                },
            },
            { headers: { 'Cache-Control': 'no-store' } }
        );
    } catch (error) {
        console.error('[API /auth/session] Error:', error);
        return NextResponse.json({ authenticated: false, session: null }, { status: 500 });
    }
}
