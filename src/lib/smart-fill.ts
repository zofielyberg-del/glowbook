import { prisma } from '@/lib/prisma';
import { sendWaitlistSlotOpenedEmail, sendRebookReminderEmail } from '@/lib/email';

function getAppBaseUrl(): string {
    let url = process.env.NEXT_PUBLIC_APP_URL || 'https://www.glowbook.se';
    if (!url.startsWith('https://')) {
        url = url.replace(/^http:\/\//, 'https://');
        if (!url.startsWith('https://')) url = 'https://' + url;
    }
    if (url.includes('localhost')) url = 'https://www.glowbook.se';
    return url.replace(/\/$/, '');
}

function getStockholmHourAndDate(date: Date): { dateStr: string; timeStr: string; hour: number } {
    const dateStr = new Intl.DateTimeFormat('sv-SE', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        timeZone: 'Europe/Stockholm',
    }).format(date);

    const timeStr = new Intl.DateTimeFormat('sv-SE', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
        timeZone: 'Europe/Stockholm',
    }).format(date);

    const hour = parseInt(timeStr.split(':')[0] || '12', 10);
    return { dateStr, timeStr, hour };
}

function matchesTimeWindow(window: string, hour: number): boolean {
    if (!window || window === 'any') return true;
    if (window === 'morning') return hour < 12;
    if (window === 'afternoon') return hour >= 12 && hour < 17;
    if (window === 'evening') return hour >= 17;
    return true;
}

/**
 * Triggered automatically whenever a future appointment is cancelled.
 * Finds matching waitlist customers (FIFO) and emails them a 1-click booking link.
 */
export async function triggerSmartFillForCancelledSlot({
    salonId,
    startTime,
    serviceName,
    serviceId,
    maxRecipients = 5,
}: {
    salonId: string;
    startTime: Date;
    serviceName?: string | null;
    serviceId?: string | null;
    maxRecipients?: number;
}): Promise<{ notifiedCount: number; notifiedIds: string[] }> {
    const now = new Date();
    // Never notify for slots already in the past or starting in under 30 minutes
    if (startTime.getTime() < now.getTime() + 30 * 60 * 1000) {
        return { notifiedCount: 0, notifiedIds: [] };
    }

    const salon = await prisma.salon.findUnique({
        where: { id: salonId },
        select: { id: true, name: true, slug: true },
    });
    if (!salon) return { notifiedCount: 0, notifiedIds: [] };

    const { dateStr, timeStr, hour } = getStockholmHourAndDate(startTime);

    const waitingEntries = await prisma.waitlistEntry.findMany({
        where: {
            salon_id: salonId,
            status: 'waiting',
        },
        orderBy: { created_at: 'asc' },
        take: 40,
    });

    if (waitingEntries.length === 0) {
        return { notifiedCount: 0, notifiedIds: [] };
    }

    const normalizedCancelledService = (serviceName || '').trim().toLowerCase();

    // Filter by date preference & time-of-day preference, prioritize exact service match
    const eligible = waitingEntries.filter((entry) => {
        if (entry.preferred_date && entry.preferred_date.trim() !== '' && entry.preferred_date !== dateStr) {
            return false;
        }
        if (!matchesTimeWindow(entry.preferred_time_window, hour)) {
            return false;
        }
        return true;
    });

    eligible.sort((a, b) => {
        const aServiceMatch =
            (serviceId && a.service_id === serviceId) ||
            (normalizedCancelledService && (a.service_name || '').trim().toLowerCase() === normalizedCancelledService)
                ? 0
                : 1;
        const bServiceMatch =
            (serviceId && b.service_id === serviceId) ||
            (normalizedCancelledService && (b.service_name || '').trim().toLowerCase() === normalizedCancelledService)
                ? 0
                : 1;
        if (aServiceMatch !== bServiceMatch) return aServiceMatch - bServiceMatch;
        return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
    });

    const selected = eligible.slice(0, maxRecipients);
    const baseUrl = getAppBaseUrl();
    const salonPath = salon.slug ? `/salon/${salon.slug}` : `/salon/${salon.id}`;
    const prettyDate = new Intl.DateTimeFormat('sv-SE', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        timeZone: 'Europe/Stockholm',
    }).format(startTime);

    const notifiedIds: string[] = [];

    for (const entry of selected) {
        const targetService = entry.service_name || serviceName || 'Behandling';
        const bookingUrl = `${baseUrl}${salonPath}?booking=now&service=${encodeURIComponent(targetService)}`;

        try {
            await sendWaitlistSlotOpenedEmail(
                entry.customer_email,
                entry.customer_name,
                salon.name,
                targetService,
                prettyDate,
                timeStr,
                bookingUrl
            );
        } catch (emailErr) {
            console.error('[Smart Fill] Failed sending waitlist email to', entry.customer_email, emailErr);
        }

        await prisma.waitlistEntry.update({
            where: { id: entry.id },
            data: {
                status: 'notified',
                notified_at: new Date(),
            },
        });
        notifiedIds.push(entry.id);
    }

    return { notifiedCount: notifiedIds.length, notifiedIds };
}

/**
 * When a booking is confirmed, check if this customer was on the salon's waitlist
 * (waiting or recently notified) and record the recovered booking value!
 */
