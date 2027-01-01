import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { triggerAccountCreatedReward } from '@/lib/rewards-service';
import { setSessionCookie, isAdminEmail } from '@/lib/session';

export async function POST(req: Request) {
    try {
        const { email, firstName, lastName, role, platform } = await req.json();

        const normalizedEmail = String(email || '').trim().toLowerCase();
        if (!normalizedEmail || !normalizedEmail.includes('@')) {
            return NextResponse.json({ error: 'Giltig e-postadress krävs för inloggning' }, { status: 400 });
        }

        // Never allow simulated social login for admin accounts
        if (isAdminEmail(normalizedEmail)) {
            return NextResponse.json(
                { error: 'Detta konto kräver inloggning med e-post och lösenord.' },
                { status: 403 }
            );
        }

        // 1. Find if profile already exists
        let profile = await prisma.profile.findFirst({
            where: { email: { equals: normalizedEmail, mode: 'insensitive' } },
        });

        // Prevent account takeover: existing password-protected, admin, or provider accounts must sign in with password
        if (profile && (profile.password_hash || profile.role === 'admin' || profile.role === 'provider' || profile.role === 'salon_owner')) {
            return NextResponse.json(
                { error: 'Detta konto är skyddat med lösenord. Vänligen logga in med e-post och lösenord.' },
                { status: 403 }
            );
        }

        // Do not allow creating provider accounts without a password via unverified social prompt
        if (role === 'provider' || role === 'salon_owner') {
            return NextResponse.json(
                { error: 'Salongskonton kräver registrering och inloggning med e-post och lösenord.' },
                { status: 403 }
            );
        }

        const isNewUser = !profile;

        if (!profile) {
            profile = await prisma.profile.create({
                data: {
                    email: normalizedEmail,
                    first_name: firstName || (platform === 'google' ? 'Google' : 'Apple'),
                    last_name: lastName || 'Användare',
                    role: 'customer',
                    total_points_earned: 100,
                },
            });

            await triggerAccountCreatedReward(profile.id);
        }

        const response = NextResponse.json({
            success: true,
            isNewUser,
            user: {
                id: profile.id,
                email: profile.email,
                firstName: profile.first_name,
                lastName: profile.last_name,
                phone: profile.phone,
                role: profile.role,
                points: profile.total_points_earned || 0,
            },
            salon: null,
        });

        return setSessionCookie(response, {
            sub: profile.id,
            email: profile.email,
            role: 'customer',
        });
    } catch (error: any) {
        console.error('Social login error:', error);
        return NextResponse.json({ error: error.message || 'Ett tekniskt fel uppstod' }, { status: 500 });
    }
}
