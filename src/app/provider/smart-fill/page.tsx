'use client';

import { useState, useEffect, useCallback } from 'react';
import {
    Sparkles,
    Users,
    Send,
    TrendingUp,
    Clock,
    CheckCircle2,
    Trash2,
    RefreshCw,
    Calendar,
    Mail
} from 'lucide-react';
import clsx from 'clsx';
import { useAuth } from '@/hooks/useAuth';
import { useLanguage } from '@/context/LanguageContext';

type WaitlistEntry = {
    id: string;
    service_name?: string | null;
    customer_name: string;
    customer_email: string;
    customer_phone?: string | null;
    preferred_date?: string | null;
    preferred_time_window: string;
    status: string;
    notified_at?: string | null;
    recovered_value?: number;
    created_at: string;
};

type ServiceConfig = {
    id: string;
    name: string;
    price: number;
    duration_minutes: number;
    category?: string | null;
    rebook_interval_days?: number | null;
};

type DueCandidate = {
    appointmentId: string;
    customerName: string;
    customerEmail: string;
    serviceName: string;
    intervalDays: number;
    lastVisitDate: string;
    daysSinceVisit: number;
};

const TIME_WINDOW_LABELS: Record<string, string> = {
    any: 'Alla tider',
    morning: 'Förmiddag',
    afternoon: 'Eftermiddag',
    evening: 'Kväll',
};

const INTERVAL_OPTIONS = [
    { label: 'Av', days: null },
    { label: '2 v', days: 14 },
    { label: '3 v', days: 21 },
    { label: '4 v', days: 28 },
    { label: '6 v', days: 42 },
    { label: '8 v', days: 56 },
];

