import { NextResponse } from 'next/server';
import { finalizeCardGuaranteeSession } from '@/lib/shield';

export async function POST(req: Request) {
    try {
        const { sessionId, appointmentId, salonId } = await req.json();

        if (!sessionId) {
            return NextResponse.json({ error: 'sessionId krävs.' }, { status: 400 });
        }

        const result = await finalizeCardGuaranteeSession({
            sessionId,
            appointmentId,
            salonId,
        });

        if (!result.success) {
            return NextResponse.json({ error: result.error || 'Kunde inte verifiera kortgaranti.' }, { status: 400 });
        }

        return NextResponse.json({
            success: true,
            alreadyFinalized: Boolean(result.alreadyFinalized),
            appointment: result.appointment,
        });
    } catch (error: any) {
        console.error('[Card Guarantee Sync] Error:', error);
        return NextResponse.json(
            { error: error?.message || 'Kunde inte synka kortgaranti.' },
            { status: 500 }
        );
    }
}
