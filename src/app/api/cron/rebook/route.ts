import { NextResponse } from 'next/server';
import { runSmartRebookSweep } from '@/lib/smart-fill';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
    try {
        const cronSecret = process.env.CRON_SECRET;
        if (cronSecret) {
            const authHeader = req.headers.get('authorization');
            if (authHeader !== `Bearer ${cronSecret}`) {
                return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
            }
        }

        const result = await runSmartRebookSweep();
        return NextResponse.json({
            success: true,
            ...result,
        });
    } catch (error: any) {
        console.error('[Cron /rebook] Error:', error);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
