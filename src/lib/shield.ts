import { prisma } from '@/lib/prisma';
import { stripe } from '@/lib/stripe';
import { sendCustomerBookingConfirmation, sendProviderBookingNotification } from '@/lib/email';
import { emitAvailabilityUpdate } from '@/lib/realtime';

export interface CustomerRiskSummary {
    cardGuaranteeEnabled: boolean;
    noShowFeePercent: number;
    prepayThreshold: number;
    noShowCount: number;
    completedCount: number;
    requiresPrepayment: boolean;
    hasStripeConnected: boolean;
}

export function resolveSalonCurrency(country?: string | null): 'sek' | 'nok' | 'dkk' | 'eur' {
    const c = (country || '').trim().toUpperCase();
    if (c === 'NO' || c === 'NORGE' || c === 'NORWAY') return 'nok';
    if (c === 'DK' || c === 'DANMARK' || c === 'DENMARK') return 'dkk';
    if (c === 'FI' || c === 'FINLAND') return 'eur';
    return 'sek';
}

/**
 * Evaluates a customer's no-show history for a salon and determines whether
 * prepayment or card guarantee (Glowbook Shield) is required.
 */
export async function getCustomerRiskSummary(
    salonId: string,
    email?: string | null
): Promise<CustomerRiskSummary> {
    const salon = await prisma.salon.findUnique({
        where: { id: salonId },
        select: {
            stripe_account_id: true,
            card_guarantee_enabled: true,
            no_show_fee_percent: true,
            prepay_no_show_threshold: true,
        },
    });

    const hasStripeConnected = Boolean(salon?.stripe_account_id);
    const cardGuaranteeEnabled = Boolean(salon?.card_guarantee_enabled && hasStripeConnected);
    const noShowFeePercent = salon?.no_show_fee_percent ?? 100;
    const prepayThreshold = salon?.prepay_no_show_threshold ?? 2;

    const normalizedEmail = (email || '').trim().toLowerCase();
    if (!normalizedEmail || !salon) {
        return {
            cardGuaranteeEnabled,
            noShowFeePercent,
            prepayThreshold,
            noShowCount: 0,
            completedCount: 0,
            requiresPrepayment: false,
            hasStripeConnected,
        };
    }

    const [noShowCount, completedCount] = await Promise.all([
        prisma.appointment.count({
            where: {
                salon_id: salonId,
                customer_email: { equals: normalizedEmail, mode: 'insensitive' },
                status: 'no_show',
            },
        }),
        prisma.appointment.count({
            where: {
                salon_id: salonId,
                customer_email: { equals: normalizedEmail, mode: 'insensitive' },
                status: 'completed',
            },
        }),
    ]);

    const requiresPrepayment =
        hasStripeConnected &&
        prepayThreshold > 0 &&
        noShowCount >= prepayThreshold;

    return {
        cardGuaranteeEnabled,
        noShowFeePercent,
        prepayThreshold,
        noShowCount,
        completedCount,
        requiresPrepayment,
        hasStripeConnected,
    };
}

/**
 * Idempotently finalizes a Stripe Checkout Session in `mode: 'setup'` (Glowbook Shield).
 * Called by both the Stripe webhook AND the client redirect sync endpoint so the
 * appointment is secured and confirmed immediately without duplicates.
 */
