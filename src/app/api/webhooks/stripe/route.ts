
import { NextResponse } from 'next/server';
import { headers } from 'next/headers';
import { stripe } from '@/lib/stripe';
import { calculateMembershipPrice, normalizeDuration } from '@/lib/pricing';
import { resend } from '@/lib/resend';
import { prisma } from '@/lib/prisma';
import { 
    sendProviderWelcomeEmail, 
    sendProviderReceiptEmail,
    sendCustomerBookingConfirmation,
    sendProviderBookingNotification,
    sendCancellationEmail,
    sendGiftCardUsageEmail
} from '@/lib/email';
import { finalizeCardGuaranteeSession } from '@/lib/shield';

// Rebuild trigger: apply updated Vercel environment variables

// Bullseye: Core Gift Card Generation Logic
function generateCode(): string {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const seg1 = Array.from({ length: 4 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
    const seg2 = Array.from({ length: 4 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
    return `GLOW-${seg1}-${seg2}`;
}

export async function POST(req: Request) {
    const body = await req.text();
    const signature = (await headers()).get('stripe-signature') as string;

    const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET || '';
    const connectSecret = process.env.STRIPE_CONNECT_WEBHOOK_SECRET || '';

    let event;

    try {
        event = stripe.webhooks.constructEvent(body, signature, webhookSecret);
    } catch (err: any) {
        if (connectSecret) {
            try {
                event = stripe.webhooks.constructEvent(body, signature, connectSecret);
            } catch (connectErr: any) {
                console.error(`Connect Webhook signature verification failed: ${connectErr.message}`);
                return NextResponse.json({ error: 'Webhook Error' }, { status: 400 });
            }
        } else {
            console.error(`Webhook signature verification failed: ${err.message}`);
            return NextResponse.json({ error: 'Webhook Error' }, { status: 400 });
        }
    }

    const session = event.data.object as any;

    // Handle Checkout Completed
    if (event.type === 'checkout.session.completed') {
        const type = session.metadata?.type;

        // Handle Glowbook Shield Card Guarantee SetupIntent completion
        if (type === 'card_guarantee' || session.mode === 'setup') {
            try {
                await finalizeCardGuaranteeSession({
                    sessionId: session.id,
                    appointmentId: session.metadata?.appointmentId,
                    salonId: session.metadata?.salonId,
                });
            } catch (shieldErr) {
                console.error('[Webhook] Failed finalizing card guarantee session:', shieldErr);
            }
            return NextResponse.json({ received: true });
        }

        // 🎯 BULLSEYE: Handle Gift Card Payment Success
        if (type === 'giftcard') {
            const { recipientEmail, recipientName, senderName, message, amount, currency: metaCurrency } = session.metadata;
            const cardCurrency = (metaCurrency || session.currency || 'SEK').toUpperCase();
            const code = generateCode();
            const expiresAt = new Date();
            expiresAt.setFullYear(expiresAt.getFullYear() + 2);

            // 1. Save to Database (Admin bypass)
            try {
                await prisma.giftCard.create({
                    data: {
                        code,
                        value: parseFloat(amount),
                        currency: cardCurrency,
                        remaining_balance: parseFloat(amount),
                        recipient_name: recipientName,
                        recipient_email: recipientEmail,
                        sender_name: senderName,
                        message: message,
                        expires_at: expiresAt,
                        status: 'active'
                    }
                });
            } catch (dbError) {
                console.error('DB Error saving gift card:', dbError);
            }

            // 2. Send Email via Resend
            try {
                const emailPayload = {
                    to: recipientEmail,
                    subject: `Ett presentkort från ${senderName}!`,
                    html: `
                        <div style="font-family: sans-serif; max-width: 600px; margin: auto; padding: 20px; border: 1px solid #eee; border-radius: 20px;">
                            <h2 style="color: #c5a059;">Glowbook</h2>
                            <p>Hej ${recipientName},</p>
                            <p>${senderName} har skickat ett digitalt presentkort till dig!</p>
                            <div style="background: #000; color: #fff; padding: 40px; text-align: center; border-radius: 20px; margin: 20px 0;">
                                <h1 style="font-size: 48px; margin: 0;">${amount} ${cardCurrency}</h1>
                                <p style="color: #c5a059; font-family: monospace; font-size: 24px; letter-spacing: 2px;">${code}</p>
                            </div>
                            <p><em>"${message || ''}"</em></p>
                            <p style="font-size: 12px; color: #999;">Giltigt till ${expiresAt.toLocaleDateString('sv-SE')} hos alla Glowbook-anslutna salonger.</p>
                            <hr />
                            <a href="${process.env.NEXT_PUBLIC_APP_URL}/giftcards" style="display: inline-block; padding: 10px 20px; background: #c5a059; color: #fff; text-decoration: none; border-radius: 10px;">Lös in här</a>
                        </div>
                    `
                };

                try {
                    // Try sending with standard verified domain
                    await resend.emails.send({
                        from: 'Glowbook <noreply@glowbook.se>',
                        ...emailPayload
                    });
                } catch (firstTryErr) {
                    console.warn('Failed to send email with glowbook.se domain, trying onboarding@resend.dev sandbox fallback:', firstTryErr);
                    // Try sending with sandbox fallback
                    await resend.emails.send({
                        from: 'Glowbook <onboarding@resend.dev>',
                        ...emailPayload
                    });
                }
            } catch (mailError) {
                console.error('Mail Error after both attempts:', mailError);
            }
        }

        // 📅 Handle Appointment Booking Payment Success
        if (type === 'booking') {
            const appointmentId = session.metadata?.appointmentId;
            const salonId = session.metadata?.salonId;
            const customerEmail = session.customer_details?.email;
            const amount = (session.amount_total || 0) / 100; // in SEK
            const points = Math.floor(amount / 10) * 5;

            if (!appointmentId) {
                return NextResponse.json({ received: true });
            }

            // Idempotency guard against duplicate Stripe webhook deliveries
            const existingApt = await prisma.appointment.findUnique({
                where: { id: appointmentId },
                select: { status: true }
            });
            if (!existingApt || existingApt.status === 'paid' || existingApt.status === 'completed') {
                return NextResponse.json({ received: true });
            }

            // 1. Retrieve the actual payment method from Stripe PaymentIntent
            let paymentMethod = 'stripe';
            if (session.payment_intent && salonId) {
                try {
                    const salon = await prisma.salon.findUnique({
                        where: { id: salonId },
                        select: { stripe_account_id: true }
                    });
                    if (salon?.stripe_account_id) {
                        const paymentIntent = await stripe.paymentIntents.retrieve(
                            session.payment_intent as string,
                            { expand: ['payment_method'] },
                            { stripeAccount: salon.stripe_account_id }
                        );
                        if (paymentIntent.payment_method && typeof paymentIntent.payment_method !== 'string') {
                            paymentMethod = paymentIntent.payment_method.type; // e.g. 'card', 'klarna'
                        }
                    }
                } catch (retrieveErr) {
                    console.error('[Webhook] Failed to retrieve PaymentIntent:', retrieveErr);
                }
            }

            // 2. Update Appointment Status
            const appointment = await prisma.appointment.update({
                where: { id: appointmentId },
                data: { 
                    status: 'paid', 
                    payment_id: session.id,
                    payment_method: paymentMethod
                },
                include: {
                    salon: {
                        select: {
                            id: true,
                            name: true,
                            is_rewards_enabled: true,
                            message_templates: true,
                            cancellation_window_hours: true,
                            stripe_account_id: true,
                            owner: {
                                select: { email: true }
                            }
                        }
                    }
                }
            });

            // 2. Send Booking Confirmation Emails
            if (appointment) {
                const bookingDateStr = appointment.booking_date
                    ? new Date(appointment.booking_date).toLocaleDateString('sv-SE', {
                        weekday: 'long',
                        year: 'numeric',
                        month: 'long',
                        day: 'numeric',
                        timeZone: 'Europe/Stockholm'
                      })
                    : appointment.start_time.toLocaleDateString('sv-SE', {
                        weekday: 'long',
                        year: 'numeric',
                        month: 'long',
                        day: 'numeric',
                        timeZone: 'Europe/Stockholm'
                      });
                    
                const startTimeStr = appointment.start_time.toLocaleTimeString('sv-SE', {
                    hour: '2-digit',
                    minute: '2-digit',
                    timeZone: 'Europe/Stockholm'
                });

                const salonName = appointment.salon?.name || 'Salongen';
                const providerEmail = appointment.salon?.owner?.email || '';

                let messageTemplates: any = null;
                if (appointment.salon?.message_templates) {
                    messageTemplates = typeof appointment.salon.message_templates === 'string'
                        ? JSON.parse(appointment.salon.message_templates)
                        : appointment.salon.message_templates;
                }

                // Check if customer actually has a registered account (password_hash exists) vs guest booking profile
                let isCustomerRegistered = false;
                if (appointment.customer_email) {
                    try {
                        const existingProfile = await prisma.profile.findUnique({
                            where: { email: appointment.customer_email },
                            select: { id: true, password_hash: true }
                        });
                        isCustomerRegistered = Boolean(existingProfile?.password_hash);
                    } catch { }
                }

                // Send Customer Booking Confirmation with Loyalty Callout
                if (appointment.customer_email) {
                    try {
                        await sendCustomerBookingConfirmation(
                            appointment.customer_email,
                            appointment.customer_name || 'Kund',
                            salonName,
                            appointment.service_name || 'Behandling',
                            bookingDateStr,
                            startTimeStr,
                            `${appointment.total_price || amount} SEK`,
                            appointment.id,
                            messageTemplates,
                            {
                                pointsEarned: points,
                                isRegistered: isCustomerRegistered,
                                salonHasRewards: !!appointment.salon?.is_rewards_enabled
                            },
                            appointment.salon?.cancellation_window_hours ?? 24
                        );
                        console.log(`[Webhook] Booking confirmation email sent to customer: ${appointment.customer_email}`);
                    } catch (err) {
                        console.error('[Webhook] Failed to send customer booking confirmation email:', err);
                    }
                }

                // Send Provider Booking Notification
                if (providerEmail) {
                    try {
                        await sendProviderBookingNotification(
                            providerEmail,
                            salonName,
                            appointment.customer_name || 'Kund',
                            appointment.customer_email || '',
                            appointment.service_name || 'Behandling',
                            bookingDateStr,
                            startTimeStr,
                            appointment.payment_method || 'stripe'
                        );
                        console.log(`[Webhook] Booking notification email sent to provider: ${providerEmail}`);
                    } catch (err) {
                        console.error('[Webhook] Failed to send provider booking notification email:', err);
                    }
                }
            }

            // 3. Deduct Gift Card balance if applied in checkout metadata
            const metaGiftCardCode = session.metadata?.giftCardCode;
            const metaGiftCardDiscount = Number(session.metadata?.giftCardDiscount || 0);
            if (metaGiftCardCode && metaGiftCardDiscount > 0) {
                try {
                    const normalizedCode = metaGiftCardCode.trim().toUpperCase();
                    const gcRes = await prisma.$transaction(async (tx) => {
                        const card = await tx.giftCard.findUnique({ where: { code: normalizedCode } });
                        if (!card || card.status !== 'active') return null;
                        const cur = Number(card.remaining_balance);
                        const deduct = Math.min(cur, metaGiftCardDiscount);
                        if (deduct <= 0) return null;
                        const next = Math.max(0, cur - deduct);
                        const updated = await tx.giftCard.update({
                            where: { id: card.id },
                            data: { remaining_balance: next, status: next <= 0 ? 'used' : 'active' }
                        });
                        return { updated, deduct, next };
                    });
                    if (gcRes?.updated.recipient_email) {
                        await sendGiftCardUsageEmail(
                            gcRes.updated.recipient_email,
                            gcRes.updated.recipient_name || 'mottagare',
                            appointment.salon?.name || 'en av våra anslutna salonger',
                            gcRes.deduct,
                            gcRes.updated.code,
                            gcRes.next
                        );
                    }

                    // Transfer the gift card redeemed portion to the salon's connected Stripe account
                    if (gcRes && gcRes.deduct > 0 && appointment.salon?.stripe_account_id) {
                        try {
                            const transferAmountOre = Math.round(Number(gcRes.deduct) * 100);
                            const isoCurrency = (session.currency || 'sek').toLowerCase();
                            const transfer = await stripe.transfers.create({
                                amount: transferAmountOre,
                                currency: isoCurrency,
                                destination: appointment.salon.stripe_account_id,
                                description: `Glowbook Presentkort (delbetalning): ${appointment.service_name || 'Bokning'} (${appointment.id})`,
                                metadata: {
                                    appointmentId: appointment.id,
                                    giftCardCode: gcRes.updated.code,
                                    salonId: appointment.salon?.id || '',
                                    customerEmail: appointment.customer_email || ''
                                }
                            });
                            console.log(`[Webhook Stripe Transfer] Transferred gift card portion ${gcRes.deduct} ${isoCurrency.toUpperCase()} to salon ${appointment.salon.stripe_account_id}. Transfer ID: ${transfer.id}`);
                        } catch (transferErr: any) {
                            console.error('[Webhook Stripe Transfer] Failed to transfer gift card portion to salon:', transferErr?.message || transferErr);
                        }
                    }
                } catch (gcErr) {
                    console.error('[Webhook] Failed deducting giftcard balance:', gcErr);
                }
            }

            // 4. Resolve customer profile & process Loyalty Spend / Earn
            const lookupEmail = appointment.customer_email || customerEmail;
            let customerProfileId = appointment.customer_id || session.metadata?.customerId || null;
            if (!customerProfileId && lookupEmail) {
                const profile = await prisma.profile.findFirst({
                    where: { email: { equals: lookupEmail, mode: 'insensitive' } },
                    select: { id: true }
                });
                customerProfileId = profile?.id || null;
            }

            if (customerProfileId && salonId) {
                // 4a. Deduct redeemed Glowpoints now that Stripe payment succeeded
                const rewardPointsCost = Math.floor(Number(session.metadata?.rewardPointsCost || 0));
                if (rewardPointsCost > 0) {
                    try {
                        await prisma.$transaction(async (tx) => {
                            const bal = await tx.loyaltyBalance.findUnique({
                                where: { profile_id_salon_id: { profile_id: customerProfileId!, salon_id: salonId } }
                            });
                            if (bal && (bal.current_points ?? 0) > 0) {
                                const nextPts = Math.max(0, (bal.current_points ?? 0) - rewardPointsCost);
                                await tx.loyaltyBalance.update({
                                    where: { id: bal.id },
                                    data: { current_points: nextPts, updated_at: new Date() }
                                });
                                await tx.pointTransaction.create({
                                    data: {
                                        profile_id: customerProfileId!,
                                        salon_id: salonId,
                                        type: 'spent',
                                        amount: rewardPointsCost,
                                        description: `Inlösen: ${session.metadata?.rewardLabel || 'Rabatt'} via Stripe-bokning`
                                    }
                                });
                            }
                        });
                    } catch (spendErr) {
                        console.error('[Webhook] Failed deducting spent Glowpoints:', spendErr);
                    }
                }

                // 4b. Award Loyalty Points only if salon has rewards enabled
                if (appointment.salon?.is_rewards_enabled && points > 0) {
                    await prisma.profile.update({
                        where: { id: customerProfileId },
                        data: { total_points_earned: { increment: points } }
                    });

                    await prisma.loyaltyBalance.upsert({
                        where: { profile_id_salon_id: { profile_id: customerProfileId, salon_id: salonId } },
                        update: {
                            current_points: { increment: points },
                            total_earned: { increment: points }
                        },
                        create: {
                            profile_id: customerProfileId,
                            salon_id: salonId,
                            current_points: points,
                            total_earned: points
                        }
                    });

                    await prisma.pointTransaction.create({
                        data: {
                            profile_id: customerProfileId,
                            salon_id: salonId,
                            type: 'earned',
                            amount: points,
                            description: 'Bokning via Glowbook'
                        }
                    });
                }
            }
        }
    }

    // 💎 Handle Subscription Success / Initial Activation
    if (event.type === 'checkout.session.completed' && session.mode === 'subscription') {
        const salonId = session.metadata?.salonId;
        const tier = session.metadata?.tier || 'pro';
        const durationNum = normalizeDuration(session.metadata?.duration);
        const customerId = session.customer;
        const subscriptionId = session.subscription;
        const resolvedStatus = session.amount_total === 0 ? 'trialing' : 'active';

        if (salonId) {
            const existingSalon = await prisma.salon.findUnique({
                where: { id: salonId },
                select: { stripe_subscription_id: true }
            });
            const alreadySynced = Boolean(subscriptionId && existingSalon?.stripe_subscription_id === subscriptionId);

            const updatedSalon = await prisma.salon.update({
                where: { id: salonId },
                data: { 
                    subscription_status: resolvedStatus,
                    membership_tier: tier ? tier.toLowerCase() : undefined,
                    duration: durationNum,
                    stripe_customer_id: customerId as string,
                    stripe_subscription_id: subscriptionId as string
                },
                include: { owner: true }
            });

            console.log(`[Webhook] Salon ${salonId} ${resolvedStatus} (${durationNum}m). Owner: ${updatedSalon.owner?.email}`);

            // Send Welcome and Receipt emails to the provider if not already sent by sync-session
            if (!alreadySynced && updatedSalon.owner?.email) {
                const firstName = updatedSalon.owner.first_name || updatedSalon.name || 'Utförare';
                
                // 1. Send Welcome Email
                try {
                    await sendProviderWelcomeEmail(updatedSalon.owner.email, firstName);
                    console.log(`[Webhook] Welcome email sent to ${updatedSalon.owner.email}`);
                } catch (err) {
                    console.error('[Webhook] Failed to send welcome email:', err);
                }

                // 2. Send Receipt Email using exact tier + duration pricing
                const pricing = calculateMembershipPrice(tier, durationNum);

                try {
                    await sendProviderReceiptEmail(
                        updatedSalon.owner.email,
                        firstName,
                        updatedSalon.name,
                        tier,
                        pricing.total,
                        'SEK'
                    );
                    console.log(`[Webhook] Receipt email sent to ${updatedSalon.owner.email}`);
                } catch (err) {
                    console.error('[Webhook] Failed to send receipt email:', err);
                }
            }
        }
    }

    if (event.type === 'invoice.paid') {
        const customerId = session.customer;
        const subscriptionId = session.subscription;
        
        // Find salon by customer ID or subscription ID
        const salons = await prisma.salon.findMany({ 
            where: { 
                OR: [
                    { stripe_customer_id: customerId as string },
                    { stripe_subscription_id: subscriptionId as string }
                ]
            } 
        });

        for (const salon of salons) {
            await prisma.salon.update({
                where: { id: salon.id },
                data: { subscription_status: 'active' }
            });
        }
    }

    // 🔴 Handle Subscription Failure / Deactivation
    if (event.type === 'invoice.payment_failed') {
        const customerId = session.customer;
        const salons = await prisma.salon.findMany({ where: { stripe_customer_id: customerId as string } });
        for (const salon of salons) {
            await prisma.salon.update({
                where: { id: salon.id },
                data: { subscription_status: 'past_due' }
            });
        }
    }

    if (event.type === 'customer.subscription.deleted') {
        const subscriptionId = session.id;
        const salons = await prisma.salon.findMany({
            where: { stripe_subscription_id: subscriptionId as string },
            include: { owner: true }
        });
        for (const salon of salons) {
            await prisma.salon.update({
                where: { id: salon.id },
                data: { subscription_status: 'canceled', membership_tier: 'bas' }
            });
            if (salon.owner?.email) {
                try {
                    await sendCancellationEmail(
                        salon.owner.email,
                        salon.owner.first_name || salon.name,
                        salon.name
                    );
                    console.log(`[Webhook] Sent farewell email to ${salon.owner.email} for salon ${salon.name}`);
                } catch (emailErr) {
                    console.error('[Webhook] Failed to send cancellation email via webhook:', emailErr);
                }
            }
        }
    }

    if (event.type === 'customer.subscription.updated') {
        const subscription = event.data.object as any;
        const subscriptionId = subscription.id;
        const status = subscription.status;
        
        // Update status for any salon linked to this subscription
        const salons = await prisma.salon.findMany({ where: { stripe_subscription_id: subscriptionId as string } });
        for (const salon of salons) {
            await prisma.salon.update({
                where: { id: salon.id },
                data: { subscription_status: status }
            });
        }
    }

    return NextResponse.json({ received: true });
}
