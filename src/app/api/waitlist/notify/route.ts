import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireSalonAccess } from '@/lib/session';
import { sendWaitlistSlotOpenedEmail } from '@/lib/email';

export async function POST(req: Request) {
    try {
        const { salonId, entryId, slotDate, slotTime } = await req.json();

        if (!salonId || !entryId) {
            return NextResponse.json({ error: 'salonId och entryId krävs.' }, { status: 400 });
        }

        const auth = await requireSalonAccess(salonId, req);
        if (auth.error) return auth.error;

        const [salon, entry] = await Promise.all([
            prisma.salon.findUnique({
                where: { id: salonId },
                select: { id: true, name: true, slug: true },
            }),
            prisma.waitlistEntry.findFirst({
                where: { id: entryId, salon_id: salonId },
            }),
        ]);

        if (!salon || !entry) {
            return NextResponse.json({ error: 'Väntelisteposten hittades inte.' }, { status: 404 });
        }

        let baseUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://www.glowbook.se';
        if (!baseUrl.startsWith('https://')) {
            baseUrl = baseUrl.replace(/^http:\/\//, 'https://');
            if (!baseUrl.startsWith('https://')) baseUrl = 'https://' + baseUrl;
        }
        if (baseUrl.includes('localhost')) baseUrl = 'https://www.glowbook.se';
        baseUrl = baseUrl.replace(/\/$/, '');

        const serviceLabel = entry.service_name || 'Behandling';
        const bookingUrl = `${baseUrl}/salon/${salon.slug || salon.id}?booking=now&service=${encodeURIComponent(serviceLabel)}`;
        const dateLabel = slotDate || entry.preferred_date || 'Närmaste lediga dag';
        const timeLabel = slotTime || 'Valfri ledig tid';

        await sendWaitlistSlotOpenedEmail(
            entry.customer_email,
            entry.customer_name,
            salon.name,
            serviceLabel,
            dateLabel,
            timeLabel,
            bookingUrl
        );

        const updated = await prisma.waitlistEntry.update({
            where: { id: entry.id },
            data: {
                status: 'notified',
                notified_at: new Date(),
            },
        });

        return NextResponse.json({
            success: true,
            entry: updated,
            message: `Notis om ledig tid skickades till ${entry.customer_name} (${entry.customer_email}).`,
        });
    } catch (error: any) {
        console.error('[API POST /waitlist/notify] Error:', error);
        return NextResponse.json({ error: 'Kunde inte skicka väntelistenotis.' }, { status: 500 });
    }
}
