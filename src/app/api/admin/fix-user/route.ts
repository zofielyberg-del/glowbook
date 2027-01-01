import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/session';

export async function GET(request: Request) {
    const auth = await requireAdmin(request);
    if (auth.error) return auth.error;

    return NextResponse.json(
        {
            success: false,
            error: 'Denna engångs-endpoint har inaktiverats av säkerhetsskäl. Hantera konton och lösenord via administratörspanelen eller lösenordsåterställning.',
        },
        { status: 410 }
    );
}
