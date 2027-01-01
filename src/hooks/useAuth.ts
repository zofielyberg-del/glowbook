'use client';

import { useState, useEffect, useCallback } from 'react';

export type Role = 'admin' | 'salon_owner' | 'practitioner' | 'customer' | 'guest';

interface AuthState {
    user: any | null;
    role: Role;
    isLoading: boolean;
}

function clearClientAuthStorage() {
    sessionStorage.removeItem('glowbook_admin');
    sessionStorage.removeItem('glowbook_salon');
    sessionStorage.removeItem('glowbook_customer');
    localStorage.removeItem('glowbook_admin');
    localStorage.removeItem('glowbook_salon');
    localStorage.removeItem('glowbook_customer');
}

export function useAuth() {
    const [state, setState] = useState<AuthState>({
        user: null,
        role: 'guest',
        isLoading: true,
    });

    const checkAuth = useCallback(async () => {
        const adminData = sessionStorage.getItem('glowbook_admin') || localStorage.getItem('glowbook_admin');
        const salonDataString = sessionStorage.getItem('glowbook_salon') || localStorage.getItem('glowbook_salon');
        const customerData = sessionStorage.getItem('glowbook_customer') || localStorage.getItem('glowbook_customer');

        let parsedSalon: any = null;
        if (salonDataString) {
            try {
                parsedSalon = JSON.parse(salonDataString);
            } catch {
                sessionStorage.removeItem('glowbook_salon');
                localStorage.removeItem('glowbook_salon');
            }
        }

        const isProviderRoute =
            typeof window !== 'undefined' && window.location.pathname.startsWith('/provider');

        if (adminData && (!parsedSalon || (!parsedSalon.isImpersonated && !isProviderRoute))) {
            try {
                const parsedAdmin = JSON.parse(adminData);

                // If an admin navigates directly to /provider without an impersonated salon,
                // automatically hydrate their own salon (if they own one) so /provider never shows empty placeholders.
                if (isProviderRoute && !parsedSalon) {
                    try {
                        const sessRes = await fetch('/api/auth/session', { cache: 'no-store' });
                        const sessJson = await sessRes.json();
                        if (sessJson.authenticated && sessJson.session?.salonId) {
                            const salonRes = await fetch(`/api/salons/get?id=${sessJson.session.salonId}&_t=${Date.now()}`, { cache: 'no-store' });
                            const salonJson = await salonRes.json();
                            if (salonJson.success && salonJson.salon) {
                                const hydrated = { ...salonJson.salon, isImpersonated: true };
                                const serialized = JSON.stringify(hydrated);
                                sessionStorage.setItem('glowbook_salon', serialized);
                                localStorage.setItem('glowbook_salon', serialized);
                                setState({ user: hydrated, role: 'salon_owner', isLoading: false });
                                return;
                            }
                        }
                    } catch {}
                }

                setState(prev => {
                    if (prev.user && prev.user.id === parsedAdmin.id && JSON.stringify(prev.user) === JSON.stringify(parsedAdmin)) {
                        return prev;
                    }
                    return { user: parsedAdmin, role: 'admin', isLoading: false };
                });

                // Verify server-side HttpOnly admin session cookie
                fetch('/api/auth/session', { cache: 'no-store' })
                    .then(res => res.json())
                    .then(result => {
                        if (!result.authenticated || result.session?.role !== 'admin') {
                            sessionStorage.removeItem('glowbook_admin');
                            localStorage.removeItem('glowbook_admin');
                            setState({ user: null, role: 'guest', isLoading: false });
                        }
                    })
                    .catch(() => {});
            } catch {
                sessionStorage.removeItem('glowbook_admin');
                localStorage.removeItem('glowbook_admin');
                setState({ user: null, role: 'guest', isLoading: false });
            }
        } else if (parsedSalon) {
            const data = parsedSalon;
            const role: Role = data.role === 'practitioner' ? 'practitioner' : 'salon_owner';

            // Instant render using cached salon state
            setState(prev => {
                if (prev.user && prev.user.id === data.id && JSON.stringify(prev.user) === JSON.stringify(data)) {
                    return prev;
                }
                return { user: data, role, isLoading: false };
            });

            // Verify server-side HttpOnly session cookie (keep onboarding drafts intact)
            const isOnboardingDraft =
                typeof window !== 'undefined' && window.location.pathname.startsWith('/onboarding');

            if (!isOnboardingDraft) {
                fetch('/api/auth/session', { cache: 'no-store' })
                    .then(res => res.json())
                    .then(result => {
                        if (!result.authenticated) {
                            sessionStorage.removeItem('glowbook_salon');
                            localStorage.removeItem('glowbook_salon');
                            setState({ user: null, role: 'guest', isLoading: false });
                        }
                    })
                    .catch(() => {});
            }

            // Background Sync: Refresh salon data from server without blocking the UI
            if (data.id && data.id.length > 20) {
                const lastMutation = localStorage.getItem('glowbook_last_mutation') || sessionStorage.getItem('glowbook_last_mutation');
                const isRecentMutation = lastMutation && (Date.now() - Number(lastMutation) < 4000);
                if (isRecentMutation) {
                    return;
                }

                fetch(`/api/salons/get?id=${data.id}&_t=${Date.now()}`, { cache: 'no-store' })
                    .then(res => res.json())
                    .then(serverResult => {
                        if (serverResult.success) {
                            const currentSaved = sessionStorage.getItem('glowbook_salon') || localStorage.getItem('glowbook_salon');
                            if (!currentSaved) {
                                return;
                            }
                            const currentData = JSON.parse(currentSaved);
                            const latestMutation = localStorage.getItem('glowbook_last_mutation') || sessionStorage.getItem('glowbook_last_mutation');
                            const recentMut = latestMutation && (Date.now() - Number(latestMutation) < 4000);
                            const refreshedData = {
                                ...currentData,
                                ...serverResult.salon,
                                ...(currentData.isImpersonated ? { isImpersonated: true } : {}),
                                availability: recentMut
                                    ? currentData.availability
                                    : (serverResult.salon.availability || currentData.availability)
                            };
                            sessionStorage.setItem('glowbook_salon', JSON.stringify(refreshedData));
                            localStorage.setItem('glowbook_salon', JSON.stringify(refreshedData));
                            setState(prev => {
                                if (prev.user && prev.user.id === refreshedData.id && JSON.stringify(prev.user) === JSON.stringify(refreshedData)) {
                                    return prev;
                                }
                                return { user: refreshedData, role, isLoading: false };
                            });
                        } else if (serverResult.error === 'Salon not found') {
                            const isOnboardingOrPending =
                                (typeof window !== 'undefined' && window.location.pathname.startsWith('/onboarding')) ||
                                data.subscription_status === 'pending_payment';
                            if (!isOnboardingOrPending) {
                                sessionStorage.removeItem('glowbook_salon');
                                localStorage.removeItem('glowbook_salon');
                                setState({ user: null, role: 'guest', isLoading: false });
                            }
                        }
                    })
                    .catch(e => {
                        console.error('Background salon sync failed:', e);
                    });
            }
        } else if (customerData) {
            try {
                const data = JSON.parse(customerData);

                setState(prev => {
                    if (prev.user && prev.user.id === data.id && JSON.stringify(prev.user) === JSON.stringify(data)) {
                        return prev;
                    }
                    return { user: data, role: 'customer', isLoading: false };
                });

                fetch('/api/auth/session', { cache: 'no-store' })
                    .then(res => res.json())
                    .then(result => {
                        if (!result.authenticated) {
                            sessionStorage.removeItem('glowbook_customer');
                            localStorage.removeItem('glowbook_customer');
                            setState({ user: null, role: 'guest', isLoading: false });
                        } else if (result.user) {
                            const merged = { ...data, ...result.user };
                            sessionStorage.setItem('glowbook_customer', JSON.stringify(merged));
                            localStorage.setItem('glowbook_customer', JSON.stringify(merged));
                        }
                    })
                    .catch(() => {});
            } catch {
                sessionStorage.removeItem('glowbook_customer');
                localStorage.removeItem('glowbook_customer');
                setState({ user: null, role: 'guest', isLoading: false });
            }
        } else {
            // Check if a valid HttpOnly cookie exists even if localStorage was cleared
            try {
                const res = await fetch('/api/auth/session', { cache: 'no-store' });
                const result = await res.json();
                if (result.authenticated && result.session) {
                    if (result.session.role === 'admin') {
                        const adminObj = {
                            id: result.session.sub,
                            email: result.session.email,
                            role: 'admin',
                        };
                        sessionStorage.setItem('glowbook_admin', JSON.stringify(adminObj));
                        setState({ user: adminObj, role: 'admin', isLoading: false });
                        return;
                    }
                    if (result.session.role === 'customer' && result.user) {
                        sessionStorage.setItem('glowbook_customer', JSON.stringify(result.user));
                        localStorage.setItem('glowbook_customer', JSON.stringify(result.user));
                        setState({ user: result.user, role: 'customer', isLoading: false });
                        return;
                    }
                    if (result.session.role === 'salon_owner' && result.session.salonId) {
                        const salonRes = await fetch(`/api/salons/get?id=${result.session.salonId}`, { cache: 'no-store' });
                        const salonJson = await salonRes.json();
                        if (salonJson.success && salonJson.salon) {
                            const serialized = JSON.stringify(salonJson.salon);
                            sessionStorage.setItem('glowbook_salon', serialized);
                            localStorage.setItem('glowbook_salon', serialized);
                            setState({ user: salonJson.salon, role: 'salon_owner', isLoading: false });
                            return;
                        }
                    }
                }
            } catch {
                // Ignore session probe errors when offline
            }
            setState({ user: null, role: 'guest', isLoading: false });
        }
    }, []);

    useEffect(() => {
        checkAuth();

        const handleUpdate = () => checkAuth();
        window.addEventListener('glowbook_update', handleUpdate);
        window.addEventListener('storage', handleUpdate);

        return () => {
            window.removeEventListener('glowbook_update', handleUpdate);
            window.removeEventListener('storage', handleUpdate);
        };
    }, [checkAuth]);

    const hasPermission = (allowedRoles: Role[]) => {
        return allowedRoles.includes(state.role);
    };

    const logout = () => {
        clearClientAuthStorage();
        fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
        window.dispatchEvent(new Event('glowbook_update'));
    };

    return {
        ...state,
        isLoggedIn: state.role !== 'guest',
        isAdmin: state.role === 'admin',
        isSalonOwner: state.role === 'salon_owner',
        isPractitioner: state.role === 'practitioner',
        isCustomer: state.role === 'customer',
        hasPermission,
        logout,
        refresh: checkAuth
    };
}
