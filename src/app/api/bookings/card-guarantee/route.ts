import { NextResponse } from 'next/server';
import { stripe } from '@/lib/stripe';
import { prisma } from '@/lib/prisma';
import { resolveSalonCurrency } from '@/lib/shield';

export async function POST(req: Request) {
    try {
        const {
            appointmentId,
            salonId,
            serviceName,
            customerEmail,
            customerName,
        } = await req.json();

        if (!appointmentId || !salonId) {
            return NextResponse.json({ error: 'appointmentId och salonId krävs.' }, { status: 400 });
        }

        const [salon, appointment] = await Promise.all([
            prisma.salon.findUnique({
                where: { id: salonId },
                select: {
                    id: true,
                    name: true,
                    country: true,
                    stripe_account_id: true,
                    card_guarantee_enabled: true,
                    no_show_fee_percent: true,
                },
            }),
            prisma.appointment.findUnique({
                where: { id: appointmentId },
                select: { id: true, salon_id: true, customer_email: true, customer_name: true, total_price: true },
            }),
        ]);

        if (!salon?.stripe_account_id) {
            return NextResponse.json({ error: 'Salongen har inte kopplat Stripe för kortgaranti.' }, { status: 400 });
        }

        if (!appointment || appointment.salon_id !== salon.id) {
            return NextResponse.json({ error: 'Bokningen hittades inte.' }, { status: 404 });
        }

        const targetEmail = (customerEmail || appointment.customer_email || '').trim().toLowerCase();
        const targetName = (customerName || appointment.customer_name || 'Kund').trim();

        // Create or reuse a Stripe Customer on the salon's connected account so the card is attached for off-session no-show charges
        let stripeCustomerId: string | undefined;
        if (targetEmail) {
            try {
                const existingCustomers = await stripe.customers.list(
                    { email: targetEmail, limit: 1 },
                    { stripeAccount: salon.stripe_account_id }
                );
                if (existingCustomers.data.length > 0) {
                    stripeCustomerId = existingCustomers.data[0].id;
                }
            } catch {}
        }

        if (!stripeCustomerId) {
            const createdCustomer = await stripe.customers.create(
                {
                    email: targetEmail || undefined,
                    name: targetName,
                    metadata: {
                        glowbookSalonId: salon.id,
                        source: 'glowbook_shield',
                    },
                },
                { stripeAccount: salon.stripe_account_id }
            );
            stripeCustomerId = createdCustomer.id;
        }

        let baseUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://glowbook.se';
        if (!baseUrl.startsWith('https://')) {
            baseUrl = baseUrl.replace(/^http:\/\//, 'https://');
            if (!baseUrl.startsWith('https://')) baseUrl = 'https://' + baseUrl;
        }
        if (baseUrl.includes('localhost')) baseUrl = 'https://glowbook.se';

        const currency = resolveSalonCurrency(salon.country);
        const feePercent = salon.no_show_fee_percent ?? 100;

        const session = await stripe.checkout.sessions.create(
            {
                mode: 'setup',
                currency,
                customer: stripeCustomerId,
                payment_method_types: ['card'],
                custom_text: {
                    submit: {
                        message: `0 kr dras idag. Kortet sparas enbart som kortgaranti för ${serviceName || 'din behandling'} hos ${salon.name} (vid uteblivet besök debiteras ${feePercent} %).`,
                    },
                },
                setup_intent_data: {
                    metadata: {
                        type: 'card_guarantee',
                        appointmentId: appointment.id,
                        salonId: salon.id,
                    },
                },
                metadata: {
                    type: 'card_guarantee',
                    appointmentId: appointment.id,
                    salonId: salon.id,
                    customerEmail: targetEmail,
                },
                success_url: `${baseUrl}/salon/${salon.id}?guarantee_success=true&appointment_id=${appointment.id}&session_id={CHECKOUT_SESSION_ID}`,
                cancel_url: `${baseUrl}/salon/${salon.id}?booking_canceled=true&appointment_id=${appointment.id}`,
            },
            { stripeAccount: salon.stripe_account_id }
        );

        await prisma.appointment.update({
            where: { id: appointment.id },
            data: {
                stripe_customer_id: stripeCustomerId,
                card_guarantee_status: 'pending_setup',
                payment_id: session.id,
            },
        });

        return NextResponse.json({
            success: true,
            url: session.url,
            sessionId: session.id,
        });
    } catch (error: any) {
        console.error('[Card Guarantee API] Error:', error);
        return NextResponse.json(
            { error: error?.message || 'Kunde inte starta kortgaranti via Stripe.' },
            { status: 500 }
        );
    }
}
