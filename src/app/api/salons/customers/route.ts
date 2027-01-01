import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireSalonAccess } from '@/lib/session';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

function normalizePhone(phone?: string | null): string {
    return (phone || '').replace(/[^0-9]/g, '');
}

export async function GET(req: Request) {
    try {
        const { searchParams } = new URL(req.url);
        const salonId = searchParams.get('salonId');

        if (!salonId) {
            return NextResponse.json({ error: 'Salongs-ID saknas' }, { status: 400 });
        }

        const auth = await requireSalonAccess(salonId, req);
        if (auth.error) return auth.error;

        const [salon, dbCustomers, appointments] = await Promise.all([
            prisma.salon.findUnique({
                where: { id: salonId },
                select: { availability: true, prepay_no_show_threshold: true },
            }),
            prisma.salonCustomer.findMany({
                where: { salon_id: salonId },
                orderBy: { updated_at: 'desc' },
            }),
            prisma.appointment.findMany({
                where: { salon_id: salonId },
                orderBy: { start_time: 'desc' },
                select: {
                    id: true,
                    customer_id: true,
                    customer_name: true,
                    customer_email: true,
                    customer_phone: true,
                    start_time: true,
                    status: true,
                },
            }),
        ]);

        const prepayThreshold = salon?.prepay_no_show_threshold ?? 2;

        // Combine relational hidden markers with any legacy availability JSON hidden markers
        const hiddenEmails = new Set<string>();
        const hiddenIds = new Set<string>();
        const hiddenPhones = new Set<string>();

        const currentAvail: any[] = Array.isArray(salon?.availability) ? salon.availability : [];
        const legacyHidden: any = currentAvail.find((a: any) => a && a.type === 'hidden_customers');
        if (legacyHidden) {
            (legacyHidden.emails || []).forEach((e: string) => hiddenEmails.add((e || '').toLowerCase().trim()));
            (legacyHidden.ids || []).forEach((id: any) => hiddenIds.add(String(id)));
            (legacyHidden.phones || []).forEach((p: string) => hiddenPhones.add(normalizePhone(p)));
        }

        for (const c of dbCustomers) {
            if (c.is_hidden) {
                if (c.email) hiddenEmails.add(c.email.toLowerCase().trim());
                if (c.profile_id) hiddenIds.add(c.profile_id);
                if (c.id) hiddenIds.add(c.id);
                const normP = normalizePhone(c.phone);
                if (normP) hiddenPhones.add(normP);
            }
        }

        const customerMap: Record<string, any> = {};

        // 1. Seed map from relational SalonCustomer records (active ones)
        for (const c of dbCustomers) {
            if (c.is_hidden) continue;
            const emailKey = (c.email || '').toLowerCase().trim();
            const phoneKey = normalizePhone(c.phone);
            const key = emailKey || phoneKey || c.id;
            if (!key) continue;

            customerMap[key] = {
                id: c.id,
                profileId: c.profile_id || null,
                firstName: c.first_name || 'Kund',
                lastName: c.last_name || '',
                email: c.email || '',
                phone: c.phone || '-',
                notes: c.notes || '',
                allergies: c.allergies || '',
                lastVisit: '-',
                totalBookings: 0,
                totalCancellations: 0,
                totalNoShows: 0,
                totalCompleted: 0,
                requiresPrepayment: false,
                status: 'Aktiv',
            };
        }

        // 2. Aggregate real appointments into the directory
        for (const apt of appointments) {
            const rawEmail = apt.customer_email || '';
            const emailKey = rawEmail.toLowerCase().trim();
            const customerIdStr = apt.customer_id ? String(apt.customer_id) : '';
            const aptPhone = normalizePhone(apt.customer_phone);

            if (
                (emailKey && hiddenEmails.has(emailKey)) ||
                (customerIdStr && hiddenIds.has(customerIdStr)) ||
                (aptPhone && hiddenPhones.has(aptPhone))
            ) {
                continue;
            }

            const key = emailKey || aptPhone || apt.id;
            if (!key) continue;

            const visitDate = apt.start_time ? new Date(apt.start_time).toISOString().split('T')[0] : '-';

            if (!customerMap[key]) {
                const fullName = apt.customer_name || 'Gäst';
                const parts = fullName.trim().split(' ');
                customerMap[key] = {
                    id: apt.customer_id || key,
                    profileId: apt.customer_id || null,
                    firstName: parts[0] || 'Gäst',
                    lastName: parts.slice(1).join(' ') || '',
                    email: rawEmail,
                    phone: apt.customer_phone || '-',
                    notes: '',
                    allergies: '',
                    lastVisit: visitDate,
                    totalBookings: 0,
                    totalCancellations: 0,
                    totalNoShows: 0,
                    totalCompleted: 0,
                    requiresPrepayment: false,
                    status: 'Aktiv',
                };
            } else if (customerMap[key].lastVisit === '-' && visitDate !== '-') {
                customerMap[key].lastVisit = visitDate;
            }

            if (apt.status === 'cancelled') {
                customerMap[key].totalCancellations += 1;
            } else if (apt.status === 'no_show') {
                customerMap[key].totalNoShows += 1;
            } else {
                customerMap[key].totalBookings += 1;
                if (apt.status === 'completed') {
                    customerMap[key].totalCompleted += 1;
                }
            }

            customerMap[key].requiresPrepayment =
                prepayThreshold > 0 && customerMap[key].totalNoShows >= prepayThreshold;
        }

        // 3. Merge any legacy manual_customers not yet migrated
        const legacyManual: any = currentAvail.find((a: any) => a && a.type === 'manual_customers');
        const legacyList: any[] = Array.isArray(legacyManual?.customers) ? legacyManual.customers : [];
        for (const mc of legacyList) {
            const emailKey = (mc.email || '').toLowerCase().trim();
            const phoneKey = normalizePhone(mc.phone);
            const mcIdStr = mc.id ? String(mc.id) : '';
            if (
                (emailKey && hiddenEmails.has(emailKey)) ||
                (mcIdStr && hiddenIds.has(mcIdStr)) ||
                (phoneKey && hiddenPhones.has(phoneKey))
            ) {
                continue;
            }
            const key = emailKey || phoneKey || mcIdStr;
            if (!key || customerMap[key]) continue;
            customerMap[key] = {
                id: mc.id || key,
                firstName: mc.firstName || 'Kund',
                lastName: mc.lastName || '',
                email: mc.email || '',
                phone: mc.phone || '-',
                notes: mc.notes || '',
                allergies: mc.allergies || '',
                lastVisit: mc.lastVisit || '-',
                totalBookings: mc.totalBookings || 0,
                totalCancellations: mc.totalCancellations || 0,
                status: mc.status || 'Aktiv',
            };
        }

        return NextResponse.json({
            success: true,
            customers: Object.values(customerMap),
        });
    } catch (error: any) {
        console.error('Error fetching salon customers:', error);
        return NextResponse.json({ error: 'Kunde inte hämta kunder.' }, { status: 500 });
    }
}