export async function finalizeCardGuaranteeSession({
    sessionId,
    appointmentId,
    salonId,
}: {
    sessionId: string;
    appointmentId?: string;
    salonId?: string;
}): Promise<{ success: boolean; alreadyFinalized?: boolean; appointment?: any; error?: string }> {
    let targetAppointmentId = appointmentId;
    let targetSalonId = salonId;

    if (!targetSalonId && targetAppointmentId) {
        const aptLookup = await prisma.appointment.findUnique({
            where: { id: targetAppointmentId },
            select: { salon_id: true },
        });
        targetSalonId = aptLookup?.salon_id || undefined;
    }

    if (!targetSalonId) {
        return { success: false, error: 'Salong saknas för kortgaranti.' };
    }

    const salon = await prisma.salon.findUnique({
        where: { id: targetSalonId },
        select: {
            id: true,
            name: true,
            stripe_account_id: true,
            is_rewards_enabled: true,
            message_templates: true,
            cancellation_window_hours: true,
            owner: { select: { email: true } },
        },
    });

    if (!salon?.stripe_account_id) {
        return { success: false, error: 'Salongen saknar aktivt Stripe-konto.' };
    }

    const checkoutSession = await stripe.checkout.sessions.retrieve(
        sessionId,
        { expand: ['setup_intent'] },
        { stripeAccount: salon.stripe_account_id }
    );

    if (checkoutSession.mode !== 'setup' || checkoutSession.status !== 'complete') {
        return { success: false, error: 'Kortgarantin är inte slutförd ännu.' };
    }

    targetAppointmentId = targetAppointmentId || checkoutSession.metadata?.appointmentId;
    if (!targetAppointmentId) {
        return { success: false, error: 'Boknings-ID saknas i Stripe-sessionen.' };
    }

    const existingApt = await prisma.appointment.findUnique({
        where: { id: targetAppointmentId },
    });

    if (!existingApt) {
        return { success: false, error: 'Bokningen hittades inte.' };
    }

    // Idempotency guard
    if (existingApt.card_guarantee_status === 'secured' && existingApt.status === 'confirmed') {
        return { success: true, alreadyFinalized: true, appointment: existingApt };
    }

    const setupIntentObj =
        typeof checkoutSession.setup_intent === 'string'
            ? await stripe.setupIntents.retrieve(
                checkoutSession.setup_intent,
                {},
                { stripeAccount: salon.stripe_account_id }
            )
            : checkoutSession.setup_intent;

    const paymentMethodId =
        typeof setupIntentObj?.payment_method === 'string'
            ? setupIntentObj.payment_method
            : setupIntentObj?.payment_method?.id || null;

    const stripeCustomerId =
        typeof checkoutSession.customer === 'string'
            ? checkoutSession.customer
            : checkoutSession.customer?.id ||
              (typeof setupIntentObj?.customer === 'string'
                  ? setupIntentObj.customer
                  : setupIntentObj?.customer?.id || existingApt.stripe_customer_id || null);

    if (!paymentMethodId) {
        return { success: false, error: 'Kunde inte verifiera sparad betalningsmetod hos Stripe.' };
    }

    const updatedApt = await prisma.appointment.update({
        where: { id: targetAppointmentId },
        data: {
            status: 'confirmed',
            payment_method: 'Kortgaranti (Betala på plats)',
            payment_id: sessionId,
            stripe_customer_id: stripeCustomerId,
            stripe_payment_method_id: paymentMethodId,
            card_guarantee_status: 'secured',
        },
    });

    // Send confirmation emails (non-blocking)
    const bookingDateStr = new Date(updatedApt.start_time).toLocaleDateString('sv-SE', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        timeZone: 'Europe/Stockholm',
    });
    const startTimeStr = new Date(updatedApt.start_time).toLocaleTimeString('sv-SE', {
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'Europe/Stockholm',
    });

    let messageTemplates: any = null;
    if (salon.message_templates) {
        try {
            messageTemplates =
                typeof salon.message_templates === 'string'
                    ? JSON.parse(salon.message_templates)
                    : salon.message_templates;
        } catch {}
    }

    if (updatedApt.customer_email) {
        try {
            await sendCustomerBookingConfirmation(
                updatedApt.customer_email,
                updatedApt.customer_name || 'Kund',
                salon.name,
                updatedApt.service_name || 'Behandling',
                bookingDateStr,
                startTimeStr,
                `${Number(updatedApt.total_price || 0)} SEK (Kortgaranti - 0 kr draget idag)`,
                updatedApt.id,
                messageTemplates,
                {
                    pointsEarned: 0,
                    isRegistered: Boolean(updatedApt.customer_id),
                    salonHasRewards: Boolean(salon.is_rewards_enabled),
                },
                salon.cancellation_window_hours ?? 24
            );
        } catch (err) {
            console.error('[Shield] Failed sending customer confirmation email:', err);
        }
    }

    if (salon.owner?.email) {
        try {
            await sendProviderBookingNotification(
                salon.owner.email,
                salon.name,
                updatedApt.customer_name || 'Kund',
                updatedApt.customer_email || '',
                updatedApt.service_name || 'Behandling',
                bookingDateStr,
                startTimeStr,
                'Kortgaranti (Glowbook Shield)'
            );
        } catch (err) {
            console.error('[Shield] Failed sending provider notification email:', err);
        }
    }

    emitAvailabilityUpdate(salon.id, { salonId: salon.id });

    return { success: true, alreadyFinalized: false, appointment: updatedApt };
}
