import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { slugifySalonName } from '@/lib/slug';
import { getSession, canManageSalon } from '@/lib/session';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const PRIVATE_AVAILABILITY_TYPES = new Set(['hidden_customers', 'manual_customers', 'verification']);

export async function GET(req: Request) {
    try {
        const { searchParams } = new URL(req.url);
        const id = searchParams.get('id');
        const slug = searchParams.get('slug');

        if (!id && !slug) {
            return NextResponse.json({ error: 'ID or Slug is required' }, { status: 400 });
        }

        // Clean up expired pending payments (older than 15 minutes)
        try {
            const fifteenMinutesAgo = new Date(Date.now() - 15 * 60 * 1000);
            await prisma.appointment.deleteMany({
                where: {
                    status: 'pending_payment',
                    created_at: { lt: fifteenMinutesAgo }
                }
            });
        } catch (cleanupErr) {
            console.error('Failed to clean up expired pending bookings:', cleanupErr);
        }

        const includeClause = {
            practitioners: true,
            services: true,
            salon_products: {
                where: { is_active: true },
                orderBy: { created_at: 'asc' as const },
            },
            owner: {
                select: {
                    id: true,
                    email: true,
                    first_name: true,
                    last_name: true,
                    phone: true,
                    role: true,
                },
            },
            appointments: {
                where: {
                    status: { not: 'cancelled' },
                    start_time: { gte: new Date(Date.now() - 180 * 24 * 60 * 60 * 1000) }
                }
            }
        };

        let salon = await prisma.salon.findUnique({
            where: id ? { id } : { slug: slug as string },
            include: includeClause,
        });

        // Support normalized å/ä/ö and legacy apostrophe slugs
        if (!salon && slug) {
            const normalizedSlug = slugifySalonName(slug);
            if (normalizedSlug && normalizedSlug !== slug) {
                salon = await prisma.salon.findUnique({
                    where: { slug: normalizedSlug },
                    include: includeClause,
                });
            }
            if (!salon && normalizedSlug) {
                const candidates = await prisma.salon.findMany({ include: includeClause });
                salon = candidates.find(s => s.slug && slugifySalonName(s.slug) === normalizedSlug) || null;
            }
        }

        if (!salon) {
            return NextResponse.json({ error: 'Salon not found' }, { status: 404 });
        }

        const session = await getSession(req);
        const isAuthorizedManager = await canManageSalon(session, salon.id);

        const totalAppointments = await prisma.appointment.count({
            where: { salon_id: salon.id }
        });

        const availabilityArr: any[] = Array.isArray(salon.availability) ? salon.availability : [];
        const publicSafeAvailability = isAuthorizedManager
            ? availabilityArr
            : availabilityArr.filter((a: any) => !a || !PRIVATE_AVAILABILITY_TYPES.has(a.type));

        // Prefer relational SalonProduct rows; fall back cleanly to legacy availability JSON block
        let productsList: any[] = [];
        if (salon.salon_products && salon.salon_products.length > 0) {
            productsList = salon.salon_products.map(p => ({
                id: p.id,
                name: p.name,
                brand: p.brand || '',
                category: p.category || '',
                price: Number(p.price) || 0,
                stock: p.stock ?? 0,
                description: p.description || '',
                recommendation: p.recommendation || '',
                ingredients: p.ingredients || '',
                image: p.image_url || '',
                image_url: p.image_url || '',
                productUrl: p.product_url || '',
                product_url: p.product_url || '',
            }));
        } else {
            const prodBlock = availabilityArr.find((a: any) => a && (a.type === 'products' || a.type === 'addons'));
            productsList = (prodBlock as any)?.list || [];
        }

        // Only expose customer PII in appointments to authenticated salon owners or admins
        const safeAppointments = isAuthorizedManager
            ? salon.appointments
            : (salon.appointments || []).map(apt => ({
                id: apt.id,
                salon_id: apt.salon_id,
                service_id: apt.service_id,
                practitioner_id: apt.practitioner_id,
                start_time: apt.start_time,
                end_time: apt.end_time,
                booking_date: apt.booking_date,
                status: apt.status,
            }));

        const { salon_products: _sp, ...salonBase } = salon;

        return NextResponse.json({
            success: true,
            salon: {
                ...salonBase,
                availability: publicSafeAvailability,
                appointments: safeAppointments,
                products: productsList,
                addons: productsList,
                hasAppointments: totalAppointments > 0,
                firstName: salon.owner?.first_name || '',
                lastName: salon.owner?.last_name || '',
                email: isAuthorizedManager ? (salon.owner?.email || '') : '',
                phone: salon.owner?.phone || '',
                profileImage: salon.logo_url,
                backgroundImage: salon.banner_url,
                galleryImages: salon.gallery_images || [],
                isVerified: salon.is_verified || false,
                is_verified: salon.is_verified || false,
                verifiedCategories: salon.verified_categories || [],
                onboardingProgress: salon.onboarding_progress || null,
                practitioners: (salon.practitioners || []).map(p => ({
                    ...p,
                    image: p.image_url
                })),
                services: (salon.services || []).map(s => ({
                    ...s,
                    duration: s.duration_minutes
                }))
            }
        }, {
            headers: {
                'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0',
                'Pragma': 'no-cache',
                'Expires': '0'
            }
        });

    } catch (error: any) {
        console.error('Error fetching salon:', error);
        return NextResponse.json({ error: `Internal server error: ${error.message || error}` }, { status: 500 });
    }
}