export async function POST(req: Request) {
    try {
        const { salonId, firstName, lastName, email, phone, notes, allergies } = await req.json();

        if (!salonId || (!email && !firstName)) {
            return NextResponse.json({ error: 'salonId samt namn eller e-post krävs' }, { status: 400 });
        }

        const auth = await requireSalonAccess(salonId, req);
        if (auth.error) return auth.error;

        const normalizedEmail = (email || '').trim().toLowerCase() || null;
        const cleanedPhone = (phone || '').trim() || null;

        // Check if customer already exists in salon_customers (including previously hidden)
        let existing = normalizedEmail
            ? await prisma.salonCustomer.findFirst({
                where: {
                    salon_id: salonId,
                    email: { equals: normalizedEmail, mode: 'insensitive' },
                },
            })
            : null;

        let saved;
        if (existing) {
            saved = await prisma.salonCustomer.update({
                where: { id: existing.id },
                data: {
                    first_name: (firstName || existing.first_name || 'Kund').trim(),
                    last_name: lastName !== undefined ? String(lastName).trim() : existing.last_name,
                    phone: cleanedPhone ?? existing.phone,
                    ...(notes !== undefined ? { notes: String(notes) } : {}),
                    ...(allergies !== undefined ? { allergies: String(allergies) } : {}),
                    is_hidden: false,
                },
            });
        } else {
            saved = await prisma.salonCustomer.create({
                data: {
                    salon_id: salonId,
                    first_name: (firstName || 'Kund').trim(),
                    last_name: (lastName || '').trim(),
                    email: normalizedEmail,
                    phone: cleanedPhone,
                    notes: notes ? String(notes) : null,
                    allergies: allergies ? String(allergies) : null,
                    is_hidden: false,
                    source: 'manual',
                },
            });
        }

        return NextResponse.json({
            success: true,
            customer: {
                id: saved.id,
                firstName: saved.first_name,
                lastName: saved.last_name || '',
                email: saved.email || '',
                phone: saved.phone || '-',
                notes: saved.notes || '',
                allergies: saved.allergies || '',
                lastVisit: '-',
                totalBookings: 0,
                totalCancellations: 0,
                status: 'Aktiv',
            },
        });
    } catch (error: any) {
        console.error('Error adding customer to salon:', error);
        return NextResponse.json({ error: error.message || 'Kunde inte spara kunden.' }, { status: 500 });
    }
}

