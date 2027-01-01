import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireSalonAccess } from '@/lib/session';
import { runSmartRebookSweep } from '@/lib/smart-fill';

/**
 * POST /api/smart-fill/rebook
 * - action: 'update_interval' -> updates rebook_interval_days on a specific service
 * - action: 'send_reminders' -> sends rebook reminders to due customers for this salon
 */
export async function POST(req: Request) {
    try {
        const body = await req.json();
        const { salonId, action = 'send_reminders', serviceId, intervalDays } = body;

        if (!salonId) {
            return NextResponse.json({ error: 'salonId krävs.' }, { status: 400 });
        }

        const auth = await requireSalonAccess(salonId, req);
        if (auth.error) return auth.error;

        if (action === 'update_interval') {
            if (!serviceId) {
                return NextResponse.json({ error: 'serviceId krävs.' }, { status: 400 });
            }
            const parsedInterval =
                intervalDays === null || intervalDays === '' || Number(intervalDays) <= 0
                    ? null
                    : Math.min(180, Math.max(7, parseInt(String(intervalDays), 10)));

            const updated = await prisma.service.updateMany({
                where: { id: serviceId, salon_id: salonId },
                data: { rebook_interval_days: parsedInterval },
            });

            if (updated.count === 0) {
                return NextResponse.json({ error: 'Tjänsten hittades inte.' }, { status: 404 });
            }

            return NextResponse.json({
                success: true,
                rebook_interval_days: parsedInterval,
            });
        }

        const result = await runSmartRebookSweep(salonId);
        return NextResponse.json({
            success: true,
            ...result,
            message:
                result.sentCount > 0
                    ? `${result.sentCount} återbokningspåminnelser skickades till stammisar som ligger i fas.`
                    : 'Inga kunder ligger i fas för återbokningspåminnelse just nu.',
        });
    } catch (error: any) {
        console.error('[API POST /smart-fill/rebook] Error:', error);
        return NextResponse.json({ error: 'Kunde inte köra återbokningsmotorn.' }, { status: 500 });
    }
}
