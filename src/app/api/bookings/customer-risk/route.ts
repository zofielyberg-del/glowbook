import { NextResponse } from 'next/server';
import { getCustomerRiskSummary } from '@/lib/shield';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(req: Request) {
    try {
        const { searchParams } = new URL(req.url);
        const salonId = searchParams.get('salonId');
        const email = searchParams.get('email');

        if (!salonId) {
            return NextResponse.json({ error: 'salonId saknas.' }, { status: 400 });
        }

        const risk = await getCustomerRiskSummary(salonId, email);
        return NextResponse.json({
            success: true,
            ...risk,
        });
    } catch (error: any) {
        console.error('[Customer Risk API] Error:', error);
        return NextResponse.json({ error: 'Kunde inte kontrollera bokningsregler.' }, { status: 500 });
    }
}
