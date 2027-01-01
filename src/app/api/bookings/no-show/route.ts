import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { stripe } from '@/lib/stripe';
import { requireSalonAccess } from '@/lib/session';
import { resolveSalonCurrency } from '@/lib/shield';
import { sendCustomerNoShowEmail } from '@/lib/email';
import { emitAvailabilityUpdate } from '@/lib/realtime';

export async function POST(req: Request) {
    try {
        const { appointmentId, chargeFee = true, customFeePercent } = await req.json();

        if (!appointmentId) {
            return NextResponse.json({ error: 'Boknings-ID saknas.' }, { status: 400 });
        }

        const appointment = await prisma.appointment.findUnique({
            where: { id: appointmentId },
            include: {
                salon: {
                    select: {
                        id: true,
                        name: true,
                        country: true,
                        stripe_account_id: true,
                        no_show_fee_percent: true,
                        is_rewards_enabled: true,
                    },
                },
            },
        });

        if (!appointment || !appointment.salon_id || !appointment.salon) {
            return NextResponse.json({ error: 'Bokningen hittades inte.' }, { status: 404 });
        }

        const auth = await requireSalonAccess(appointment.salon_id, req);
        if (auth.error) return auth.error;

        if (appointment.status === 'no_show') {
            return NextResponse.json({ error: 'Bokningen är redan markerad som No-Show.' }, { status: 400 });
        }

        if (appointment.status === 'cancelled') {
            return NextResponse.json({ error: 'En avbokad tid kan inte markeras som No-Show.' }, { status: 400 });
        }

        const feePercent =
            customFeePercent !== undefined && !Number.isNaN(Number(customFeePercent))
                ? Math.min(100, Math.max(0, Number(customFeePercent)))
                : (appointment.salon.no_show_fee_percent ?? 100);

        const basePrice = Number(appointment.total_price || 0);
        const computedChargeAmount = Math.round((basePrice * feePercent) / 100);

        let chargedAmount = 0;
        let paymentIntentId: string | null = null;
        let nextGuaranteeStatus = appointment.card_guarantee_status || 'none';
        let chargeErrorMessage: string | null = null;

        // Execute off-session Stripe charge if requested and card guarantee is secured
        if (
            chargeFee &&
            computedChargeAmount > 0 &&
            appointment.card_guarantee_status === 'secured' &&
            appointment.stripe_customer_id &&
            appointment.stripe_payment_method_id &&
            appointment.salon.stripe_account_id
        ) {
            const currency = resolveSalonCurrency(appointment.salon.country);
            try {
                const pi = await stripe.paymentIntents.create(
                    {
                        amount: Math.round(computedChargeAmount * 100),
                        currency,
                        customer: appointment.stripe_customer_id,
                        payment_method: appointment.stripe_payment_method_id,
                        off_session: true,
                        confirm: true,
                        description: `No-Show-avgift (${feePercent}%): ${appointment.service_name || 'Behandling'} @ ${appointment.salon.name}`,
                        metadata: {
                            type: 'no_show_fee',
                            appointmentId: appointment.id,
                            salonId: appointment.salon.id,
                            feePercent: String(feePercent),
                        },
                    },
                    {
                        stripeAccount: appointment.salon.stripe_account_id,
                        idempotencyKey: `noshow_${appointment.id}`,
                    }
                );

                if (pi.status === 'succeeded') {
                    chargedAmount = computedChargeAmount;
                    paymentIntentId = pi.id;
                    nextGuaranteeStatus = 'charged';
                } else {
                    nextGuaranteeStatus = 'charge_failed';
                    chargeErrorMessage = `Betalningen kunde inte slutföras automatiskt (status: ${pi.status}).`;
                }
            } catch (stripeErr: any) {
                console.error('[No-Show Charge] Stripe off-session charge failed:', stripeErr);
                nextGuaranteeStatus = 'charge_failed';
                chargeErrorMessage =
                    stripeErr?.code === 'authentication_required'
                        ? 'Kundens bank kräver extra verifiering för debitering. No-Show är ändå registrerad i kundhistoriken.'
                        : stripeErr?.message || 'Kortet nekades vid debitering. No-Show är ändå registrerad i kundhistoriken.';
            }
        }

        const updatedAppointment = await prisma.appointment.update({
            where: { id: appointment.id },
            data: {
                status: 'no_show',
                no_show_marked_at: new Date(),
                card_guarantee_status: nextGuaranteeStatus,
                ...(chargedAmount > 0 ? { no_show_charged_amount: chargedAmount } : {}),
                ...(paymentIntentId ? { no_show_payment_intent_id: paymentIntentId } : {}),
            },
        });

        // Update SalonCustomer no-show counter
        const normalizedEmail = (appointment.customer_email || '').trim().toLowerCase();
        if (normalizedEmail) {
            try {
                const existingCustomer = await prisma.salonCustomer.findFirst({
                    where: {
                        salon_id: appointment.salon_id,
                        email: { equals: normalizedEmail, mode: 'insensitive' },
                    },
                });
                if (existingCustomer) {
                    await prisma.salonCustomer.update({
                        where: { id: existingCustomer.id },
                        data: { no_show_count: { increment: 1 } },
                    });
                } else {
                    const nameParts = (appointment.customer_name || 'Kund').trim().split(' ');
                    await prisma.salonCustomer.create({
                        data: {
                            salon_id: appointment.salon_id,
                            profile_id: appointment.customer_id || null,
                            first_name: nameParts[0] || 'Kund',
                            last_name: nameParts.slice(1).join(' ') || null,
                            email: normalizedEmail,
                            phone: appointment.customer_phone || null,
                            no_show_count: 1,
                            source: 'booking',
                        },
                    });
                }
            } catch (custErr) {
                console.error('[No-Show] Failed updating SalonCustomer no_show_count:', custErr);
            }
        }

        // Revert any loyalty points earned on this booking (Policy: No-shows earn 0 points)
        if (appointment.salon.is_rewards_enabled && basePrice > 0) {
            const pointsToRevert = Math.floor(basePrice / 10) * 5;
            if (pointsToRevert > 0) {
                try {
                    const customerProfile = normalizedEmail
                        ? await prisma.profile.findFirst({
                            where: { email: { equals: normalizedEmail, mode: 'insensitive' } },
                        })
                        : appointment.customer_id
                            ? await prisma.profile.findUnique({ where: { id: appointment.customer_id } })
                            : null;

                    if (customerProfile) {
                        const balance = await prisma.loyaltyBalance.findUnique({
                            where: {
                                profile_id_salon_id: {
                                    profile_id: customerProfile.id,
                                    salon_id: appointment.salon_id,
                                },
                            },
                        });
                        if (balance) {
                            await prisma.loyaltyBalance.update({
                                where: { id: balance.id },
                                data: {
                                    current_points: Math.max(0, (balance.current_points || 0) - pointsToRevert),
                                    total_earned: Math.max(0, (balance.total_earned || 0) - pointsToRevert),
                                    updated_at: new Date(),
                                },
                            });
                        }
                        await prisma.profile.update({
                            where: { id: customerProfile.id },
                            data: {
                                total_points_earned: Math.max(0, (customerProfile.total_points_earned || 0) - pointsToRevert),
                            },
                        });
                        await prisma.pointTransaction.create({
                            data: {
                                profile_id: customerProfile.id,
                                salon_id: appointment.salon_id,
                                amount: -pointsToRevert,
                                type: 'no_show',
                                description: `Uteblivet besök (No-Show): ${appointment.service_name || 'Behandling'} (-${pointsToRevert} poäng)`,
                            },
                        });
                    }
                } catch (loyaltyErr) {
                    console.error('[No-Show] Failed reverting loyalty points:', loyaltyErr);
                }
            }
        }

        // Notify customer via email
        if (appointment.customer_email) {
            const bookingDateStr = new Date(appointment.start_time).toLocaleDateString('sv-SE', {
                weekday: 'long',
                year: 'numeric',
                month: 'long',
                day: 'numeric',
                timeZone: 'Europe/Stockholm',
            });
            const startTimeStr = new Date(appointment.start_time).toLocaleTimeString('sv-SE', {
                hour: '2-digit',
                minute: '2-digit',
                timeZone: 'Europe/Stockholm',
            });
            try {
                await sendCustomerNoShowEmail(
                    appointment.customer_email,
                    appointment.customer_name || 'Kund',
                    appointment.salon.name,
                    appointment.service_name || 'Behandling',
                    bookingDateStr,
                    startTimeStr,
                    chargedAmount > 0 ? chargedAmount : undefined,
                    appointment.currency || 'SEK'
                );
            } catch (emailErr) {
                console.error('[No-Show] Failed sending customer no-show email:', emailErr);
            }
        }

        emitAvailabilityUpdate(appointment.salon_id, { salonId: appointment.salon_id });

        return NextResponse.json({
            success: true,
            status: 'no_show',
            charged: chargedAmount > 0,
            chargedAmount,
            cardGuaranteeStatus: nextGuaranteeStatus,
            chargeError: chargeErrorMessage,
            appointment: updatedAppointment,
            message:
                chargedAmount > 0
                    ? `No-Show registrerad och ${chargedAmount} ${appointment.currency || 'SEK'} debiterades automatiskt via kortgaranti.`
                    : chargeErrorMessage
                        ? `No-Show registrerad. ${chargeErrorMessage}`
                        : 'Bokningen har markerats som No-Show och lagts till i kundens historik.',
        });
    } catch (error: any) {
        console.error('[API /bookings/no-show] Error:', error);
        return NextResponse.json(
            { error: error?.message || 'Internt serverfel vid registrering av No-Show.' },
            { status: 500 }
        );
    }
}