export default function SmartFillPage() {
    const { user } = useAuth();
    const { currency } = useLanguage();

    const [isLoading, setIsLoading] = useState(true);
    const [entries, setEntries] = useState<WaitlistEntry[]>([]);
    const [services, setServices] = useState<ServiceConfig[]>([]);
    const [dueCandidates, setDueCandidates] = useState<DueCandidate[]>([]);
    const [stats, setStats] = useState({
        waitingCount: 0,
        notifiedCount: 0,
        bookedCount: 0,
        recoveredValue: 0,
        rebookRemindersSent: 0,
        dueCandidatesCount: 0,
    });

    const [notifyingId, setNotifyingId] = useState<string | null>(null);
    const [updatingServiceId, setUpdatingServiceId] = useState<string | null>(null);
    const [isSendingRebooks, setIsSendingRebooks] = useState(false);
    const [toastMessage, setToastMessage] = useState<string | null>(null);

    const resolveSalonId = (): string => {
        if (user?.id && user.id.length > 20) return user.id;
        try {
            const saved = sessionStorage.getItem('glowbook_salon') || localStorage.getItem('glowbook_salon');
            if (saved) {
                const parsed = JSON.parse(saved);
                if (parsed?.id) return parsed.id;
            }
        } catch {}
        return '';
    };

    const showToast = (msg: string) => {
        setToastMessage(msg);
        setTimeout(() => setToastMessage(null), 5000);
    };

    const loadSmartFill = useCallback(async () => {
        const salonId = resolveSalonId();
        if (!salonId) {
            setIsLoading(false);
            return;
        }
        try {
            const res = await fetch(`/api/waitlist?salonId=${encodeURIComponent(salonId)}&_t=${Date.now()}`, {
                cache: 'no-store',
            });
            const data = await res.json();
            if (res.ok && data.success) {
                setEntries(data.entries || []);
                setServices(data.services || []);
                setDueCandidates(data.dueCandidates || []);
                if (data.stats) setStats(data.stats);
            }
        } catch (err) {
            console.error('[Smart Fill UI] Load failed:', err);
        } finally {
            setIsLoading(false);
        }
    }, [user?.id]);

    useEffect(() => {
        loadSmartFill();
    }, [loadSmartFill]);

    const handleNotifyWaitlistEntry = async (entry: WaitlistEntry) => {
        const salonId = resolveSalonId();
        if (!salonId || notifyingId) return;
        setNotifyingId(entry.id);
        try {
            const res = await fetch('/api/waitlist/notify', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ salonId, entryId: entry.id }),
            });
            const data = await res.json();
            if (!res.ok || !data.success) {
                alert(data.error || 'Kunde inte skicka notis.');
            } else {
                showToast(data.message || 'Notis skickad till kunden.');
                loadSmartFill();
            }
        } catch {
            alert('Ett tekniskt fel uppstod.');
        } finally {
            setNotifyingId(null);
        }
    };

    const handleDeleteEntry = async (entryId: string) => {
        const salonId = resolveSalonId();
        if (!salonId) return;
        try {
            const res = await fetch('/api/waitlist', {
                method: 'DELETE',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ salonId, entryId }),
            });
            if (res.ok) {
                setEntries(prev => prev.filter(e => e.id !== entryId));
                loadSmartFill();
            }
        } catch {}
    };

    const handleUpdateInterval = async (serviceId: string, intervalDays: number | null) => {
        const salonId = resolveSalonId();
        if (!salonId || updatingServiceId) return;
        setUpdatingServiceId(serviceId);
        try {
            const res = await fetch('/api/smart-fill/rebook', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    salonId,
                    action: 'update_interval',
                    serviceId,
                    intervalDays,
                }),
            });
            const data = await res.json();
            if (res.ok && data.success) {
                setServices(prev =>
                    prev.map(s => (s.id === serviceId ? { ...s, rebook_interval_days: data.rebook_interval_days } : s))
                );
                showToast('Påfyllningsintervall uppdaterat.');
                loadSmartFill();
            }
        } finally {
            setUpdatingServiceId(null);
        }
    };

    const handleRunRebookSweep = async () => {
        const salonId = resolveSalonId();
        if (!salonId || isSendingRebooks) return;
        setIsSendingRebooks(true);
        try {
            const res = await fetch('/api/smart-fill/rebook', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ salonId, action: 'send_reminders' }),
            });
            const data = await res.json();
            if (res.ok && data.success) {
                showToast(data.message || 'Återbokningsmotorn kördes.');
                loadSmartFill();
            } else {
                alert(data.error || 'Kunde inte skicka påminnelser.');
            }
        } finally {
            setIsSendingRebooks(false);
        }
    };

    if (isLoading) {
        return (
            <div className="min-h-screen bg-[#0B0B0C] flex items-center justify-center">
                <div className="w-8 h-8 rounded-full border-2 border-[#C2A26A] border-t-transparent animate-spin" />
            </div>
        );
    }

    return (
        <div className="p-5 sm:p-8 lg:p-10 max-w-7xl mx-auto space-y-8">
            {toastMessage && (
                <div className="fixed bottom-6 right-6 z-[300] bg-[#16161A] text-white px-5 py-3.5 rounded-xl shadow-2xl flex items-center gap-3 text-xs border border-[#C2A26A]/40">
                    <CheckCircle2 size={15} className="text-[#C2A26A] shrink-0" />
                    <span>{toastMessage}</span>
                </div>
            )}

            {/* Header */}
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-2 border-b border-white/[0.06]">
                <div className="space-y-1.5">
                    <span className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#C2A26A]">
                        Glowbook Smart Fill
                    </span>
                    <h1
                        className="text-3xl sm:text-4xl font-normal text-white tracking-tight"
                        style={{ fontFamily: 'var(--font-cormorant), "Cormorant Garamond", Georgia, serif' }}
                    >
                        Väntelista & Återbokningsmotor
                    </h1>
                    <p className="text-xs text-neutral-400 max-w-2xl">
                        Fyll avbokade luckor automatiskt via väntelistan och påminn stammisar när det är dags för nästa påfyllning – helt kostnadsfritt via e-post.
                    </p>
                </div>

                <button
                    onClick={loadSmartFill}
                    className="px-4 py-2.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] text-neutral-300 border border-white/[0.08] text-xs font-medium flex items-center gap-2 transition-colors self-start md:self-auto"
                >
                    <RefreshCw size={14} />
                    <span>Uppdatera</span>
                </button>
            </div>

            {/* KPI Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6">
                <div className="p-6 rounded-2xl bg-[#111114] border border-white/[0.08] space-y-3">
                    <div className="flex justify-between items-center text-neutral-400">
                        <span className="text-[11px] font-semibold uppercase tracking-[0.15em]">Aktiv väntelista</span>
                        <Users size={16} className="text-[#C2A26A]" />
                    </div>
                    <div>
                        <p className="text-2xl sm:text-3xl font-light text-white">{stats.waitingCount}</p>
                        <p className="text-[11px] text-neutral-400 mt-1">{stats.notifiedCount} notifierade om lucka</p>
                    </div>
                </div>

                <div className="p-6 rounded-2xl bg-[#111114] border border-white/[0.08] space-y-3">
                    <div className="flex justify-between items-center text-neutral-400">
                        <span className="text-[11px] font-semibold uppercase tracking-[0.15em]">Fyllda luckor</span>
                        <Sparkles size={16} className="text-emerald-400" />
                    </div>
                    <div>
                        <p className="text-2xl sm:text-3xl font-light text-white">{stats.bookedCount}</p>
                        <p className="text-[11px] text-neutral-400 mt-1">Konverterade väntelistebevakningar</p>
                    </div>
                </div>

                <div className="p-6 rounded-2xl bg-[#141417] border border-[#C2A26A]/30 space-y-3">
                    <div className="flex justify-between items-center text-[#DFCA9B]">
                        <span className="text-[11px] font-semibold uppercase tracking-[0.15em]">Räddad omsättning</span>
                        <TrendingUp size={16} className="text-[#C2A26A]" />
                    </div>
                    <div>
                        <p className="text-2xl sm:text-3xl font-light text-white">
                            {stats.recoveredValue.toLocaleString('sv-SE')} <span className="text-sm text-neutral-400">{currency}</span>
                        </p>
                        <p className="text-[11px] text-neutral-400 mt-1">Från avbokningar fyllda via Smart Fill</p>
                    </div>
                </div>

                <div className="p-6 rounded-2xl bg-[#111114] border border-white/[0.08] space-y-3">
                    <div className="flex justify-between items-center text-neutral-400">
                        <span className="text-[11px] font-semibold uppercase tracking-[0.15em]">Påfyllningspåminnelser</span>
                        <Mail size={16} className="text-blue-400" />
                    </div>
                    <div>
                        <p className="text-2xl sm:text-3xl font-light text-white">{stats.rebookRemindersSent}</p>
                        <p className="text-[11px] text-neutral-400 mt-1">
                            {stats.dueCandidatesCount} {stats.dueCandidatesCount === 1 ? 'stammis redo nu' : 'stammisar redo nu'}
                        </p>
                    </div>
                </div>
            </div>

            {/* Section 1: Waitlist Table */}
            <section className="bg-[#111114] rounded-2xl border border-white/[0.08] overflow-hidden">
                <div className="p-6 border-b border-white/[0.06] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                        <h2 className="text-base font-semibold text-white">Smart Fill Väntelista</h2>
                        <p className="text-xs text-neutral-400 mt-0.5">
                            Kunder nedan får automatiskt e-post i samma sekund en matchande bokning avbokas. Du kan även skicka erbjudande manuellt med ett klick.
                        </p>
                    </div>
                </div>

                {entries.length === 0 ? (
                    <div className="p-12 text-center space-y-2">
                        <Clock size={26} className="mx-auto text-neutral-600" />
                        <p className="text-sm font-medium text-white">Ingen på väntelistan ännu</p>
                        <p className="text-xs text-neutral-500 max-w-md mx-auto">
                            När kunder besöker din bokningssida och inte hittar en ledig tid kan de bevaka avbokningar direkt via &quot;Bevaka ledig tid&quot;.
                        </p>
                    </div>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse min-w-[720px]">
                            <thead className="bg-white/[0.02] border-b border-white/[0.06]">
                                <tr>
                                    <th className="px-5 py-3 text-[10px] font-semibold text-neutral-400 uppercase tracking-wider">Kund</th>
                                    <th className="px-4 py-3 text-[10px] font-semibold text-neutral-400 uppercase tracking-wider">Behandling</th>
                                    <th className="px-4 py-3 text-[10px] font-semibold text-neutral-400 uppercase tracking-wider">Önskemål</th>
                                    <th className="px-4 py-3 text-[10px] font-semibold text-neutral-400 uppercase tracking-wider text-center">Status</th>
                                    <th className="px-5 py-3 text-[10px] font-semibold text-neutral-400 uppercase tracking-wider text-right">Åtgärd</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-white/[0.05]">
                                {entries.map((entry) => (
                                    <tr key={entry.id} className="hover:bg-white/[0.02] transition-colors">
                                        <td className="px-5 py-4">
                                            <p className="text-sm font-medium text-white">{entry.customer_name}</p>
                                            <p className="text-xs text-neutral-400">{entry.customer_email}</p>
                                        </td>
                                        <td className="px-4 py-4 text-xs text-neutral-200">
                                            {entry.service_name || 'Valfri behandling'}
                                        </td>
                                        <td className="px-4 py-4 text-xs text-neutral-300">
                                            <div className="flex items-center gap-1.5">
                                                <Calendar size={12} className="text-[#C2A26A]" />
                                                <span>{entry.preferred_date || 'Vilken dag som helst'}</span>
                                            </div>
                                            <span className="text-[11px] text-neutral-500">
                                                {TIME_WINDOW_LABELS[entry.preferred_time_window] || 'Alla tider'}
                                            </span>
                                        </td>
                                        <td className="px-4 py-4 text-center">
                                            {entry.status === 'booked' ? (
                                                <span className="inline-block px-2.5 py-1 rounded-full text-[10px] font-semibold uppercase tracking-wider bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                                                    Bokad {entry.recovered_value ? `· +${entry.recovered_value} ${currency}` : ''}
                                                </span>
                                            ) : entry.status === 'notified' ? (
                                                <span className="inline-block px-2.5 py-1 rounded-full text-[10px] font-semibold uppercase tracking-wider bg-[#C2A26A]/15 text-[#DFCA9B] border border-[#C2A26A]/30">
                                                    Notifierad
                                                </span>
                                            ) : (
                                                <span className="inline-block px-2.5 py-1 rounded-full text-[10px] font-semibold uppercase tracking-wider bg-blue-500/15 text-blue-300 border border-blue-500/30">
                                                    Väntar
                                                </span>
                                            )}
                                        </td>
                                        <td className="px-5 py-4 text-right">
                                            <div className="flex items-center justify-end gap-2">
                                                {entry.status !== 'booked' && (
                                                    <button
                                                        type="button"
                                                        disabled={notifyingId === entry.id}
                                                        onClick={() => handleNotifyWaitlistEntry(entry)}
                                                        className="px-3 py-1.5 rounded-lg bg-[#C2A26A]/15 hover:bg-[#C2A26A] text-[#DFCA9B] hover:text-[#0B0B0C] border border-[#C2A26A]/30 text-[11px] font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-50"
                                                    >
                                                        <Send size={12} />
                                                        <span>{notifyingId === entry.id ? 'Skickar...' : 'Skicka notis'}</span>
                                                    </button>
                                                )}
                                                <button
                                                    type="button"
                                                    onClick={() => handleDeleteEntry(entry.id)}
                                                    title="Ta bort"
                                                    className="p-1.5 rounded-lg text-neutral-500 hover:text-red-400 hover:bg-red-500/10 transition-colors"
                                                >
                                                    <Trash2 size={14} />
                                                </button>
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </section>

            {/* Section 2: Automatic Rebooking Motor ("Dags för påfyllning?") */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Service Rebook Intervals */}
                <section className="bg-[#111114] rounded-2xl border border-white/[0.08] p-6 space-y-5">
                    <div>
                        <h2 className="text-base font-semibold text-white">Påfyllningsintervall per behandling</h2>
                        <p className="text-xs text-neutral-400 mt-1">
                            Välj efter hur många veckor Glowbook automatiskt ska skicka en vänlig återbokningspåminnelse om kunden inte redan bokat en ny tid.
                        </p>
                    </div>

                    {services.length === 0 ? (
                        <p className="text-xs text-neutral-500 py-4">Lägg till tjänster under Tjänster & Meny för att konfigurera återbokningsintervall.</p>
                    ) : (
                        <div className="space-y-3">
                            {services.map((srv) => (
                                <div
                                    key={srv.id}
                                    className="p-4 rounded-xl bg-white/[0.02] border border-white/[0.06] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                                >
                                    <div className="min-w-0">
                                        <p className="text-sm font-medium text-white truncate">{srv.name}</p>
                                        <p className="text-[11px] text-neutral-500">
                                            {srv.price} {currency} · {srv.duration_minutes} min
                                        </p>
                                    </div>
                                    <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                                        {INTERVAL_OPTIONS.map((opt) => {
                                            const active = (srv.rebook_interval_days ?? null) === opt.days;
                                            return (
                                                <button
                                                    key={opt.label}
                                                    type="button"
                                                    disabled={updatingServiceId === srv.id}
                                                    onClick={() => handleUpdateInterval(srv.id, opt.days)}
                                                    className={clsx(
                                                        'px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors',
                                                        active
                                                            ? 'bg-[#C2A26A] text-[#0B0B0C] border-[#C2A26A]'
                                                            : 'bg-white/[0.03] text-neutral-400 border-white/[0.08] hover:text-white'
                                                    )}
                                                >
                                                    {opt.label}
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </section>

                {/* Due Stammisar Ready for Rebook Reminder */}
                <section className="bg-[#111114] rounded-2xl border border-white/[0.08] p-6 space-y-5 flex flex-col justify-between">
                    <div className="space-y-4">
                        <div className="flex items-start justify-between gap-4">
                            <div>
                                <h2 className="text-base font-semibold text-white">Kunder redo för påfyllning nu</h2>
                                <p className="text-xs text-neutral-400 mt-1">
                                    Stammisar som närmar sig sitt rekommenderade intervall och ännu saknar en kommande bokning. Skickas även automatiskt varje morgon.
                                </p>
                            </div>
                        </div>

                        {dueCandidates.length === 0 ? (
                            <div className="p-8 rounded-xl bg-white/[0.02] border border-white/[0.05] text-center space-y-2">
                                <CheckCircle2 size={22} className="mx-auto text-emerald-400/70" />
                                <p className="text-xs font-medium text-neutral-300">Alla stammisar är ikapp</p>
                                <p className="text-[11px] text-neutral-500">
                                    Slå på ett intervall (t.ex. 3 v eller 4 v) på dina behandlingar till vänster för att aktivera motorn.
                                </p>
                            </div>
                        ) : (
                            <div className="space-y-2.5 max-h-[340px] overflow-y-auto pr-1">
                                {dueCandidates.map((c) => (
                                    <div
                                        key={c.appointmentId}
                                        className="p-3.5 rounded-xl bg-white/[0.02] border border-white/[0.06] flex items-center justify-between gap-3"
                                    >
                                        <div className="min-w-0">
                                            <p className="text-sm font-medium text-white truncate">{c.customerName}</p>
                                            <p className="text-xs text-neutral-400 truncate">
                                                {c.serviceName} · Senast {c.lastVisitDate} ({c.daysSinceVisit} dgr sedan)
                                            </p>
                                        </div>
                                        <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-[#C2A26A]/15 text-[#DFCA9B] border border-[#C2A26A]/30 shrink-0">
                                            Intervall {c.intervalDays} dgr
                                        </span>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>

                    <button
                        type="button"
                        disabled={isSendingRebooks || dueCandidates.length === 0}
                        onClick={handleRunRebookSweep}
                        className="w-full py-3.5 rounded-xl bg-[#C2A26A] hover:bg-[#DFCA9B] text-[#0B0B0C] font-bold text-xs uppercase tracking-wider transition-colors flex items-center justify-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                        <Send size={14} />
                        <span>
                            {isSendingRebooks
                                ? 'Skickar påminnelser...'
                                : `Skicka påfyllningspåminnelser nu (${dueCandidates.length} st)`}
                        </span>
                    </button>
                </section>
            </div>
        </div>
    );
}
