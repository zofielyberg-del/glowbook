import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireSalonAccess } from '@/lib/session';
import { getDueRebookCandidates } from '@/lib/smart-fill';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

/**
 * GET /api/waitlist?salonId=...
 * Authenticated salon owner / admin view of waitlist entries, Smart Fill ROI stats,
 * services with rebook intervals, and customers due for a refill reminder.
 */
export async function GET(req: Request) {
    try {
        const { searchParams } = new URL(req.url);
        const salonId = searchParams.get('salonId');

        if (!salonId) {
            return NextResponse.json({ error: 'salonId saknas.' }, { status: 400 });
        }

        const auth = await requireSalonAccess(salonId, req);
        if (auth.error) return auth.error;

        const [entries, services, rebookRemindersSent, dueCandidates] = await Promise.all([
            prisma.waitlistEntry.findMany({
                where: { salon_id: salonId },
                orderBy: { created_at: 'desc' },
                take: 100,
            }),
            prisma.service.findMany({
                where: { salon_id: salonId },
                select: {
                    id: true,
                    name: true,
                    price: true,
                    duration_minutes: true,
                    category: true,
                    rebook_interval_days: true,
                },
                orderBy: { name: 'asc' },
            }),
            prisma.appointment.count({
                where: {
                    salon_id: salonId,
                    rebook_reminder_sent_at: { not: null },
                },
            }),
            getDueRebookCandidates(salonId),
        ]);

        const waitingCount = entries.filter((e) => e.status === 'waiting').length;
        const notifiedCount = entries.filter((e) => e.status === 'notified').length;
        const bookedEntries = entries.filter((e) => e.status === 'booked');
        const recoveredValue = bookedEntries.reduce(
            (sum, e) => sum + Number(e.recovered_value || 0),
            0
        );

        return NextResponse.json({
            success: true,
            entries: entries.map((e) => ({
                ...e,
                recovered_value: e.recovered_value ? Number(e.recovered_value) : 0,
            })),
            services: services.map((s) => ({
                ...s,
                price: Number(s.price),
            })),
            dueCandidates,
            stats: {
                waitingCount,
                notifiedCount,
                bookedCount: bookedEntries.length,
                recoveredValue,
                rebookRemindersSent,
                dueCandidatesCount: dueCandidates.length,
            },
        });
    } catch (error: any) {
        console.error('[API GET /waitlist] Error:', error);
        return NextResponse.json({ error: 'Kunde inte hämta Smart Fill-data.' }, { status: 500 });
    }
}

/**
 * POST /api/waitlist
 * Public endpoint allowing a customer to join a salon's Smart Fill waitlist.
 */
export async function POST(req: Request) {
    try {
        const {
            salonId,
            serviceId,
            serviceName,
            customerName,
            customerEmail,
            customerPhone,
            preferredDate,
            preferredTimeWindow = 'any',
        } = await req.json();

        const normalizedEmail = String(customerEmail || '').trim().toLowerCase();
        const trimmedName = String(customerName || '').trim();

        if (!salonId || !trimmedName || !normalizedEmail || !normalizedEmail.includes('@')) {
            return NextResponse.json(
                { error: 'Salong, namn och giltig e-postadress krävs för väntelistan.' },
                { status: 400 }
            );
        }

        const salon = await prisma.salon.findUnique({
            where: { id: salonId },
            select: { id: true, name: true },
        });
        if (!salon) {
            return NextResponse.json({ error: 'Salongen hittades inte.' }, { status: 404 });
        }

        const allowedWindows = new Set(['any', 'morning', 'afternoon', 'evening']);
        const safeWindow = allowedWindows.has(preferredTimeWindow) ? preferredTimeWindow : 'any';
        const safeDate = preferredDate && String(preferredDate).trim() !== '' ? String(preferredDate).trim() : null;

        // Deduplicate active waiting entry for same customer, salon, and date preference
        const existing = await prisma.waitlistEntry.findFirst({
            where: {
                salon_id: salonId,
                customer_email: { equals: normalizedEmail, mode: 'insensitive' },
                status: 'waiting',
                preferred_date: safeDate,
            },
        });

        let entry;
        if (existing) {
            entry = await prisma.waitlistEntry.update({
                where: { id: existing.id },
                data: {
                    customer_name: trimmedName,
                    customer_phone: customerPhone ? String(customerPhone).trim() : existing.customer_phone,
                    service_id: serviceId && String(serviceId).length > 20 ? String(serviceId) : existing.service_id,
                    service_name: serviceName ? String(serviceName).trim() : existing.service_name,
                    preferred_time_window: safeWindow,
                },
            });
        } else {
            entry = await prisma.waitlistEntry.create({
                data: {
                    salon_id: salonId,
                    service_id: serviceId && String(serviceId).length > 20 ? String(serviceId) : null,
                    service_name: serviceName ? String(serviceName).trim() : null,
                    customer_name: trimmedName,
                    customer_email: normalizedEmail,
                    customer_phone: customerPhone ? String(customerPhone).trim() : null,
                    preferred_date: safeDate,
                    preferred_time_window: safeWindow,
                    status: 'waiting',
                },
            });
        }

        return NextResponse.json({
            success: true,
            entry,
            message: `Du står nu på väntelistan hos ${salon.name}. Vi mejlar dig direkt om en passande tid blir ledig.`,
        });
    } catch (error: any) {
        console.error('[API POST /waitlist] Error:', error);
        return NextResponse.json({ error: 'Kunde inte spara väntelistebevakningen.' }, { status: 500 });
    }
}

/**
 * DELETE /api/waitlist
 * Authenticated salon owner removes an entry from their waitlist.
 */
export async function DELETE(req: Request) {
    try {
        const { entryId, salonId } = await req.json();
        if (!entryId || !salonId) {
            return NextResponse.json({ error: 'entryId och salonId krävs.' }, { status: 400 });
        }

        const auth = await requireSalonAccess(salonId, req);
        if (auth.error) return auth.error;

        await prisma.waitlistEntry.deleteMany({
            where: { id: entryId, salon_id: salonId },
        });

        return NextResponse.json({ success: true });
    } catch (error: any) {
        console.error('[API DELETE /waitlist] Error:', error);
        return NextResponse.json({ error: 'Kunde inte ta bort bevakningen.' }, { status: 500 });
    }
}
