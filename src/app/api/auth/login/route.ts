
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { verifyPassword } from '@/lib/password';
import { setSessionCookie } from '@/lib/session';

export async function POST(req: Request) {
    try {
        const { email, password, role } = await req.json();

        const normalizedEmail = (email || '').toLowerCase().trim();

        if (!normalizedEmail || !password) {
            return NextResponse.json({ error: 'E-post och lösenord krävs' }, { status: 400 });
        }

        // Find user by email with case-insensitive fallback
        let profile = await prisma.profile.findUnique({
            where: { email: normalizedEmail },
        });

        if (!profile) {
            profile = await prisma.profile.findFirst({
                where: { email: { equals: normalizedEmail, mode: 'insensitive' } }
            });
        }

        if (!profile) {
            return NextResponse.json({ error: 'Inget konto hittades med den e-postadressen' }, { status: 401 });
        }

        // Verify password
        if (!profile.password_hash || !verifyPassword(password, profile.password_hash)) {
            return NextResponse.json({ error: 'Felaktigt lösenord' }, { status: 401 });
        }

        // Check role match
        const isProvider = profile.role === 'salon_owner' || profile.role === 'provider';
        const wantsProvider = role === 'provider';

        if (wantsProvider && !isProvider) {
            return NextResponse.json({ error: 'Detta konto är inte registrerat som utförare' }, { status: 403 });
        }

        // If provider, also fetch their salon data
        let salonData = null;
        if (isProvider) {
            const salon = await prisma.salon.findFirst({
                where: { owner_id: profile.id },
                include: {
                    services: true,
                    practitioners: true,
                }
            });
            if (salon) {
                salonData = {
                    id: salon.id,
                    name: salon.name,
                    slug: salon.slug,
                    description: salon.description,
                    address: salon.address,
                    city: salon.city,
                    municipality: salon.municipality,
                    country: salon.country,
                    logo_url: salon.logo_url,
                    banner_url: salon.banner_url,
                    category: salon.category,
                    rating: salon.rating,
                    review_count: salon.review_count,
                    membership_tier: salon.membership_tier,
                    duration: salon.duration,
                    stripe_subscription_id: salon.stripe_subscription_id,
                    subscription_status: salon.subscription_status,
                    stripe_customer_id: salon.stripe_customer_id,
                    services: salon.services,
                    practitioners: salon.practitioners,
                    // Fields used by the frontend
                    firstName: profile.first_name,
                    lastName: profile.last_name,
                    email: profile.email,
                    phone: profile.phone,
                    tier: salon.membership_tier?.toLowerCase() || 'bas',
                    role: 'salon_owner',
                };
            }
        }

        const response = NextResponse.json({
            success: true,
            user: {
                id: profile.id,
                email: profile.email,
                firstName: profile.first_name,
                lastName: profile.last_name,
                phone: profile.phone,
                role: profile.role,
                points: profile.total_points_earned || 0,
            },
            salon: salonData,
        });

        const sessionRole =
            profile.role === 'admin'
                ? 'admin'
                : isProvider
                    ? 'salon_owner'
                    : 'customer';

        return setSessionCookie(response, {
            sub: profile.id,
            email: profile.email,
            role: sessionRole,
            ...(salonData?.id ? { salonId: salonData.id } : {}),
        });

    } catch (error: any) {
        console.error('Login error:', error);
        return NextResponse.json({ 
            error: `Ett tekniskt fel uppstod: ${error.message || error}` 
        }, { status: 500 });
    }
}