export async function markWaitlistConvertedIfMatched({
    salonId,
    customerEmail,
    appointmentId,
    totalPrice,
}: {
    salonId: string;
    customerEmail?: string | null;
    appointmentId: string;
    totalPrice?: number | null;
}): Promise<boolean> {
    const email = (customerEmail || '').trim().toLowerCase();
    if (!email || !salonId) return false;

    const cutoff72h = new Date(Date.now() - 72 * 60 * 60 * 1000);
    const match = await prisma.waitlistEntry.findFirst({
        where: {
            salon_id: salonId,
            customer_email: { equals: email, mode: 'insensitive' },
            OR: [
                { status: 'notified', notified_at: { gte: cutoff72h } },
                { status: 'waiting' },
            ],
        },
        orderBy: { notified_at: 'desc' },
    });

    if (!match) return false;

    await prisma.waitlistEntry.update({
        where: { id: match.id },
        data: {
            status: 'booked',
            booked_appointment_id: appointmentId,
            recovered_value: totalPrice && totalPrice > 0 ? totalPrice : null,
        },
    });
    return true;
}

export interface RebookCandidate {
    appointmentId: string;
    salonId: string;
    salonName: string;
    salonSlug: string;
    customerName: string;
    customerEmail: string;
    serviceName: string;
    intervalDays: number;
    lastVisitDate: string;
    daysSinceVisit: number;
}

/**
 * Finds customers whose completed service is approaching or slightly past its
 * recommended rebook interval and who do not already have an upcoming booking.
 */
export async function getDueRebookCandidates(salonId?: string): Promise<RebookCandidate[]> {
    const now = new Date();
    const lookbackMax = new Date(now.getTime() - 120 * 24 * 60 * 60 * 1000);

    const completedApts = await prisma.appointment.findMany({
        where: {
            ...(salonId ? { salon_id: salonId } : {}),
            status: 'completed',
            rebook_reminder_sent_at: null,
            customer_email: { not: null },
            start_time: { gte: lookbackMax, lt: now },
            service: {
                rebook_interval_days: { gt: 0 },
            },
        },
        include: {
            salon: { select: { id: true, name: true, slug: true } },
            service: { select: { name: true, rebook_interval_days: true } },
        },
        orderBy: { start_time: 'desc' },
    });

    if (completedApts.length === 0) return [];

    // Fetch all future active bookings for the relevant salons to exclude customers who already rebooked
    const salonIds = Array.from(new Set(completedApts.map((a) => a.salon_id).filter(Boolean))) as string[];
    const upcomingApts = await prisma.appointment.findMany({
        where: {
            salon_id: { in: salonIds },
            status: { in: ['confirmed', 'paid', 'pending'] },
            start_time: { gte: now },
            customer_email: { not: null },
        },
        select: { salon_id: true, customer_email: true },
    });

    const alreadyBookedKeys = new Set(
        upcomingApts.map((u) => `${u.salon_id}:${(u.customer_email || '').trim().toLowerCase()}`)
    );

    const seenKeys = new Set<string>();
    const candidates: RebookCandidate[] = [];

    for (const apt of completedApts) {
        if (!apt.salon_id || !apt.salon || !apt.customer_email || !apt.service?.rebook_interval_days) continue;
        const emailLower = apt.customer_email.trim().toLowerCase();
        if (emailLower.endsWith('@noemail.glowbook.se')) continue;

        const key = `${apt.salon_id}:${emailLower}`;
        if (seenKeys.has(key) || alreadyBookedKeys.has(key)) continue;

        const intervalDays = apt.service.rebook_interval_days;
        const daysSinceVisit = Math.floor((now.getTime() - new Date(apt.start_time).getTime()) / (1000 * 60 * 60 * 24));

        // Due window: from 5 days before recommended interval up to 21 days past it
        if (daysSinceVisit >= Math.max(7, intervalDays - 5) && daysSinceVisit <= intervalDays + 21) {
            seenKeys.add(key);
            candidates.push({
                appointmentId: apt.id,
                salonId: apt.salon_id,
                salonName: apt.salon.name,
                salonSlug: apt.salon.slug,
                customerName: apt.customer_name || 'Kund',
                customerEmail: apt.customer_email,
                serviceName: apt.service_name || apt.service.name || 'Behandling',
                intervalDays,
                lastVisitDate: new Date(apt.start_time).toISOString().split('T')[0],
                daysSinceVisit,
            });
        }
    }

    return candidates;
}

/**
 * Executes the rebooking reminder sweep (callable from daily cron OR manually from /provider/smart-fill).
 */
export async function runSmartRebookSweep(salonId?: string): Promise<{ sentCount: number; candidatesFound: number }> {
    const candidates = await getDueRebookCandidates(salonId);
    if (candidates.length === 0) {
        return { sentCount: 0, candidatesFound: 0 };
    }

    const baseUrl = getAppBaseUrl();
    let sentCount = 0;

    for (const c of candidates) {
        const bookingUrl = `${baseUrl}/salon/${c.salonSlug}?booking=now&service=${encodeURIComponent(c.serviceName)}`;
        try {
            await sendRebookReminderEmail(
                c.customerEmail,
                c.customerName,
                c.salonName,
                c.serviceName,
                c.intervalDays,
                bookingUrl
            );
            await prisma.appointment.update({
                where: { id: c.appointmentId },
                data: { rebook_reminder_sent_at: new Date() },
            });
            sentCount++;
        } catch (err) {
            console.error('[Smart Rebook] Failed sending reminder for appointment', c.appointmentId, err);
        }
    }

    return { sentCount, candidatesFound: candidates.length };
}