export async function PATCH(req: Request) {
    try {
        const { salonId, customerId, email, firstName, lastName, phone, notes, allergies } = await req.json();

        if (!salonId || (!customerId && !email)) {
            return NextResponse.json({ error: 'salonId samt customerId eller email krävs' }, { status: 400 });
        }

        const auth = await requireSalonAccess(salonId, req);
        if (auth.error) return auth.error;

        const normalizedEmail = (email || '').trim().toLowerCase() || null;

        let existing = null;
        if (customerId && customerId.length > 20) {
            existing = await prisma.salonCustomer.findFirst({
                where: {
                    salon_id: salonId,
                    OR: [{ id: customerId }, { profile_id: customerId }],
                },
            });
        }
        if (!existing && normalizedEmail) {
            existing = await prisma.salonCustomer.findFirst({
                where: {
                    salon_id: salonId,
                    email: { equals: normalizedEmail, mode: 'insensitive' },
                },
            });
        }

        const saved = existing
            ? await prisma.salonCustomer.update({
                where: { id: existing.id },
                data: {
                    ...(firstName !== undefined ? { first_name: String(firstName).trim() } : {}),
                    ...(lastName !== undefined ? { last_name: String(lastName).trim() } : {}),
                    ...(phone !== undefined ? { phone: String(phone).trim() } : {}),
                    ...(notes !== undefined ? { notes: String(notes) } : {}),
                    ...(allergies !== undefined ? { allergies: String(allergies) } : {}),
                },
            })
            : await prisma.salonCustomer.create({
                data: {
                    salon_id: salonId,
                    profile_id: customerId && customerId.length > 20 ? customerId : null,
                    first_name: (firstName || 'Kund').trim(),
                    last_name: (lastName || '').trim(),
                    email: normalizedEmail,
                    phone: phone ? String(phone).trim() : null,
                    notes: notes ? String(notes) : null,
                    allergies: allergies ? String(allergies) : null,
                    source: 'booking',
                },
            });

        return NextResponse.json({ success: true, customer: saved });
    } catch (error: any) {
        console.error('Error updating salon customer:', error);
        return NextResponse.json({ error: error.message || 'Kunde inte uppdatera kunden.' }, { status: 500 });
    }
}

export async function DELETE(req: Request) {
    try {
        const { salonId, email, customerId, phone } = await req.json();

        if (!salonId || (!email && !customerId && !phone)) {
            return NextResponse.json({ error: 'salonId samt email, customerId eller phone krävs' }, { status: 400 });
        }

        const auth = await requireSalonAccess(salonId, req);
        if (auth.error) return auth.error;

        const normalizedEmail = (email || '').toLowerCase().trim() || null;
        const normalizedPhone = normalizePhone(phone) || null;

        // Upsert/mark matching SalonCustomer record as hidden so booking-derived entries stay hidden too
        const conditions: any[] = [];
        if (customerId) {
            conditions.push({ id: String(customerId) });
            conditions.push({ profile_id: String(customerId) });
        }
        if (normalizedEmail) {
            conditions.push({ email: { equals: normalizedEmail, mode: 'insensitive' } });
        }

        const existingRecords = conditions.length > 0
            ? await prisma.salonCustomer.findMany({
                where: { salon_id: salonId, OR: conditions },
            })
            : [];

        if (existingRecords.length > 0) {
            await prisma.salonCustomer.updateMany({
                where: { id: { in: existingRecords.map(r => r.id) } },
                data: { is_hidden: true },
            });
        } else {
            await prisma.salonCustomer.create({
                data: {
                    salon_id: salonId,
                    profile_id: customerId && String(customerId).length > 20 ? String(customerId) : null,
                    first_name: 'Borttagen',
                    email: normalizedEmail,
                    phone: normalizedPhone,
                    is_hidden: true,
                    source: 'hidden',
                },
            });
        }

        return NextResponse.json({
            success: true,
            message: 'Kunden har tagits bort från salongens register.',
        });
    } catch (error: any) {
        console.error('Error removing customer from salon:', error);
        return NextResponse.json({ error: error.message || 'Kunde inte ta bort kunden.' }, { status: 500 });
    }
}
