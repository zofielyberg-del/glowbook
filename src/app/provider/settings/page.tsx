'use client';

import { useState, useEffect, useRef, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { motion, AnimatePresence } from "framer-motion";
import { Save, Shield, CreditCard, LogOut, ChevronRight, ChevronDown, User, Store, Bell, Check, MapPin, Star, AlertTriangle, Clock, Info, X, Camera, Image as ImageIcon, Sparkles, MessageSquare, ClipboardList, Users, Upload, ExternalLink, Plus, CheckCircle2, XCircle, Instagram, ArrowRight, Trash2, Wallet, Lock, RefreshCw, Gift } from "lucide-react";
import Link from "next/link";
import clsx from "clsx";
import WeeklyScheduleGrid from "@/components/schedule/WeeklyScheduleGrid";
import { useLanguage } from "@/context/LanguageContext";
import { PermissionGate } from "@/components/auth/PermissionGate";
import { NORDIC_COUNTRIES, getMunicipalities } from "@/data/nordic-data";
import { TIER_PRICES, MEMBERSHIP_DURATIONS, calculateMembershipPrice } from "@/lib/pricing";
import { slugifySalonName } from "@/lib/slug";
import {
    getDefaultLoyaltyState, calculateLoyaltyStatus,
    LOYALTY_COOLDOWN_DAYS, LOYALTY_MIN_ACTIVE_DAYS,
    REWARD_TIERS, type RewardTier, normalizeRewardTiers,
    type ProviderLoyaltyState, type LoyaltyStatus
} from "@/lib/loyalty";

type TabKey = 'profile' | 'membership' | 'payments' | 'loyalty' | 'inbox' | 'notifications' | 'marketing' | 'reviews' | 'templates' | 'practitioners';

function ChangePasswordForm({ email }: { email: string }) {
    const [currentPassword, setCurrentPassword] = useState('');
    const [newPassword, setNewPassword] = useState('');
    const [status, setStatus] = useState<{type: 'error' | 'success', msg: string} | null>(null);
    const [loading, setLoading] = useState(false);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setLoading(true);
        setStatus(null);
        try {
            const res = await fetch('/api/auth/change-password', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email, currentPassword, newPassword })
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Ett fel uppstod');
            setStatus({ type: 'success', msg: 'Lösenordet har ändrats!' });
            setCurrentPassword('');
            setNewPassword('');
        } catch(err: any) {
            setStatus({ type: 'error', msg: err.message });
        } finally {
            setLoading(false);
        }
    };

    return (
        <section className="bg-card p-8 rounded-3xl border border-border shadow-sm space-y-6 mt-8">
            <div className="flex items-center gap-3 mb-2">
                <div className="p-2 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-400 rounded-lg">
                    <Lock size={20} />
                </div>
                <h2 className="text-xl font-bold text-foreground">Säkerhet & Lösenord</h2>
            </div>
            <form onSubmit={handleSubmit} className="space-y-4 max-w-md">
                <div>
                    <label className="block text-sm font-bold text-foreground mb-2">Nuvarande lösenord</label>
                    <input type="password" required value={currentPassword} onChange={e => setCurrentPassword(e.target.value)} className="w-full px-4 py-3 rounded-xl border border-border bg-card text-foreground focus:border-champagne-500 outline-none transition-all" />
                </div>
                <div>
                    <label className="block text-sm font-bold text-foreground mb-2">Nytt lösenord</label>
                    <input type="password" required value={newPassword} onChange={e => setNewPassword(e.target.value)} className="w-full px-4 py-3 rounded-xl border border-border bg-card text-foreground focus:border-champagne-500 outline-none transition-all" />
                </div>
                {status && (
                    <div className={clsx("p-3 rounded-xl text-sm font-medium", status.type === 'error' ? "bg-red-500/10 text-red-500" : "bg-green-500/10 text-green-500")}>
                        {status.msg}
                    </div>
                )}
                <button type="submit" disabled={loading} className="px-6 py-3 bg-[#111] dark:bg-white text-white dark:text-[#111] rounded-xl font-bold text-sm disabled:opacity-50 transition-all shadow-md">
                    {loading ? 'Sparar...' : 'Uppdatera lösenord'}
                </button>
            </form>
        </section>
    );
}

export default function SettingsPage() {
    return (
        <PermissionGate allowedRoles={['salon_owner', 'practitioner', 'admin']}>
            <Suspense fallback={null}>
                <SettingsContent />
            </Suspense>
        </PermissionGate>
    );
}

function SettingsContent() {
    const searchParams = useSearchParams();
    const { t, language, setLanguage, currency, setCurrency } = useLanguage();
    const initialTab = (searchParams.get('tab') as TabKey) || 'profile';
    const [activeTab, setActiveTab] = useState<TabKey>(initialTab);

    useEffect(() => {
        const tabFromUrl = (searchParams.get('tab') as TabKey) || 'profile';
        setActiveTab(tabFromUrl);
    }, [searchParams]);
    const [savedSuccess, setSavedSuccess] = useState(false);
    const [notifications, setNotifications] = useState<any[]>([]);
    const [salonData, setSalonData] = useState({
        id: '' as string,
        name: '',
        category: '',
        country: 'Sverige',
        municipality: '',
        address: '',
        firstName: '',
        lastName: '',
        description: '',
        email: '',
        phone: '',
        tier: 'pro',
        duration: 1,
        profileImage: null as string | null,
        backgroundImage: null as string | null,
        isVerified: false,
        is_verified: false,
        verificationStatus: 'none' as 'none' | 'pending' | 'active',
        verifiedCategories: [] as string[],
        practitioners: [] as { id: string; name: string; role: string; title: string; status: string; image?: string; schedule?: any; categories?: string[] }[],
        appointments: [] as any[],
        categories: [] as string[],
        galleryImages: [] as string[],
        slug: '',
        stripeConnected: false,
        subscription_status: 'none' as string,
        cancellation_window_hours: 24,
        card_guarantee_enabled: false,
        no_show_fee_percent: 100,
        prepay_no_show_threshold: 2,
        disclaimer: '',
        instagram_url: '',
        facebook_url: '',
        tiktok_url: '',
        messageTemplates: {
            directions: '',
            policy: '',
            preparation: ''
        } as { directions: string; policy: string; preparation: string },
        notificationSettings: {
            newBookings: true,
            cancellations: true,
            reminders: false,
            marketing: false
        },
        is_rewards_enabled: false,
        custom_rewards: null as RewardTier[] | null
    });
    const [customRewards, setCustomRewards] = useState<RewardTier[]>(REWARD_TIERS);
    const [isSavingRewards, setIsSavingRewards] = useState(false);
    const [rewardsSaveSuccess, setRewardsSaveSuccess] = useState(false);
    const [isSavingShield, setIsSavingShield] = useState(false);
    const [shieldSaveSuccess, setShieldSaveSuccess] = useState(false);
    const [isVerificationModalOpen, setIsVerificationModalOpen] = useState(false);
    const [isSubmittingVerification, setIsSubmittingVerification] = useState(false);
    const [isAddPractitionerModalOpen, setIsAddPractitionerModalOpen] = useState(false);
    const [managingScheduleId, setManagingScheduleId] = useState<string | null>(null);
    const [editingPractitionerId, setEditingPractitionerId] = useState<string | null>(null);
    const [newPractitioner, setNewPractitioner] = useState({ name: '', role: '', title: '', categories: [] as string[], image: '' });
    const [showCategorySelector, setShowCategorySelector] = useState(false);
    const [scheduleBuffer, setScheduleBuffer] = useState<any>({});
    const [uploadedDiploma, setUploadedDiploma] = useState<string | null>(null);
    const [uploadedDiplomaFile, setUploadedDiplomaFile] = useState<File | null>(null);
    const [verificationCategory, setVerificationCategory] = useState('Naglar');
    const [loyaltyState, setLoyaltyState] = useState<ProviderLoyaltyState>(getDefaultLoyaltyState());

    const [isCancelModalOpen, setIsCancelModalOpen] = useState(false);
    const [cancellationReason, setCancellationReason] = useState('');
    const [isCancelling, setIsCancelling] = useState(false);
    const [comparisonDuration, setComparisonDuration] = useState(1);

    const getNextPayoutDate = () => {
        const today = new Date();
        const currentYear = today.getFullYear();
        const currentMonth = today.getMonth(); // 0-indexed
        const currentDay = today.getDate();

        let payoutMonth = currentMonth;
        let payoutYear = currentYear;

        if (currentDay >= 25) {
            payoutMonth += 1;
            if (payoutMonth > 11) {
                payoutMonth = 0;
                payoutYear += 1;
            }
        }

        const months = [
            'januari', 'februari', 'mars', 'april', 'maj', 'juni',
            'juli', 'augusti', 'september', 'oktober', 'november', 'december'
        ];

        const capitalizedMonth = months[payoutMonth].charAt(0).toUpperCase() + months[payoutMonth].slice(1);
        return `25 ${capitalizedMonth}`;
    };
    const [isConnectingStripe, setIsConnectingStripe] = useState(false);
    const [isDisconnectingStripe, setIsDisconnectingStripe] = useState(false);
    const [stripeDetailsSubmitted, setStripeDetailsSubmitted] = useState<boolean>(true);
    const [stripeOnboardUrl, setStripeOnboardUrl] = useState<string | null>(null);
    const [stripeConnectError, setStripeConnectError] = useState<string | null>(null);
    const [showTroubleshoot, setShowTroubleshoot] = useState(false);

    useEffect(() => {
        const loadData = () => {
            preventSave.current = true;
            const isIgnored = (c: any) => typeof c === 'string' && ['skönhet', 'skönhetssalong'].includes(c.toLowerCase());
            
            const parseSalonObject = (salon: any) => {
                let mainCategory = '';
                let additionalCategories: string[] = [];

                if (Array.isArray(salon.category)) {
                    const [main, ...additional] = salon.category;
                    mainCategory = isIgnored(main) ? '' : (main || '');
                    additionalCategories = (additional || []).filter((c: any) => !isIgnored(c));
                } else {
                    mainCategory = isIgnored(salon.category) ? '' : (salon.category || '');
                    additionalCategories = (salon.categories || []).filter((c: any) => !isIgnored(c));
                }

                const availability = Array.isArray(salon.availability) ? salon.availability : [];
                const hoursSettings = availability.find((a: any) => a && a.type === 'settings');

                const defaultTemplates = { directions: '', policy: '', preparation: '' };
                const rawTemplates = salon.message_templates || salon.messageTemplates;
                const parsedTemplates = rawTemplates
                    ? (typeof rawTemplates === 'string' ? JSON.parse(rawTemplates) : rawTemplates)
                    : defaultTemplates;

                return {
                    ...salon,
                    category: mainCategory,
                    categories: additionalCategories,
                    isVerified: salon.is_verified !== undefined ? salon.is_verified : (salon.isVerified || false),
                    is_verified: salon.is_verified !== undefined ? salon.is_verified : (salon.isVerified || false),
                    verificationStatus: (salon.is_verified || salon.isVerified)
                        ? ('active' as const)
                        : (salon.verification_requested ? ('pending' as const) : (salon.verificationStatus || 'none' as const)),
                    verifiedCategories: salon.verified_categories || salon.verifiedCategories || [],
                    openingHoursType: hoursSettings?.openingHoursType || 'dynamic',
                    customOpeningHours: hoursSettings?.customOpeningHours || '',
                    notificationSettings: {
                        newBookings: hoursSettings?.notificationSettings?.newBookings ?? true,
                        cancellations: hoursSettings?.notificationSettings?.cancellations ?? true,
                        reminders: hoursSettings?.notificationSettings?.reminders ?? false,
                        marketing: hoursSettings?.notificationSettings?.marketing ?? false
                    },
                    stripeConnected: !!salon.stripe_account_id,
                    tier: (salon.tier || salon.membership_tier || 'pro').toLowerCase(),
                    messageTemplates: {
                        directions: parsedTemplates.directions || '',
                        policy: parsedTemplates.policy || '',
                        preparation: parsedTemplates.preparation || ''
                    },
                    is_rewards_enabled: Boolean(salon.is_rewards_enabled),
                    custom_rewards: salon.custom_rewards || salon.customRewards || null,
                    card_guarantee_enabled: Boolean(salon.card_guarantee_enabled),
                    no_show_fee_percent: salon.no_show_fee_percent ?? 100,
                    prepay_no_show_threshold: salon.prepay_no_show_threshold ?? 2
                };
            };

            const syncLoyaltyFromSalon = (salonObj: any) => {
                if (!salonObj?.id) return;
                const key = `glowbook_provider_loyalty_${salonObj.id}`;
                let stored: Partial<ProviderLoyaltyState> | null = null;
                try {
                    const raw = localStorage.getItem(key);
                    if (raw) stored = JSON.parse(raw);
                } catch {}

                const dbEnabled = Boolean(salonObj.is_rewards_enabled);
                if (!dbEnabled) {
                    setLoyaltyState({
                        ...getDefaultLoyaltyState(),
                        cooldownEndsAt: stored?.cooldownEndsAt || null,
                    });
                } else {
                    setLoyaltyState({
                        ...getDefaultLoyaltyState(),
                        ...stored,
                        enabled: true,
                        status: stored?.deactivationRequestedAt ? 'deactivating' : 'active',
                        activatedAt: stored?.activatedAt || salonObj.created_at || new Date().toISOString(),
                    });
                }
            };

            const fetchFreshData = async (salonId: string) => {
                try {
                    const res = await fetch(`/api/salons/get?id=${salonId}&_t=${Date.now()}`);
                    const data = await res.json();
                    if (data.success && data.salon) {
                        const parsedFresh = parseSalonObject(data.salon);
                        
                        preventSave.current = true;
                        
                        localStorage.setItem('glowbook_salon', JSON.stringify(data.salon));
                        sessionStorage.setItem('glowbook_salon', JSON.stringify(data.salon));
                        
                        if (parsedFresh.duration) {
                            setComparisonDuration(Number(parsedFresh.duration) || 1);
                        }
                        setSalonData(prev => {
                            if (hasUnsavedChanges.current) {
                                return prev;
                            }
                            return { ...prev, ...parsedFresh };
                        });
                        if (parsedFresh.custom_rewards) {
                            setCustomRewards(normalizeRewardTiers(parsedFresh.custom_rewards));
                        }
                        syncLoyaltyFromSalon(data.salon);
                        setComparisonDuration(parsedFresh.duration || 1);
                        if (parsedFresh.category) {
                            setVerificationCategory(parsedFresh.category);
                        }
                        if (parsedFresh.stripeConnected && parsedFresh.id) {
                            fetch(`/api/stripe/connect/onboard?salonId=${parsedFresh.id}`)
                                .then(r => r.json())
                                .then(st => {
                                    if (typeof st.detailsSubmitted === 'boolean') {
                                        setStripeDetailsSubmitted(st.detailsSubmitted);
                                    }
                                })
                                .catch(() => {});
                        }
                        
                        setTimeout(() => {
                            preventSave.current = false;
                        }, 200);
                    }
                } catch (err) {
                    console.error("Failed to fetch fresh salon data:", err);
                }
            };

            const saved = sessionStorage.getItem('glowbook_salon') || localStorage.getItem('glowbook_salon');
            if (saved) {
                const localData = JSON.parse(saved);
                const parsedLocal = parseSalonObject(localData);

                // Fallback to local data first for instant UI
                setSalonData(prev => {
                    if (hasUnsavedChanges.current) {
                        return prev;
                    }
                    return { ...prev, ...parsedLocal };
                });
                if (parsedLocal.custom_rewards) {
                    setCustomRewards(normalizeRewardTiers(parsedLocal.custom_rewards));
                }
                setComparisonDuration(parsedLocal.duration || 1);

                if (parsedLocal.category) {
                    setVerificationCategory(parsedLocal.category);
                }
                syncLoyaltyFromSalon(localData);

                if (localData.id) {
                    fetchFreshData(localData.id);
                }
            }
            
            setTimeout(() => {
                preventSave.current = false;
            }, 100);

            // Clean up legacy un-scoped global loyalty key so salons never inherit another salon's loyalty state
            localStorage.removeItem('glowbook_provider_loyalty');

            // Load notifications
            const savedNotifications = localStorage.getItem('glowbook_provider_notifications');
            if (savedNotifications) {
                try { setNotifications(JSON.parse(savedNotifications)); } catch { }
            }
        };

        loadData();
        window.addEventListener('glowbook_update', loadData);
        window.addEventListener('storage', loadData);

        return () => {
            window.removeEventListener('glowbook_update', loadData);
            window.removeEventListener('storage', loadData);
        };
    }, []);

    const markNotificationAsRead = (id: string) => {
        const updated = notifications.map(n => n.id === id ? { ...n, read: true } : n);
        setNotifications(updated);
        localStorage.setItem('glowbook_provider_notifications', JSON.stringify(updated));
    };

    const hasUnreadNotifications = notifications.some(n => !n.read);

    // Sync Language and Currency when country changes
    useEffect(() => {
        const countryData = NORDIC_COUNTRIES.find(c => c.name === salonData.country);
        if (countryData) {
            // Only update context if it differs to avoid loops
            if (countryData.language !== language) {
                setLanguage(countryData.language as any);
            }
            setCurrency(countryData.currency);
        }
    }, [salonData.country, language, setLanguage, setCurrency]);

    const [isImageUploading, setIsImageUploading] = useState(false);

    const handleImageUpload = (type: 'profile' | 'background' | 'gallery', file: File) => {
        setIsImageUploading(true);

        const uploadToBlob = async (fileToUpload: File) => {
            try {
                const formData = new FormData();
                formData.append('file', fileToUpload);

                const response = await fetch('/api/blob/upload', {
                    method: 'POST',
                    body: formData
                });

                const data = await response.json().catch(() => ({}));
                if (!response.ok || !data.success || !data.url) {
                    throw new Error(data.error || 'Uppladdningen misslyckades.');
                }

                if (type === 'gallery') {
                    setSalonData(prev => ({
                        ...prev,
                        galleryImages: [...(prev.galleryImages || []), data.url]
                    }));
                } else {
                    setSalonData(prev => ({
                        ...prev,
                        [type === 'profile' ? 'profileImage' : 'backgroundImage']: data.url
                    }));
                }
            } catch (err: any) {
                console.error('Image upload error:', err);
                alert(`Det gick inte att ladda upp bilden: ${err.message}`);
            } finally {
                setIsImageUploading(false);
            }
        };

        const reader = new FileReader();
        reader.onerror = () => {
            setIsImageUploading(false);
            alert('Kunde inte läsa bildfilen. Försök med en JPG- eller PNG-bild.');
        };
        reader.onloadend = () => {
            const img = new Image();
            img.onerror = () => {
                if (file.size <= 4 * 1024 * 1024) {
                    uploadToBlob(file);
                } else {
                    setIsImageUploading(false);
                    alert('Bildformatet kunde inte komprimeras. Försök med en mindre JPG- eller PNG-bild (max 4 MB).');
                }
            };
            img.onload = () => {
                const canvas = document.createElement('canvas');
                const MAX_WIDTH = type === 'background' ? 1920 : type === 'gallery' ? 1200 : 1000;
                const MAX_HEIGHT = type === 'background' ? 1080 : type === 'gallery' ? 1200 : 1000;
                let width = img.width;
                let height = img.height;

                if (width > MAX_WIDTH) {
                    height *= MAX_WIDTH / width;
                    width = MAX_WIDTH;
                }
                if (height > MAX_HEIGHT) {
                    width *= MAX_HEIGHT / height;
                    height = MAX_HEIGHT;
                }

                canvas.width = width;
                canvas.height = height;
                const ctx = canvas.getContext('2d');
                ctx?.drawImage(img, 0, 0, width, height);

                canvas.toBlob(async (blob) => {
                    if (!blob) {
                        if (file.size <= 4 * 1024 * 1024) {
                            await uploadToBlob(file);
                        } else {
                            setIsImageUploading(false);
                            alert('Kunde inte komprimera bilden.');
                        }
                        return;
                    }
                    const compressedFile = new File([blob], `${type}-${Date.now()}.jpg`, { type: 'image/jpeg' });
                    await uploadToBlob(compressedFile);
                }, 'image/jpeg', 0.85);
            };
            img.src = reader.result as string;
        };
        reader.readAsDataURL(file);
    };

    const removeGalleryImage = (index: number) => {
        setSalonData(prev => ({
            ...prev,
            galleryImages: (prev.galleryImages || []).filter((_, i) => i !== index)
        }));
    };

    const [isSaving, setIsSaving] = useState(false);
    const [saveStatus, setSaveStatus] = useState<'idle' | 'success' | 'error'>('idle');
    const [errorMessage, setErrorMessage] = useState('');
    const preventSave = useRef(true);
    const hasUnsavedChanges = useRef(false);
    const isFirstRender = useRef(true);
    const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const handleSave = async (dataToSave = salonData) => {
        if (isSaving) return;
        setIsSaving(true);
        setSaveStatus('idle');
        setErrorMessage('');
        const salonId = dataToSave.id || (dataToSave.name ? dataToSave.name.toLowerCase().replace(/\s+/g, '-') : `salon-${Date.now()}`);

        // Auto-generate slug from name for all tiers to ensure URL matches salon name
        const computedSlug = dataToSave.name
            ? slugifySalonName(dataToSave.name)
            : (dataToSave as any).slug;

        const updatedData = {
            ...dataToSave,
            id: salonId,
            currency: currency,
            slug: computedSlug,
            openingHoursSettings: {
                type: 'settings',
                openingHoursType: (dataToSave as any).openingHoursType || 'dynamic',
                customOpeningHours: (dataToSave as any).customOpeningHours || '',
                notificationSettings: (dataToSave as any).notificationSettings
            },
            notificationSettings: (dataToSave as any).notificationSettings
        };
        
        // Critical fix: Never send availability or services from the settings tab to prevent overwriting with stale data
        delete (updatedData as any).availability;
        delete (updatedData as any).services;
        
        // Prevent deleting practitioners when saving settings on tabs other than practitioners
        if (activeTab !== 'practitioners') {
            delete (updatedData as any).practitioners;
        }

        // Sync with server
        try {
            const response = await fetch('/api/salons/update', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(updatedData)
            });

            if (!response.ok) {
                const errData = await response.json();
                console.error('Failed to sync salon data to server:', errData);
                setSaveStatus('error');
                setErrorMessage(errData.error || errData.details || 'Kunde inte spara');
            } else {
                setSaveStatus('success');
                hasUnsavedChanges.current = false;
                setTimeout(() => setSaveStatus('idle'), 3000);
            }
        } catch (error: any) {
            console.error('Network error during salon sync:', error);
            setSaveStatus('error');
            setErrorMessage(error.message || 'Nätverksfel');
        } finally {
            setIsSaving(false);
        }

        // Merge with existing cached data to preserve services, availability, etc.
        const saved = sessionStorage.getItem('glowbook_salon') || localStorage.getItem('glowbook_salon');
        let mergedData: any = { ...updatedData };
        if (saved) {
            try {
                const parsed = JSON.parse(saved);
                mergedData = {
                    ...parsed,
                    ...updatedData,
                };
            } catch (e) {
                console.error("Error parsing saved salon data:", e);
            }
        } else {
            mergedData = {
                ...updatedData,
                services: (dataToSave as any).services || [],
                availability: (dataToSave as any).availability || [],
                practitioners: (dataToSave as any).practitioners || []
            };
        }

        sessionStorage.setItem('glowbook_salon', JSON.stringify(mergedData));
        localStorage.setItem('glowbook_salon', JSON.stringify(mergedData));
        setSavedSuccess(true);
        setTimeout(() => setSavedSuccess(false), 3000);
    };

    // Auto-save: debounce 1.5s after salonData changes (skip loadData hydration)
    useEffect(() => {
        if (preventSave.current) return;
        hasUnsavedChanges.current = true;
        if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
        saveTimerRef.current = setTimeout(() => {
            handleSave(salonData);
        }, 1500);
        return () => {
            if (saveTimerRef.current) {
                clearTimeout(saveTimerRef.current);
            }
        };
    }, [salonData]);

    const loyaltyInfo = calculateLoyaltyStatus(loyaltyState, new Date());

    const handleActivateLoyalty = async () => {
        const updated: ProviderLoyaltyState = {
            enabled: true,
            status: 'active',
            activatedAt: new Date().toISOString(),
            deactivationRequestedAt: null,
            deactivatedAt: null,
            cooldownEndsAt: null,
        };
        setLoyaltyState(updated);
        if (salonData.id) localStorage.setItem(`glowbook_provider_loyalty_${salonData.id}`, JSON.stringify(updated));

        // Sync is_rewards_enabled: true to backend
        if (salonData.id) {
            try {
                await fetch('/api/salons/update', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        id: salonData.id,
                        is_rewards_enabled: true
                    })
                });
                setSalonData(prev => ({ ...prev, is_rewards_enabled: true }));
            } catch (err) {
                console.error('Failed to sync is_rewards_enabled:', err);
            }
        }
    };

    const handleDeactivateLoyalty = async () => {
        const updated: ProviderLoyaltyState = {
            ...loyaltyState,
            deactivationRequestedAt: new Date().toISOString(),
        };
        setLoyaltyState(updated);
        if (salonData.id) localStorage.setItem(`glowbook_provider_loyalty_${salonData.id}`, JSON.stringify(updated));

        // Sync is_rewards_enabled: false to backend
        if (salonData.id) {
            try {
                await fetch('/api/salons/update', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        id: salonData.id,
                        is_rewards_enabled: false
                    })
                });
                setSalonData(prev => ({ ...prev, is_rewards_enabled: false }));
            } catch (err) {
                console.error('Failed to sync is_rewards_enabled:', err);
            }
        }
    };

    const handleUpdateTierPoints = (index: number, points: number) => {
        setCustomRewards(prev => prev.map((tier, idx) => {
            if (idx !== index) return tier;
            const discount = tier.discountAmount || 50;
            return {
                ...tier,
                pointsCost: points,
                label: `${discount} kr rabatt`,
                description: `Dra av ${discount} kr på din bokning`,
                options: [{ id: `r_${points}_${discount}`, label: `${discount} kr rabatt`, description: 'Dras av direkt vid betalning', icon: 'Banknote' }]
            };
        }));
    };

    const handleUpdateTierDiscount = (index: number, discount: number) => {
        setCustomRewards(prev => prev.map((tier, idx) => {
            if (idx !== index) return tier;
            return {
                ...tier,
                discountAmount: discount,
                label: `${discount} kr rabatt`,
                description: `Dra av ${discount} kr på din bokning`,
                options: [{ id: `r_${tier.pointsCost}_${discount}`, label: `${discount} kr rabatt`, description: 'Dras av direkt vid betalning', icon: 'Banknote' }]
            };
        }));
    };

    const handleAddTier = () => {
        const lastTier = customRewards[customRewards.length - 1];
        const nextPoints = lastTier ? lastTier.pointsCost + 200 : 200;
        const nextDiscount = lastTier ? lastTier.discountAmount + 50 : 50;
        setCustomRewards(prev => [
            ...prev,
            {
                pointsCost: nextPoints,
                discountAmount: nextDiscount,
                label: `${nextDiscount} kr rabatt`,
                description: `Dra av ${nextDiscount} kr på din bokning`,
                options: [{ id: `r_${nextPoints}_${nextDiscount}`, label: `${nextDiscount} kr rabatt`, description: 'Dras av direkt vid betalning', icon: 'Banknote' }]
            }
        ]);
    };

    const handleRemoveTier = (index: number) => {
        if (customRewards.length <= 1) return;
        setCustomRewards(prev => prev.filter((_, idx) => idx !== index));
    };

    const handleSaveCustomRewards = async () => {
        if (!salonData.id) return;
        setIsSavingRewards(true);
        try {
            await fetch('/api/salons/update', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    id: salonData.id,
                    custom_rewards: customRewards
                })
            });
            setSalonData(prev => ({ ...prev, custom_rewards: customRewards }));
            setRewardsSaveSuccess(true);
            setTimeout(() => setRewardsSaveSuccess(false), 3000);
        } catch (err) {
            console.error('Failed to save custom rewards:', err);
        } finally {
            setIsSavingRewards(false);
        }
    };

    const handleResetRewardsToDefault = () => {
        setCustomRewards(REWARD_TIERS);
    };

    const [isCheckoutOpen, setIsCheckoutOpen] = useState(false);
    const [selectedTier, setSelectedTier] = useState<string | null>(null);

    const handleUpgradeClick = async (tier: 'bas' | 'pro' | 'luxe') => {
        try {
            const response = await fetch('/api/stripe/subscription', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    tier,
                    duration: comparisonDuration,
                    salonId: salonData.id,
                    salonEmail: salonData.email
                }),
            });

            const data = await response.json();
            if (data.url) {
                window.location.href = data.url;
            } else {
                alert(data.error || 'Kunde inte skapa betalningssession');
            }
        } catch (error) {
            console.error('Error during upgrade:', error);
            alert('Ett oväntat fel uppstod');
        }
    };

    const confirmUpgrade = () => {
        const updated = {
            ...salonData,
            tier: selectedTier || 'pro',
            duration: comparisonDuration
        };
        setSalonData(updated as any);
        sessionStorage.setItem('glowbook_salon', JSON.stringify(updated));

        setIsCheckoutOpen(false);
        setSavedSuccess(true);
        setTimeout(() => setSavedSuccess(false), 3000);

        window.dispatchEvent(new Event('glowbook_update'));
    };

    const [isReactivating, setIsReactivating] = useState(false);
    const [cancelConfirmation, setCancelConfirmation] = useState<string | null>(null);
    const [isDeleteAccountModalOpen, setIsDeleteAccountModalOpen] = useState(false);
    const [isDeletingAccount, setIsDeletingAccount] = useState(false);

    const handleDeleteAccount = async () => {
        setIsDeletingAccount(true);
        try {
            const response = await fetch('/api/auth/delete-account', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ salonId: salonData.id, email: salonData.email }),
            });
            const data = await response.json().catch(() => ({}));
            if (response.ok && data.success) {
                localStorage.removeItem('glowbook_salon');
                sessionStorage.removeItem('glowbook_salon');
                localStorage.removeItem('glowbook_customer');
                sessionStorage.removeItem('glowbook_customer');
                localStorage.removeItem('glowbook_onboarding_draft');
                sessionStorage.removeItem('glowbook_onboarding_draft');
                window.dispatchEvent(new Event('glowbook_update'));
                window.location.href = '/';
            } else {
                alert(data.error || 'Kunde inte ta bort kontot.');
            }
        } catch (err) {
            console.error('Error deleting account:', err);
            alert('Ett nätverksfel uppstod vid borttagning av kontot.');
        } finally {
            setIsDeletingAccount(false);
        }
    };

    const handleCancelMembership = async () => {
        setIsCancelling(true);
        try {
            const response = await fetch('/api/stripe/cancel', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ salonId: salonData.id, salonEmail: salonData.email, reason: cancellationReason })
            });
            const data = await response.json();
            if (data.success) {
                const nextStatus = data.subscription_status || 'canceling';
                const updated = {
                    ...salonData,
                    subscription_status: nextStatus
                };
                setSalonData(updated as any);
                localStorage.setItem('glowbook_salon', JSON.stringify(updated));
                sessionStorage.setItem('glowbook_salon', JSON.stringify(updated));
                localStorage.setItem('glowbook_last_mutation', Date.now().toString());
                sessionStorage.setItem('glowbook_last_mutation', Date.now().toString());
                window.dispatchEvent(new Event('glowbook_update'));

                setIsCancelModalOpen(false);
                setCancelConfirmation(
                    data.emailSent
                        ? 'Ditt medlemskap är nu uppsagt! En bekräftelse har skickats till din e-post och inga fler avgifter kommer att dras.'
                        : 'Ditt medlemskap är nu uppsagt! Inga fler avgifter kommer att dras efter innevarande period.'
                );
                setSavedSuccess(true);
                setTimeout(() => setSavedSuccess(false), 4000);
            } else {
                alert(data.error || 'Kunde inte avsluta medlemskap');
            }
        } catch (error) {
            console.error('Error canceling membership:', error);
            alert('Ett nätverksfel uppstod.');
        } finally {
            setIsCancelling(false);
        }
    };

    const handleReactivateMembership = async () => {
        setIsReactivating(true);
        try {
            const response = await fetch('/api/stripe/reactivate', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ salonId: salonData.id })
            });
            const data = await response.json();
            if (data.success) {
                const updated = {
                    ...salonData,
                    subscription_status: 'active'
                };
                setSalonData(updated as any);
                sessionStorage.setItem('glowbook_salon', JSON.stringify(updated));
                window.dispatchEvent(new Event('glowbook_update'));
                
                setSavedSuccess(true);
                setTimeout(() => setSavedSuccess(false), 3000);
            } else {
                alert(data.error || 'Kunde inte återaktivera medlemskap');
            }
        } catch (error) {
            console.error('Error reactivating membership:', error);
            alert('Ett nätverksfel uppstod.');
        } finally {
            setIsReactivating(false);
        }
    };

    const handleStripeConnect = async () => {
        if (isConnectingStripe) return;
        setIsConnectingStripe(true);
        setStripeConnectError(null);
        try {
            const response = await fetch('/api/stripe/connect/onboard', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ salonId: salonData.id })
            });
            const data = await response.json();
            if (data.url) {
                if (salonData.stripeConnected && stripeDetailsSubmitted) {
                    window.open(data.url, '_blank');
                } else if (salonData.stripeConnected && !stripeDetailsSubmitted) {
                    window.location.href = data.url;
                } else {
                    setStripeOnboardUrl(data.url);
                }
            } else {
                setStripeConnectError(data.error || 'Kunde inte starta Stripe-anslutning');
            }
        } catch (err) {
            console.error('Error connecting Stripe:', err);
            setStripeConnectError('Ett nätverksfel uppstod under anslutningen');
        } finally {
            setIsConnectingStripe(false);
        }
    };

    const handleDisconnectStripe = async () => {
        const confirmMsg = "Är du säker på att du vill koppla från det online-betalsystemet? Om du gör det försvinner möjligheten för dina kunder att betala via Klarna och kort direkt vid bokning. Din salong kan då endast erbjuda betalning på plats.";
        if (!window.confirm(confirmMsg)) return;

        setIsDisconnectingStripe(true);
        try {
            const response = await fetch('/api/salons/update', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    id: salonData.id,
                    stripe_account_id: null
                })
            });
            const data = await response.json();
            if (data.success) {
                // Update local storage and state
                const saved = sessionStorage.getItem('glowbook_salon') || localStorage.getItem('glowbook_salon');
                if (saved) {
                    try {
                        const raw = JSON.parse(saved);
                        const mergedRaw = { ...raw, stripe_account_id: null };
                        localStorage.setItem('glowbook_salon', JSON.stringify(mergedRaw));
                        sessionStorage.setItem('glowbook_salon', JSON.stringify(mergedRaw));
                    } catch (e) {}
                }

                setSalonData(prev => ({
                    ...prev,
                    stripeConnected: false,
                    stripe_account_id: null
                }));

                alert("Online-betalsystemet har kopplats från framgångsrikt.");
            } else {
                alert(data.error || "Kunde inte koppla från Stripe.");
            }
        } catch (err) {
            console.error('Error disconnecting Stripe:', err);
            alert("Ett nätverksfel uppstod under frånkopplingen.");
        } finally {
            setIsDisconnectingStripe(false);
        }
    };

    const TABS = [
        { key: 'profile' as TabKey, label: t('tab_profile'), icon: User },
        { key: 'membership' as TabKey, label: t('tab_membership'), icon: Shield },
        { key: 'payments' as TabKey, label: 'Betalningar', icon: Wallet },
        { key: 'loyalty' as TabKey, label: 'Lojalitet', icon: Star },
        {
            key: 'inbox' as TabKey,
            label: 'Inkorg',
            icon: MessageSquare,
            badge: hasUnreadNotifications
        },
        { key: 'notifications' as TabKey, label: 'Notiser & Policy', icon: Bell },
        { key: 'marketing' as TabKey, label: t('tab_marketing'), icon: Sparkles },
        { key: 'templates' as TabKey, label: t('tab_templates'), icon: ClipboardList },
        ...(salonData.tier === 'luxe' ? [{ key: 'practitioners' as TabKey, label: t('tab_practitioners'), icon: Users }] : []),
    ];

    return (
        <div className="p-5 sm:p-8 lg:p-10 max-w-7xl mx-auto space-y-8">
            <main className="w-full space-y-8">
                <div className="mb-6 flex flex-col md:flex-row md:items-end justify-between gap-4 pb-2 border-b border-white/[0.06]">
                    <div>
                        <div className="flex items-center gap-2 mb-1">
                            <span className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#C2A26A]">
                                {activeTab === 'inbox' ? 'Kommunikation' : activeTab === 'marketing' ? 'Tillväxt' : activeTab === 'loyalty' ? 'Kundrelationer' : 'Inställningar'}
                            </span>
                        </div>
                        <h1 
                            className="text-3xl sm:text-4xl font-normal text-white tracking-tight inline-flex items-center gap-2"
                            style={{ fontFamily: 'var(--font-cormorant), "Cormorant Garamond", Georgia, serif' }}
                        >
                            {activeTab === 'inbox' ? 'Inkorg & Meddelanden' : activeTab === 'marketing' ? 'Marknadsföring' : activeTab === 'loyalty' ? 'Lojalitet & Rewards' : (t('settings_title') || 'Inställningar')}
                            {salonData.isVerified && (
                                <div className="p-1 bg-[#C2A26A] text-black rounded-full shadow-lg" title="Verifierad Utförare">
                                    <Check size={12} strokeWidth={3} />
                                </div>
                            )}
                        </h1>
                        <p className="text-xs text-neutral-400 mt-1">
                            {activeTab === 'inbox' 
                                ? 'Meddelanden från kunder, bokningsförfrågningar och Glowbook Support.' 
                                : activeTab === 'marketing' 
                                ? 'Dela din profil, skapa direktlänkar till dina sociala medier och nå nya kunder.' 
                                : activeTab === 'loyalty' 
                                ? 'Belöna dina återkommande kunder med poäng och personliga erbjudanden.' 
                                : (t('settings_desc') || 'Hantera din profil, dina uppgifter och ditt medlemskap.')}
                        </p>
                    </div>
                </div>

                {/* Sub-tab pills for system/configuration settings */}
                {['profile', 'practitioners', 'membership', 'payments', 'notifications', 'templates'].includes(activeTab) && (
                    <div className="flex flex-wrap gap-2 pb-4 border-b border-white/[0.06]">
                        {[
                            { key: 'profile', label: 'Profil & Verksamhet' },
                            ...(salonData.tier === 'luxe' ? [{ key: 'practitioners', label: 'Personal & Schema' }] : []),
                            { key: 'membership', label: 'Medlemskap' },
                            { key: 'payments', label: 'Betalningar & Stripe' },
                            { key: 'notifications', label: 'Notiser & Policy' },
                            { key: 'templates', label: 'Meddelandemallar' },
                        ].map((item) => (
                            <button
                                key={item.key}
                                onClick={() => setActiveTab(item.key as any)}
                                className={clsx(
                                    "px-4 py-2 rounded-xl text-xs font-medium transition-all",
                                    activeTab === item.key
                                        ? "bg-white/[0.08] text-[#DFCA9B] border border-white/[0.1]"
                                        : "text-neutral-400 hover:text-white hover:bg-white/[0.04]"
                                )}
                            >
                                {item.label}
                            </button>
                        ))}
                    </div>
                )}

                {/* Full-width Content Area */}
                <div className="w-full space-y-8">

                        {/* ===== PROFIL & KONTO TAB ===== */}
                        {activeTab === 'profile' && (
                            <>
                                {/* Salon Section */}
                                <section className="bg-card p-8 rounded-3xl border border-border shadow-sm space-y-6">
                                    <div className="flex items-center gap-3 mb-2">
                                        <div className="p-2 bg-champagne-50 dark:bg-champagne-950 text-champagne-700 dark:text-champagne-400 rounded-lg">
                                            <Store size={20} />
                                        </div>
                                        <h2 className="text-xl font-bold text-foreground">Salongsuppgifter</h2>
                                    </div>

                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                        <div className="md:col-span-2">
                                            <label className="block text-sm font-bold text-foreground mb-2">{t('label_business_name')}</label>
                                            <input
                                                type="text"
                                                value={salonData.name}
                                                onChange={(e) => setSalonData({ ...salonData, name: e.target.value })}
                                                className="w-full px-4 py-3 rounded-xl border border-border bg-card text-foreground focus:border-champagne-500 outline-none transition-all placeholder:text-foreground/30"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-sm font-bold text-foreground mb-2">{t('label_country')}</label>
                                            <select
                                                value={salonData.country}
                                                onChange={(e) => setSalonData({ ...salonData, country: e.target.value, municipality: '' })}
                                                className="w-full px-4 py-3 rounded-xl border border-border bg-card text-foreground focus:border-champagne-500 outline-none transition-all"
                                            >
                                                {NORDIC_COUNTRIES.map(c => <option key={c.code} value={c.name} className="bg-card">{c.name}</option>)}
                                            </select>
                                        </div>
                                        <div>
                                            <label className="block text-sm font-bold text-foreground mb-2">{t('label_municipality')}</label>
                                            <select
                                                value={salonData.municipality}
                                                onChange={(e) => setSalonData({ ...salonData, municipality: e.target.value })}
                                                className="w-full px-4 py-3 rounded-xl border border-border bg-card text-foreground focus:border-champagne-500 outline-none transition-all"
                                            >
                                                <option value="" className="bg-card">{t('location_search_placeholder')}</option>
                                                {getMunicipalities(NORDIC_COUNTRIES.find(c => c.name === salonData.country)?.code || 'SE').map(m => (
                                                    <option key={m} value={m} className="bg-card">{m}</option>
                                                ))}
                                            </select>
                                        </div>
                                        <div className="md:col-span-2">
                                            <label className="block text-sm font-bold text-foreground mb-2">{t('label_address')}</label>
                                            <div className="relative">
                                                <MapPin className="absolute left-3 top-3.5 text-foreground/30" size={18} />
                                                <input
                                                    type="text"
                                                    value={salonData.address}
                                                    onChange={(e) => setSalonData({ ...salonData, address: e.target.value })}
                                                    placeholder={t('label_address_placeholder')}
                                                    className="w-full pl-10 pr-4 py-3 rounded-xl border border-border bg-card text-foreground focus:border-champagne-500 outline-none transition-all placeholder:text-foreground/30"
                                                />
                                            </div>
                                        </div>
                                        <div className="md:col-span-2">
                                            <label className="block text-sm font-bold text-foreground mb-2">{t('label_main_category')}</label>
                                            <div className="relative">
                                                <select
                                                    value={salonData.category}
                                                    onChange={(e) => setSalonData({ ...salonData, category: e.target.value })}
                                                    className="w-full px-5 py-4 rounded-xl border border-border bg-card text-foreground focus:border-champagne-500 outline-none transition-all shadow-sm appearance-none cursor-pointer font-bold"
                                                >
                                                    <option value="">Välj huvudkategori...</option>
                                                    <option value="Fransar & Bryn">Fransar & Bryn</option>
                                                    <option value="Hårvård">Hårvård</option>
                                                    <option value="Naglar">Naglar</option>
                                                    <option value="Massage">Massage</option>
                                                    <option value="Hudvård">Hudvård</option>
                                                    <option value="Estetisk Injektion">Estetisk Injektion</option>
                                                    <option value="Tatuering">Tatuering</option>
                                                    <option value="Fotvård">Fotvård</option>
                                                    <option value="Spa">Spa</option>
                                                    <option value="Makeup">Makeup</option>
                                                    <option value="Barberare">Barberare</option>
                                                    <option value="Piercing">Piercing</option>
                                                    {/* Defensive option: If the current category in the state is a custom/legacy value (which isn't generic "skönhet" or "skönhetssalong"), render it so it select-maps correctly */}
                                                    {salonData.category && 
                                                     !["Fransar & Bryn", "Hårvård", "Naglar", "Massage", "Hudvård", "Estetisk Injektion", "Tatuering", "Fotvård", "Spa", "Makeup", "Barberare", "Piercing"].includes(salonData.category) && 
                                                     !['skönhet', 'skönhetssalong'].includes(salonData.category.toLowerCase()) && (
                                                        <option value={salonData.category}>{salonData.category}</option>
                                                    )}
                                                </select>
                                                <div className="absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none text-foreground/30">
                                                    <ChevronDown size={20} />
                                                </div>
                                            </div>
                                            
                                            <div className="mt-6 border-t border-border/30 pt-6">
                                                <label className="block text-sm font-bold text-foreground mb-2">Öppettider på profil</label>
                                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                                    <div className="relative">
                                                        <select
                                                            value={(salonData as any).openingHoursType || 'dynamic'}
                                                            onChange={(e) => setSalonData({ ...salonData, openingHoursType: e.target.value } as any)}
                                                            className="w-full px-5 py-4 rounded-xl border border-border bg-card text-foreground focus:border-champagne-500 outline-none transition-all shadow-sm appearance-none cursor-pointer font-bold"
                                                        >
                                                            <option value="dynamic">Öppet enligt tidsbokning (rekommenderas)</option>
                                                            <option value="fixed">Fasta öppettider</option>
                                                        </select>
                                                        <div className="absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none text-foreground/30">
                                                            <ChevronDown size={20} />
                                                        </div>
                                                    </div>
                                                    
                                                    {((salonData as any).openingHoursType === 'fixed') && (
                                                        <input
                                                            type="text"
                                                            value={(salonData as any).customOpeningHours || ''}
                                                            onChange={(e) => setSalonData({ ...salonData, customOpeningHours: e.target.value } as any)}
                                                            placeholder="T.ex. Vardagar 09:00 - 18:00"
                                                            className="w-full px-4 py-4 rounded-xl border border-border bg-card text-foreground focus:border-champagne-500 outline-none transition-all placeholder:text-foreground/30 font-bold"
                                                        />
                                                    )}
                                                </div>
                                                <p className="text-[10px] text-foreground/30 mt-2 pl-1 flex items-center gap-2">
                                                    <Clock size={12} />
                                                    Välj om din profil ska visa "Öppet enligt tidsbokning" (för rörliga tider) eller ange fasta öppettider.
                                                </p>
                                            </div>
                                            
                                            <div className="mt-6">
                                                <label className="block text-xs font-black uppercase tracking-widest text-foreground/30 mb-3">Ytterligare kategorier (synlighet)</label>
                                                <div className="flex flex-wrap gap-2">
                                                    {["Naglar", "Hudvård", "Hårvård", "Massage", "Fransar & Bryn", "Estetisk Injektion", "Tatuering", "Spa", "Makeup", "Fotvård", "Kiropraktik", "Naprapati", "Tandblekning", "Piercing", "Barberare"].map(cat => {
                                                        const isMain = salonData.category === cat;
                                                        const isSelected = (salonData.categories || []).includes(cat) || isMain;
                                                        
                                                        return (
                                                            <button
                                                                key={cat}
                                                                type="button"
                                                                disabled={isMain}
                                                                onClick={() => {
                                                                    const currentCats = salonData.categories || [];
                                                                    if (currentCats.includes(cat)) {
                                                                        setSalonData({
                                                                            ...salonData,
                                                                            categories: currentCats.filter(c => c !== cat)
                                                                        });
                                                                    } else {
                                                                        setSalonData({
                                                                            ...salonData,
                                                                            categories: [...currentCats, cat]
                                                                        });
                                                                    }
                                                                }}
                                                                className={clsx(
                                                                    "px-3 py-1.5 rounded-xl text-[10px] font-bold transition-all border",
                                                                    isSelected 
                                                                        ? "bg-violet-600 text-white border-violet-600 shadow-md" 
                                                                        : "bg-card text-foreground/40 border-border hover:border-violet-300 hover:text-violet-500",
                                                                    isMain && "opacity-50 cursor-not-allowed"
                                                                )}
                                                            >
                                                                {cat}
                                                            </button>
                                                        );
                                                    })}
                                                </div>
                                            </div>
 
                                            <p className="text-[10px] text-foreground/30 mt-4 pl-1 flex items-center gap-2">
                                                <Info size={12} />
                                                Huvudkategorin styr din primära placering. Ytterligare kategorier gör att du även dyker upp vid filtrering och sökning inom dessa områden.
                                            </p>
                                        </div>
                                        <div className="md:col-span-2">
                                            <label className="block text-sm font-bold text-foreground mb-2">Beskrivning (Om oss)</label>
                                            <textarea
                                                value={salonData.description}
                                                onChange={(e) => setSalonData({ ...salonData, description: e.target.value })}
                                                placeholder="Berätta kort om din verksamhet..."
                                                className="w-full px-4 py-3 rounded-xl border border-border bg-card text-foreground focus:border-champagne-500 outline-none transition-all min-h-[120px] resize-none"
                                            />
                                            <p className="text-[10px] text-foreground/40 mt-2 italic">Denna text visas på din offentliga profilsida under sektionen "Om oss".</p>
                                        </div>

                                        <div className="md:col-span-2 border-t border-border pt-6">
                                            <label className="block text-sm font-bold text-foreground mb-2">Viktigt meddelande / Inforuta (t.ex. vid semester)</label>
                                            <textarea
                                                value={salonData.disclaimer || ''}
                                                onChange={(e) => setSalonData({ ...salonData, disclaimer: e.target.value })}
                                                placeholder="Skriv ett meddelande som visas högst upp på din bokningssida (t.ex. 'Vi har semesterstängt vecka 28-30' eller information om vägarbeten)..."
                                                className="w-full px-4 py-3 rounded-xl border border-border bg-card text-foreground focus:border-champagne-500 outline-none transition-all min-h-[80px] resize-none"
                                            />
                                            <p className="text-[10px] text-foreground/40 mt-2 italic">Lämna tomt om du inte har något meddelande att visa just nu. Om text skrivs in här, visas den som en framträdande ruta högst upp på bokningssidan.</p>
                                        </div>
                                    </div>
                                </section>

                                {/* Sociala Medier Section */}
                                <section className="bg-card p-8 rounded-3xl border border-border shadow-sm space-y-6">
                                    <div className="flex items-center gap-3 mb-2">
                                        <div className="p-2 bg-blue-50 dark:bg-blue-950/30 text-blue-700 dark:text-blue-400 rounded-lg">
                                            <Instagram size={20} />
                                        </div>
                                        <h2 className="text-xl font-bold text-foreground">Sociala Medier</h2>
                                    </div>

                                    <div className="grid grid-cols-1 gap-6">
                                        <div>
                                            <label className="block text-sm font-bold text-foreground mb-2">Instagram URL</label>
                                            <input
                                                type="url"
                                                placeholder="https://instagram.com/din_salong"
                                                value={salonData.instagram_url || ''}
                                                onChange={(e) => setSalonData({ ...salonData, instagram_url: e.target.value })}
                                                className="w-full px-4 py-3 rounded-xl border border-border bg-card text-foreground focus:border-champagne-500 outline-none transition-all placeholder:text-foreground/30"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-sm font-bold text-foreground mb-2">Facebook URL</label>
                                            <input
                                                type="url"
                                                placeholder="https://facebook.com/din_salong"
                                                value={salonData.facebook_url || ''}
                                                onChange={(e) => setSalonData({ ...salonData, facebook_url: e.target.value })}
                                                className="w-full px-4 py-3 rounded-xl border border-border bg-card text-foreground focus:border-champagne-500 outline-none transition-all placeholder:text-foreground/30"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-sm font-bold text-foreground mb-2">TikTok URL</label>
                                            <input
                                                type="url"
                                                placeholder="https://tiktok.com/@din_salong"
                                                value={salonData.tiktok_url || ''}
                                                onChange={(e) => setSalonData({ ...salonData, tiktok_url: e.target.value })}
                                                className="w-full px-4 py-3 rounded-xl border border-border bg-card text-foreground focus:border-champagne-500 outline-none transition-all placeholder:text-foreground/30"
                                            />
                                        </div>
                                    </div>
                                </section>

                                {/* Salon Appearance Section */}
                                <section className="bg-card p-8 rounded-3xl border border-border shadow-sm space-y-6">
                                    <div className="flex items-center gap-3 mb-2">
                                        <div className="p-2 bg-purple-50 dark:bg-purple-950/30 text-purple-700 dark:text-purple-400 rounded-lg">
                                            <ImageIcon size={20} />
                                        </div>
                                        <h2 className="text-xl font-bold text-foreground">{t('salon_appearance_title')}</h2>
                                    </div>

                                    <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
                                        {/* Profile Picture */}
                                        <div className="relative aspect-square bg-foreground/5 rounded-2xl overflow-hidden group border border-border flex items-center justify-center">
                                            {salonData.profileImage ? (
                                                <img src={salonData.profileImage} className="w-full h-full object-cover" alt="Profile" />
                                            ) : (
                                                <div className="text-foreground/40 flex flex-col items-center gap-2">
                                                    <Camera size={32} />
                                                    <span className="text-sm font-medium">Profilbild</span>
                                                </div>
                                            )}
                                            {isImageUploading && (
                                                <div className="absolute inset-0 bg-black/60 backdrop-blur-sm flex flex-col items-center justify-center text-white z-20 space-y-2">
                                                    <div className="w-8 h-8 border-4 border-champagne-500 border-t-transparent rounded-full animate-spin" />
                                                    <span className="text-[10px] font-bold tracking-widest uppercase text-champagne-300">Laddar upp...</span>
                                                </div>
                                            )}
                                            <label className="absolute inset-0 bg-black/25 opacity-100 md:opacity-0 md:group-hover:opacity-100 transition-opacity flex items-end md:items-center justify-center p-3 cursor-pointer">
                                                <input
                                                    type="file"
                                                    accept="image/*"
                                                    className="sr-only"
                                                    onChange={(e) => {
                                                        const file = e.target.files?.[0];
                                                        e.target.value = '';
                                                        if (file) handleImageUpload('profile', file);
                                                    }}
                                                />
                                                <div className="bg-card/95 text-foreground px-4 py-2 rounded-full text-sm font-bold flex items-center gap-2 text-center border border-border shadow-md">
                                                    <Camera size={16} /> Uppdatera
                                                </div>
                                            </label>
                                        </div>

                                        {/* Background / Banner */}
                                        <div className="md:col-span-2 relative h-48 bg-foreground/5 rounded-2xl overflow-hidden group border border-border">
                                            {salonData.backgroundImage ? (
                                                <img src={salonData.backgroundImage} className="w-full h-full object-cover" alt="Background" />
                                            ) : (
                                                <div className="w-full h-full flex flex-col items-center justify-center text-gray-400 gap-2">
                                                    <ImageIcon size={32} />
                                                    <span className="text-sm font-medium">Bakgrundsbild (1200x400)</span>
                                                </div>
                                            )}
                                            {isImageUploading && (
                                                <div className="absolute inset-0 bg-black/60 backdrop-blur-sm flex flex-col items-center justify-center text-white z-20 space-y-2">
                                                    <div className="w-8 h-8 border-4 border-champagne-500 border-t-transparent rounded-full animate-spin" />
                                                    <span className="text-[10px] font-bold tracking-widest uppercase text-champagne-300">Laddar upp...</span>
                                                </div>
                                            )}
                                            <label className="absolute inset-0 bg-black/25 opacity-100 md:opacity-0 md:group-hover:opacity-100 transition-opacity flex items-end md:items-center justify-center p-3 cursor-pointer">
                                                <input
                                                    type="file"
                                                    accept="image/*"
                                                    className="sr-only"
                                                    onChange={(e) => {
                                                        const file = e.target.files?.[0];
                                                        e.target.value = '';
                                                        if (file) handleImageUpload('background', file);
                                                    }}
                                                />
                                                <div className="bg-card/95 text-foreground px-4 py-2 rounded-full text-sm font-bold flex items-center gap-2 border border-border shadow-md">
                                                    <Camera size={16} /> Ändra bakgrund
                                                </div>
                                            </label>
                                        </div>
                                    </div>

                                    {/* Gallery Images */}
                                    <div className="pt-6 border-t border-border space-y-4">
                                        <div className="flex items-center justify-between">
                                            <div>
                                                <h3 className="text-sm font-bold text-foreground">Bildgalleri</h3>
                                                <p className="text-[10px] text-foreground/40 mt-0.5">Visa upp ditt arbete. Dessa bilder syns på din offentliga salongsida.</p>
                                            </div>
                                            <label className="px-4 py-2 bg-foreground text-background rounded-xl text-xs font-bold cursor-pointer hover:bg-champagne-600 hover:text-white transition-all flex items-center gap-2 shadow-md">
                                                <input
                                                    type="file"
                                                    accept="image/*"
                                                    multiple
                                                    className="sr-only"
                                                    onChange={(e) => {
                                                        const files = e.target.files;
                                                        if (files) {
                                                            Array.from(files).forEach(file => handleImageUpload('gallery', file));
                                                        }
                                                    }}
                                                />
                                                <Plus size={14} />
                                                Lägg till bilder
                                            </label>
                                        </div>

                                        {(salonData.galleryImages || []).length > 0 ? (
                                            <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                                                {(salonData.galleryImages || []).map((img, idx) => (
                                                    <div key={idx} className="relative aspect-[4/3] rounded-xl overflow-hidden group border border-border bg-foreground/5">
                                                        <img src={img} className="w-full h-full object-cover" alt={`Galleri ${idx + 1}`} />
                                                        <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                                                            <button
                                                                onClick={() => removeGalleryImage(idx)}
                                                                className="p-2.5 bg-red-500 text-white rounded-full shadow-xl hover:bg-red-600 transition-all transform hover:scale-110"
                                                            >
                                                                <Trash2 size={14} />
                                                            </button>
                                                        </div>
                                                        <div className="absolute bottom-2 left-2 bg-black/60 text-white text-[8px] font-bold px-2 py-0.5 rounded-full uppercase tracking-widest">
                                                            {idx + 1}
                                                        </div>
                                                    </div>
                                                ))}
                                                {isImageUploading && (
                                                    <div className="relative aspect-[4/3] rounded-xl overflow-hidden border border-border bg-foreground/5 flex flex-col items-center justify-center gap-2">
                                                        <div className="w-6 h-6 border-3 border-champagne-500 border-t-transparent rounded-full animate-spin" />
                                                        <span className="text-[10px] font-bold text-foreground/40 uppercase tracking-wider">Laddar...</span>
                                                    </div>
                                                )}
                                                <label className="aspect-[4/3] rounded-xl border-2 border-dashed border-border hover:border-champagne-500 cursor-pointer flex flex-col items-center justify-center gap-2 text-foreground/30 hover:text-champagne-600 hover:bg-champagne-500/5 transition-all">
                                                    <input
                                                        type="file"
                                                        accept="image/*"
                                                        multiple
                                                        className="sr-only"
                                                        onChange={(e) => {
                                                            const files = e.target.files;
                                                            if (files) {
                                                                Array.from(files).forEach(file => handleImageUpload('gallery', file));
                                                            }
                                                        }}
                                                    />
                                                    <Plus size={24} />
                                                    <span className="text-[10px] font-bold">Lägg till</span>
                                                </label>
                                            </div>
                                        ) : (
                                            <label className="block w-full py-12 rounded-2xl border-2 border-dashed border-border hover:border-champagne-500 cursor-pointer text-center transition-all hover:bg-champagne-500/5 group relative">
                                                <input
                                                    type="file"
                                                    accept="image/*"
                                                    multiple
                                                    className="sr-only"
                                                    onChange={(e) => {
                                                        const files = e.target.files;
                                                        if (files) {
                                                            Array.from(files).forEach(file => handleImageUpload('gallery', file));
                                                        }
                                                    }}
                                                />
                                                {isImageUploading ? (
                                                    <div className="flex flex-col items-center justify-center gap-2 py-4">
                                                        <div className="w-8 h-8 border-4 border-champagne-500 border-t-transparent rounded-full animate-spin" />
                                                        <span className="text-xs font-bold text-foreground/40 uppercase tracking-widest">Laddar upp bilder...</span>
                                                    </div>
                                                ) : (
                                                    <>
                                                        <ImageIcon size={32} className="mx-auto text-foreground/20 group-hover:text-champagne-500 transition-colors mb-3" />
                                                        <p className="text-sm font-medium text-foreground/30 group-hover:text-champagne-600 transition-colors">Dra och släpp bilder eller klicka för att ladda upp</p>
                                                        <p className="text-[10px] text-foreground/20 mt-1">JPG, PNG • Max 5MB per bild</p>
                                                    </>
                                                )}
                                            </label>
                                        )}
                                    </div>
                                </section>

                                {/* Kalenderkoppling Section - Temporarily Disabled
                                <section className="bg-card p-8 rounded-3xl border border-border shadow-sm space-y-6 relative overflow-hidden">
                                    <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-violet-500 via-purple-500 to-pink-500"></div>
                                    
                                    <div className="flex items-center gap-3 mb-2">
                                        <div className="p-2 bg-violet-50 dark:bg-violet-950/30 text-violet-700 dark:text-violet-400 rounded-lg">
                                            <Clock size={20} />
                                        </div>
                                        <h2 className="text-xl font-bold text-foreground">Koppla till din mobilkalender</h2>
                                    </div>

                                    <div className="space-y-4">
                                        <p className="text-sm text-foreground/60 leading-relaxed">
                                            Få dina Glowbook-bokningar automatiskt synkade till din telefon! Du kan prenumerera på dina bokningar direkt i **iPhone (Apple Calendar)**, **Google Kalender** eller **Outlook**.
                                        </p>

                                        <div className="p-5 bg-foreground/[0.02] border border-border/80 rounded-2xl flex flex-col md:flex-row md:items-center justify-between gap-4">
                                            <div className="flex-1 space-y-1">
                                                <span className="text-[10px] font-black uppercase tracking-widest text-foreground/30 block">Din personliga iCal-länk</span>
                                                <code className="text-xs font-mono select-all bg-card border border-border/50 px-3 py-1.5 rounded-lg text-violet-500 block truncate max-w-lg">
                                                    {salonData.id ? `https://www.glowbook.se/api/salons/ical/${salonData.id}` : 'Loggar in...'}
                                                </code>
                                            </div>
                                            <div className="flex flex-col sm:flex-row gap-2 shrink-0">
                                                <button
                                                    type="button"
                                                    disabled={!salonData.id}
                                                    onClick={() => {
                                                        if (salonData.id) {
                                                            navigator.clipboard.writeText(`https://www.glowbook.se/api/salons/ical/${salonData.id}`);
                                                            alert('Kalenderlänken kopierad till urklipp!');
                                                        }
                                                    }}
                                                    className="px-4 py-2.5 bg-foreground text-background hover:bg-violet-600 hover:text-white rounded-xl text-xs font-bold transition-all shadow-md flex items-center justify-center gap-2"
                                                >
                                                    Kopiera länk
                                                </button>
                                                <a
                                                    href={salonData.id ? `webcal://www.glowbook.se/api/salons/ical/${salonData.id}` : '#'}
                                                    className="px-4 py-2.5 border border-violet-500/30 text-violet-500 hover:bg-violet-500/5 rounded-xl text-xs font-bold transition-all text-center flex items-center justify-center gap-2"
                                                >
                                                    Prenumerera direkt (iOS)
                                                </a>
                                            </div>
                                        </div>

                                        <div className="bg-violet-500/5 border border-violet-500/10 rounded-2xl p-5 space-y-3">
                                            <h4 className="text-xs font-bold text-violet-500 flex items-center gap-2">
                                                <Info size={14} /> Så här gör du:
                                            </h4>
                                            <ul className="text-xs text-foreground/50 space-y-2 pl-4 list-decimal leading-relaxed">
                                                <li><strong>På iPhone:</strong> Klicka på knappen "Prenumerera direkt" ovan, eller gå till din iPhones kalender-app, välj "Lägg till kalender" -&gt; "Lägg till kalenderprenumeration" och klistra in den kopierade länken.</li>
                                                <li><strong>På Android / Google Kalender:</strong> Gå till <a href="https://calendar.google.com" target="_blank" rel="noreferrer" className="text-violet-500 hover:underline">calendar.google.com</a> på en dator. Klicka på plustecknet (+) bredvid "Andra kalendrar" i vänstermenyn och välj "Från webbadress". Klistra in din kalenderlänk där.</li>
                                                <li>Alla nya bokningar och ändringar dyker automatiskt upp i din mobilkalender i realtid!</li>
                                            </ul>
                                        </div>
                                    </div>
                                </section>
                                */}

                                {/* Personal Section */}
                                <section className="bg-card p-8 rounded-3xl border border-border shadow-sm space-y-6">
                                    <div className="flex items-center gap-3 mb-2">
                                        <div className="p-2 bg-blue-50 dark:bg-blue-950/30 text-blue-700 dark:text-blue-400 rounded-lg">
                                            <User size={20} />
                                        </div>
                                        <h2 className="text-xl font-bold text-foreground">{t('settings_personal_title')}</h2>
                                    </div>

                                    <div className="grid grid-cols-2 gap-6">
                                        <div>
                                            <label className="block text-sm font-bold text-foreground mb-2">{t('label_first_name')}</label>
                                            <input
                                                type="text"
                                                value={salonData.firstName}
                                                onChange={(e) => setSalonData({ ...salonData, firstName: e.target.value })}
                                                className="w-full px-4 py-3 rounded-xl border border-border bg-card text-foreground focus:border-champagne-500 outline-none transition-all"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-sm font-bold text-foreground mb-2">{t('label_last_name')}</label>
                                            <input
                                                type="text"
                                                value={salonData.lastName}
                                                onChange={(e) => setSalonData({ ...salonData, lastName: e.target.value })}
                                                className="w-full px-4 py-3 rounded-xl border border-border bg-card text-foreground focus:border-champagne-500 outline-none transition-all"
                                            />
                                        </div>
                                        <div className="col-span-2 md:col-span-1">
                                            <label className="block text-sm font-bold text-foreground mb-2">{t('label_email')}</label>
                                            <input
                                                type="email"
                                                value={salonData.email}
                                                onChange={(e) => setSalonData({ ...salonData, email: e.target.value })}
                                                className="w-full px-4 py-3 rounded-xl border border-border bg-card text-foreground focus:border-champagne-500 outline-none transition-all"
                                            />
                                        </div>
                                        <div className="col-span-2 md:col-span-1">
                                            <label className="block text-sm font-bold text-foreground mb-2">Telefonnummer</label>
                                            <input
                                                type="tel"
                                                value={(salonData as any).phone || ''}
                                                onChange={(e) => setSalonData({ ...salonData, phone: e.target.value })}
                                                placeholder="T.ex. +46702589848"
                                                className="w-full px-4 py-3 rounded-xl border border-border bg-card text-foreground focus:border-champagne-500 outline-none transition-all"
                                            />
                                        </div>
                                    </div>
                                </section>

                                {/* Password Change Section */}
                                <ChangePasswordForm email={salonData.email} />

                                {/* Auto-save status indicator */}
                                <div className="flex justify-end items-center h-8">
                                    {isSaving && (
                                        <span className="text-foreground/40 text-xs font-medium flex items-center gap-1.5">
                                            <RefreshCw size={12} className="animate-spin" /> Sparar...
                                        </span>
                                    )}
                                    {!isSaving && saveStatus === 'success' && (
                                        <motion.span
                                            initial={{ opacity: 0, y: 4 }}
                                            animate={{ opacity: 1, y: 0 }}
                                            className="text-green-600 dark:text-green-400 text-xs font-medium flex items-center gap-1.5"
                                        >
                                            <Check size={12} /> Sparat automatiskt
                                        </motion.span>
                                    )}
                                    {!isSaving && saveStatus === 'error' && (
                                        <span className="text-red-500 text-xs font-medium flex items-center gap-1.5">
                                            <AlertTriangle size={12} /> {errorMessage || 'Kunde inte spara'}
                                        </span>
                                    )}
                                </div>

                                {/* Verification Section */}
                                <section className="bg-card p-8 rounded-3xl border border-border mt-8 shadow-sm space-y-6 text-foreground transition-all overflow-hidden hover:border-blue-500/30">
                                    <div className="flex items-center gap-3">
                                        <div className="p-2 bg-blue-50 dark:bg-blue-950/30 text-blue-600 dark:text-blue-400 rounded-lg transition-colors">
                                            <Shield size={20} />
                                        </div>
                                        <div>
                                            <h2 className="text-xl font-bold">Verifierat konto</h2>
                                            <p className="text-foreground/50 text-xs">Bygg extra förtroende hos dina kunder med en verifierings-badge.</p>
                                        </div>
                                    </div>

                                    <div className="flex flex-col md:flex-row items-center gap-6 p-6 bg-foreground/[0.02] rounded-2xl border border-border transition-colors">
                                        <div className="w-16 h-16 bg-blue-500/10 text-blue-500 rounded-2xl flex items-center justify-center shrink-0">
                                            <Check size={32} />
                                        </div>
                                        <div className="flex-1 text-center md:text-left space-y-1">
                                            <h4 className="font-bold text-sm">Ansök om verifiering</h4>
                                            <p className="text-xs text-foreground/50 leading-relaxed max-w-md">
                                                Ladda upp ditt certifikat, gesällbrev eller annat bevis på din kompetens. Våra administratörer granskar din profil manuellt.
                                            </p>
                                        </div>
                                        <button
                                            onClick={() => setIsVerificationModalOpen(true)}
                                            className="w-full md:w-auto px-8 py-4 bg-black dark:bg-white text-white dark:text-black rounded-xl font-black text-[10px] uppercase tracking-widest hover:bg-blue-600 dark:hover:bg-blue-400 hover:text-white transition-all shadow-md active:scale-95"
                                        >
                                            {t('verification_upload_btn')}
                                        </button>
                                    </div>
                                </section>

                                {/* Danger Zone: Ta bort konto */}
                                <section className="p-6 rounded-3xl border border-red-500/20 bg-red-500/[0.02] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                                    <div>
                                        <h3 className="text-sm font-bold text-red-600 dark:text-red-400">Radera konto</h3>
                                        <p className="text-xs text-foreground/50 mt-0.5">Tar bort salongsprofil, tjänster och avslutar eventuellt aktivt medlemskap permanent.</p>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => setIsDeleteAccountModalOpen(true)}
                                        className="px-4 py-2.5 rounded-xl text-xs font-bold text-red-500 border border-red-500/30 hover:bg-red-500/10 transition-colors shrink-0 self-start sm:self-center"
                                    >
                                        Ta bort konto
                                    </button>
                                </section>
                            </>
                        )}

                        {/* ===== MEDLEMSKAP TAB ===== */}
                        {activeTab === 'membership' && (
                            <div className="space-y-8">
                                {/* Current Status */}
                                <section className="bg-gradient-to-br from-[#1a1a1a] to-[#111] p-8 rounded-3xl text-white shadow-xl relative overflow-hidden">
                                    <div className="absolute top-0 right-0 p-8 opacity-10">
                                        <Shield size={120} strokeWidth={1} />
                                    </div>

                                    <div className="relative z-10">
                                        <div className="flex justify-between items-start mb-6">
                                            <div className="text-right">
                                                <span className={clsx(
                                                    "inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider",
                                                    ['active', 'trialing', 'canceling'].includes((salonData.subscription_status || '').toLowerCase())
                                                        ? "bg-green-500/20 text-green-400"
                                                        : "bg-amber-500/20 text-amber-300"
                                                )}>
                                                    <Check size={12} /> {
                                                        salonData.subscription_status === 'trialing' ? 'Provperiod aktiv' :
                                                        salonData.subscription_status === 'canceling' ? 'Avslutas vid periodens slut' :
                                                        salonData.subscription_status === 'active' ? t('label_status_active') :
                                                        'Ej aktiverat'
                                                    }
                                                </span>
                                                <span className="block text-xs text-white/40 mt-2">{salonData.duration || 1} {(salonData.duration || 1) === 1 ? 'månad' : 'månader'}</span>
                                            </div>
                                        </div>

                                        <div className="grid grid-cols-3 gap-4 mt-6">
                                            <div className="bg-white/5 rounded-xl p-3 border border-white/10">
                                                <p className="text-[10px] text-white/40 uppercase font-bold tracking-widest">Plan</p>
                                                <p className="text-sm font-bold text-white capitalize">{salonData.tier}</p>
                                            </div>
                                            <div className="bg-white/5 rounded-xl p-3 border border-white/10">
                                                <p className="text-[10px] text-white/40 uppercase font-bold tracking-widest">Period</p>
                                                <p className="text-sm font-bold text-white">{salonData.duration || 1} Mån</p>
                                            </div>
                                            <div className="bg-white/5 rounded-xl p-3 border border-white/10">
                                                <p className="text-[10px] text-white/40 uppercase font-bold tracking-widest">Status</p>
                                                <p className={clsx(
                                                    "text-sm font-bold",
                                                    ['active', 'trialing', 'canceling'].includes((salonData.subscription_status || '').toLowerCase())
                                                        ? "text-green-400"
                                                        : "text-amber-300"
                                                )}>
                                                    {salonData.subscription_status === 'trialing' ? 'Provperiod' :
                                                     salonData.subscription_status === 'canceling' ? 'Avslutas' :
                                                     salonData.subscription_status === 'active' ? 'Aktiv' :
                                                     'Obetald / Ej aktiv'}
                                                </p>
                                            </div>
                                        </div>
                                    </div>
                                </section>

                                {/* Duration Selector */}
                                <div className="flex flex-wrap gap-2 p-1.5 bg-foreground/5 rounded-2xl border border-border">
                                    {MEMBERSHIP_DURATIONS.map((d) => (
                                        <button
                                            key={d.value}
                                            onClick={() => setComparisonDuration(d.value)}
                                            className={clsx(
                                                "flex-1 px-4 py-3 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all relative overflow-visible",
                                                comparisonDuration === d.value
                                                    ? "bg-white dark:bg-[#111] text-foreground shadow-sm"
                                                    : "text-foreground/40 hover:text-foreground"
                                            )}
                                        >
                                            {d.label}
                                            {d.discount > 0 && (
                                                <span className="absolute -top-2 -right-1 bg-pink-500 text-white text-[7px] px-1.5 py-0.5 rounded-full ring-2 ring-card font-black">
                                                    {Math.round(d.discount * 100)}% OFF
                                                </span>
                                            )}
                                        </button>
                                    ))}
                                </div>

                                {/* Plans Comparison */}
                                <section className="space-y-4">
                                    <h3 className="font-bold text-lg text-foreground px-2">Jämför & uppgradera</h3>
                                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                                        {[
                                            { key: 'bas', label: 'Bas', price: TIER_PRICES.bas, perks: ['Bokningskalender', 'Standardprofil', 'Begränsad synlighet', 'Endast lokalt synlig'], limit: 'Max 20 bokn/Mån', desc: t('label_tier_start_desc') },
                                            { key: 'pro', label: 'PRO', price: TIER_PRICES.pro, perks: ['Syns högre i sök', 'Syns i "Upptäck"', 'Glow-tag (Kort länk)', 'E-postpåminnelser (24h innan)', 'Obegränsade bokningar'], popular: true, desc: t('label_tier_pro_desc') },
                                            { key: 'luxe', label: 'LUXE', price: TIER_PRICES.luxe, perks: ['Högsta ranking (VIP)', 'Featured i din stad', 'Glow-tag (Kort länk)', 'Flera utförare (Team)', 'VIP Support'], note: 'Bäst för salonger', desc: t('label_tier_studio_desc') },
                                        ].map((p: { key: string; label: string; price: number; perks: string[]; popular?: boolean; limit?: string; note?: string; desc: string }) => {
                                            const pricing = calculateMembershipPrice(p.key, comparisonDuration);
                                            const monthlyPrice = pricing.monthly;
                                            const totalCost = pricing.total;
                                            const hasActiveSub = ['active', 'trialing', 'canceling'].includes((salonData.subscription_status || '').toLowerCase());
                                            const isCurrentPlan = hasActiveSub && salonData.tier === p.key && comparisonDuration === (salonData.duration || 1);

                                            return (
                                                <div
                                                    key={p.key}
                                                    className={clsx(
                                                        "bg-card p-6 rounded-3xl border transition-all flex flex-col justify-between relative",
                                                        salonData.tier === p.key ? "border-champagne-500 shadow-md ring-1 ring-champagne-100" : "border-border shadow-sm",
                                                        p.popular && "pt-10"
                                                    )}
                                                >
                                                    {p.popular && (
                                                        <div className="absolute top-0 left-1/2 -translate-x-1/2 -translate-y-1/2 bg-champagne-500 text-white text-[9px] px-4 py-1.5 rounded-full font-black uppercase tracking-[0.2em] shadow-lg z-10">
                                                            Rekommenderas
                                                        </div>
                                                    )}
                                                    <div>
                                                        <div className="flex items-center gap-2 mb-1">
                                                            <h4 className="font-bold text-base uppercase tracking-widest">{p.label}</h4>
                                                            {p.popular && <Star size={14} className="fill-champagne-500 text-champagne-500" />}
                                                        </div>
                                                        <p className="text-[10px] text-foreground/50 font-medium mb-4">{p.desc}</p>

                                                        <div className="flex flex-col gap-0.5 mb-6">
                                                            <div className="text-3xl font-black text-foreground">
                                                                {monthlyPrice} <span className="text-xs font-bold opacity-40 uppercase tracking-widest">SEK</span>
                                                            </div>
                                                            <div className="text-[10px] font-bold text-foreground/30 uppercase tracking-widest">
                                                                per Månad
                                                            </div>
                                                            {comparisonDuration > 1 && (
                                                                <div className="mt-2 text-[10px] font-black text-champagne-600 bg-champagne-50 dark:bg-champagne-950/30 px-3 py-1.5 rounded-lg inline-block w-fit">
                                                                    Totalt: {totalCost.toLocaleString()} kr / {comparisonDuration} Mån
                                                                </div>
                                                            )}
                                                        </div>

                                                        <ul className="space-y-3 mb-6">
                                                            {p.perks.map(perk => (
                                                                <li key={perk} className="text-[10px] text-foreground/70 font-bold flex items-center gap-2">
                                                                    <div className="w-4 h-4 rounded-full bg-champagne-500 flex items-center justify-center text-white shrink-0">
                                                                        <Check size={10} strokeWidth={4} />
                                                                    </div>
                                                                    {perk}
                                                                </li>
                                                            ))}
                                                        </ul>
                                                        {p.limit && <p className="text-[9px] font-bold text-red-500 bg-red-50 dark:bg-red-950/20 px-2 py-1 rounded-md mb-4 w-fit">{p.limit}</p>}
                                                        {p.note && <p className="text-[9px] font-bold text-champagne-500 bg-champagne-50 dark:bg-champagne-950/20 px-2 py-1 rounded-md mb-4 w-fit">{p.note}</p>}
                                                    </div>
                                                    <button
                                                        onClick={() => handleUpgradeClick(p.key as any)}
                                                        disabled={isCurrentPlan}
                                                        className={clsx(
                                                            "w-full py-4 rounded-2xl text-[10px] font-black uppercase tracking-widest transition-all box-border border flex flex-col items-center justify-center gap-1",
                                                            isCurrentPlan
                                                                ? "bg-foreground/5 text-foreground/30 border-foreground/5 cursor-default"
                                                                : "bg-[#111] dark:bg-white text-white dark:text-[#111] hover:bg-champagne-600 dark:hover:bg-champagne-300 border-transparent shadow-lg active:scale-95"
                                                        )}
                                                    >
                                                        <span>
                                                            {isCurrentPlan
                                                                ? 'Nuvarande plan' 
                                                                : hasActiveSub ? 'Byt till denna plan' : 'Starta 3 månader gratis prova-på'}
                                                        </span>
                                                        {!isCurrentPlan && (
                                                            <span className="text-[7px] opacity-50 lowercase font-medium tracking-normal flex items-center gap-1">
                                                                <CreditCard size={8} /> Endast verifiering — 0 kr idag
                                                            </span>
                                                        )}
                                                    </button>
                                                </div>
                                            );
                                        })}
                                    </div>

                                    {['active', 'trialing', 'canceling'].includes((salonData.subscription_status || '').toLowerCase()) && (
                                        <div className="bg-blue-50/50 dark:bg-blue-950/20 p-5 rounded-2xl border border-blue-100 dark:border-blue-900/10 flex items-start gap-4 mt-8">
                                            <Info size={18} className="text-blue-500 shrink-0 mt-0.5" />
                                            <div className="space-y-1 flex-1">
                                                <p className="text-sm font-bold text-foreground">Abonnemanget är låst</p>
                                                <p className="text-[11px] text-foreground/50 leading-relaxed">
                                                    Du befinner dig i en aktiv bindningstid på {salonData.duration || 1} Månader. Under denna period kan du inte byta abonnemangsform själv i portalen. Kontakta supporten om du vill planera ett byte vid periodens slut.
                                                </p>
                                            </div>
                                        </div>
                                    )}

                                    {cancelConfirmation && (
                                        <div className="mt-6 bg-emerald-500/10 border border-emerald-500/30 p-5 rounded-3xl flex items-start gap-3">
                                            <Check size={18} className="text-emerald-500 shrink-0 mt-0.5" />
                                            <div className="flex-1">
                                                <p className="text-sm font-bold text-foreground">Medlemskapet är uppsagt</p>
                                                <p className="text-xs text-foreground/70 mt-0.5 leading-relaxed">{cancelConfirmation}</p>
                                            </div>
                                        </div>
                                    )}

                                    {['canceling', 'canceled'].includes((salonData.subscription_status || '').toLowerCase()) ? (
                                        <div className="mt-8 bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800 p-6 rounded-3xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                                            <div className="flex items-center gap-4">
                                                <div className="w-10 h-10 bg-amber-100 dark:bg-amber-900/30 rounded-xl flex items-center justify-center text-amber-600 shrink-0">
                                                    <AlertTriangle size={20} />
                                                </div>
                                                <div>
                                                    <p className="text-sm font-bold text-foreground">Medlemskapet är uppsagt</p>
                                                    <p className="text-xs text-foreground/50">
                                                        {(salonData.subscription_status || '').toLowerCase() === 'canceled'
                                                            ? 'Ditt medlemskap är avslutat och inga fler avgifter dras.'
                                                            : 'Ditt medlemskap är uppsagt och avslutas efter innevarande periods slut.'}
                                                    </p>
                                                </div>
                                            </div>
                                            {(salonData.subscription_status || '').toLowerCase() === 'canceling' && (
                                                <button 
                                                    onClick={handleReactivateMembership}
                                                    disabled={isReactivating}
                                                    className="text-xs font-bold text-amber-600 hover:underline disabled:opacity-50 flex items-center gap-1 self-start sm:self-center shrink-0"
                                                >
                                                    {isReactivating ? <div className="w-3 h-3 border-2 border-amber-600/30 border-t-amber-600 rounded-full animate-spin" /> : 'Ångra uppsägning'}
                                                </button>
                                            )}
                                        </div>
                                    ) : ['active', 'trialing'].includes((salonData.subscription_status || '').toLowerCase()) ? (
                                        <button
                                            onClick={() => setIsCancelModalOpen(true)}
                                            className="mt-8 w-full py-4 text-xs font-bold text-red-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/20 rounded-2xl border border-transparent hover:border-red-100 transition-all uppercase tracking-widest"
                                        >
                                            Avsluta medlemskap
                                        </button>
                                    ) : null}

                                    <div className="mt-6 pt-6 border-t border-border/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                        <div>
                                            <p className="text-xs font-bold text-foreground/70">Radera konto permanent</p>
                                            <p className="text-[11px] text-foreground/40">Tar bort salongsprofil, tjänster och eventuella aktiva prenumerationer permanent.</p>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => setIsDeleteAccountModalOpen(true)}
                                            className="px-4 py-2.5 rounded-xl text-xs font-bold text-red-500 border border-red-500/20 hover:bg-red-500/10 transition-colors shrink-0 self-start sm:self-center"
                                        >
                                            Ta bort konto
                                        </button>
                                    </div>
                                </section>
                            </div>
                        )}

                        {/* ===== CANCELLATION MODAL ===== */}
                        <AnimatePresence>
                            {isCancelModalOpen && (
                                <>
                                    <motion.div
                                        initial={{ opacity: 0 }}
                                        animate={{ opacity: 1 }}
                                        exit={{ opacity: 0 }}
                                        onClick={() => setIsCancelModalOpen(false)}
                                        className="fixed inset-0 bg-background/80 backdrop-blur-md z-[100]"
                                    />
                                    <motion.div
                                        initial={{ opacity: 0, scale: 0.95, y: 20 }}
                                        animate={{ opacity: 1, scale: 1, y: 0 }}
                                        exit={{ opacity: 0, scale: 0.95, y: 20 }}
                                        className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[calc(100%-1.5rem)] sm:w-full max-w-lg bg-card rounded-[32px] sm:rounded-[40px] shadow-2xl z-[101] max-h-[90dvh] overflow-y-auto overscroll-contain border border-border p-6 sm:p-8 space-y-6 sm:space-y-8"
                                    >
                                        <div className="text-center space-y-2">
                                            <div className="w-16 h-16 bg-red-50 dark:bg-red-900/20 rounded-2xl flex items-center justify-center text-red-500 mx-auto mb-4">
                                                <AlertTriangle size={32} />
                                            </div>
                                            <h3 className="text-2xl font-bold text-foreground">Avsluta Medlemskap</h3>
                                            <p className="text-sm text-foreground/50 leading-relaxed">
                                                Din uppsägning registreras direkt hos Stripe och ditt medlemskap avslutas. Inga framtida avgifter kommer att debiteras.
                                            </p>
                                        </div>

                                        <div className="space-y-4">
                                            <label className="block text-xs font-bold text-foreground/40 uppercase tracking-widest">Varför vill du sluta? (frivilligt)</label>
                                            <textarea
                                                value={cancellationReason}
                                                onChange={(e) => setCancellationReason(e.target.value)}
                                                className="w-full h-32 px-6 py-4 rounded-3xl bg-foreground/5 border border-transparent focus:border-champagne-300 outline-none transition-all resize-none text-sm"
                                                placeholder="Berätta gärna hur vi kan bli bättre..."
                                            />
                                        </div>

                                        <div className="flex gap-4">
                                            <button
                                                onClick={handleCancelMembership}
                                                disabled={isCancelling}
                                                className="flex-1 bg-red-500 text-white py-4 rounded-2xl font-bold hover:bg-red-600 transition-all shadow-lg flex items-center justify-center gap-2"
                                            >
                                                {isCancelling ? <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" /> : 'Slutför Uppsägning'}
                                            </button>
                                            <button
                                                onClick={() => setIsCancelModalOpen(false)}
                                                className="px-8 bg-foreground/5 text-foreground/50 rounded-2xl font-bold hover:bg-foreground/10"
                                            >
                                                Behåll
                                            </button>
                                        </div>
                                    </motion.div>
                                </>
                            )}
                        </AnimatePresence>

                        {/* ===== DELETE ACCOUNT MODAL ===== */}
                        <AnimatePresence>
                            {isDeleteAccountModalOpen && (
                                <>
                                    <motion.div
                                        initial={{ opacity: 0 }}
                                        animate={{ opacity: 1 }}
                                        exit={{ opacity: 0 }}
                                        onClick={() => !isDeletingAccount && setIsDeleteAccountModalOpen(false)}
                                        className="fixed inset-0 bg-background/80 backdrop-blur-md z-[100]"
                                    />
                                    <motion.div
                                        initial={{ opacity: 0, scale: 0.95, y: 20 }}
                                        animate={{ opacity: 1, scale: 1, y: 0 }}
                                        exit={{ opacity: 0, scale: 0.95, y: 20 }}
                                        className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[calc(100%-1.5rem)] sm:w-full max-w-md bg-card rounded-[32px] shadow-2xl z-[101] max-h-[90dvh] overflow-y-auto overscroll-contain border border-border p-6 sm:p-8 space-y-6"
                                    >
                                        <div className="text-center space-y-2">
                                            <div className="w-14 h-14 bg-red-500/10 rounded-2xl flex items-center justify-center text-red-500 mx-auto mb-3">
                                                <Trash2 size={26} />
                                            </div>
                                            <h3 className="text-xl font-bold text-foreground">Ta bort konto permanent?</h3>
                                            <p className="text-sm text-foreground/60 leading-relaxed">
                                                Detta raderar ditt konto, din salong, tjänster och avslutar eventuell prenumeration hos Stripe omedelbart. Åtgärden kan inte ångras.
                                            </p>
                                        </div>

                                        <div className="flex flex-col-reverse sm:flex-row gap-3">
                                            <button
                                                type="button"
                                                disabled={isDeletingAccount}
                                                onClick={() => setIsDeleteAccountModalOpen(false)}
                                                className="flex-1 py-3.5 px-4 bg-foreground/5 text-foreground/70 rounded-2xl font-bold text-sm hover:bg-foreground/10 transition-colors"
                                            >
                                                Avbryt
                                            </button>
                                            <button
                                                type="button"
                                                disabled={isDeletingAccount}
                                                onClick={handleDeleteAccount}
                                                className="flex-1 bg-red-500 text-white py-3.5 px-4 rounded-2xl font-bold text-sm hover:bg-red-600 transition-all shadow-lg flex items-center justify-center gap-2 disabled:opacity-50"
                                            >
                                                {isDeletingAccount ? <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" /> : 'Ja, ta bort konto'}
                                            </button>
                                        </div>
                                    </motion.div>
                                </>
                            )}
                        </AnimatePresence>


                        {/* ===== LOJALITET TAB ===== */}
                        {activeTab === 'loyalty' && (
                            <div className="space-y-8">
                                {/* Status Card */}
                                <section className={clsx(
                                    "p-8 rounded-3xl shadow-xl relative overflow-hidden transition-colors border",
                                    loyaltyInfo.status === 'active' ? "bg-gradient-to-br from-[#1a1a1a] to-[#111] text-white border-[#333]" :
                                        loyaltyInfo.status === 'deactivating' ? "bg-amber-900 text-white border-amber-800" :
                                            loyaltyInfo.status === 'cooldown' ? "bg-red-900 text-white border-red-800" :
                                                "bg-card text-foreground border-border"
                                )}>
                                    <div className="absolute top-0 right-0 p-8 opacity-10">
                                        <Star size={120} strokeWidth={1} />
                                    </div>
                                    <div className="relative z-10">
                                        <div className="flex justify-between items-start mb-4">
                                            <div>
                                                <span className="text-[10px] font-bold uppercase tracking-widest opacity-50">Poängsystem</span>
                                                <h2 className="text-2xl font-bold">
                                                    {loyaltyInfo.status === 'active' && 'Aktivt'}
                                                    {loyaltyInfo.status === 'deactivating' && 'Avstängning pågår'}
                                                    {loyaltyInfo.status === 'cooldown' && 'Cooldown'}
                                                    {loyaltyInfo.status === 'off' && 'Inaktivt'}
                                                </h2>
                                            </div>
                                            <div className={clsx(
                                                "px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider",
                                                loyaltyInfo.status === 'active' ? "bg-green-400/20 text-green-300" :
                                                    loyaltyInfo.status === 'deactivating' ? "bg-amber-400/20 text-amber-300" :
                                                        loyaltyInfo.status === 'cooldown' ? "bg-red-400/20 text-red-300" :
                                                            "bg-foreground/10 text-foreground/50"
                                            )}>
                                                {loyaltyInfo.status === 'active' ? '● Aktivt' :
                                                    loyaltyInfo.status === 'deactivating' ? '● Avstängs' :
                                                        loyaltyInfo.status === 'cooldown' ? '○ Cooldown' : '○ Av'}
                                            </div>
                                        </div>
                                        <p className="text-sm opacity-70">{loyaltyInfo.message}</p>

                                        {loyaltyInfo.daysUntilAction > 0 && (
                                            <div className="mt-4 flex items-center gap-2">
                                                <Clock size={14} className="opacity-50" />
                                                <span className="text-sm font-bold">{loyaltyInfo.daysUntilAction} dagar kvar</span>
                                            </div>
                                        )}
                                    </div>
                                </section>

                                {/* Action Button */}
                                <section className="bg-card p-8 rounded-3xl border border-border shadow-sm space-y-6">
                                    <div className="flex items-center gap-3 mb-2">
                                        <div className="p-2 bg-champagne-50 dark:bg-champagne-950 text-champagne-700 dark:text-champagne-400 rounded-lg">
                                            <Star size={20} />
                                        </div>
                                        <div>
                                            <h2 className="text-xl font-bold text-foreground">Hantera poängsystem</h2>
                                            <p className="text-foreground/60 text-xs">Glowbook Loyalty — premium kundlojalitet</p>
                                        </div>
                                    </div>

                                    {loyaltyInfo.canActivate && (
                                        <div className="space-y-4">
                                            <div className="bg-champagne-50/50 dark:bg-champagne-950/20 p-5 rounded-2xl border border-champagne-100 dark:border-champagne-900/30">
                                                <h4 className="font-bold text-foreground text-sm mb-3">Vad händer när du aktiverar?</h4>
                                                <ul className="space-y-2 text-xs text-foreground/60">
                                                    <li className="flex items-start gap-2"><Check size={14} className="text-green-500 mt-0.5 shrink-0" /> Kunder tjänar poäng vid varje genomförd bokning</li>
                                                    <li className="flex items-start gap-2"><Check size={14} className="text-green-500 mt-0.5 shrink-0" /> Ökade återkommande bokningar</li>
                                                    <li className="flex items-start gap-2"><Check size={14} className="text-green-500 mt-0.5 shrink-0" /> Exklusiv medlemskänsla för dina kunder</li>
                                                    <li className="flex items-start gap-2"><Info size={14} className="text-blue-400 mt-0.5 shrink-0" /> Systemet måste vara aktivt i minst {LOYALTY_MIN_ACTIVE_DAYS} dagar</li>
                                                    <li className="flex items-start gap-2"><Info size={14} className="text-blue-400 mt-0.5 shrink-0" /> {LOYALTY_COOLDOWN_DAYS} dagars uppsägningstid vid avstängning</li>
                                                </ul>
                                            </div>
                                            <button
                                                onClick={handleActivateLoyalty}
                                                className="w-full bg-[#111] dark:bg-white text-white dark:text-[#111] py-4 rounded-2xl font-bold hover:bg-champagne-600 dark:hover:bg-champagne-300 transition-all shadow-lg flex items-center justify-center gap-2"
                                            >
                                                <Star size={18} /> Aktivera poängsystem
                                            </button>
                                        </div>
                                    )}

                                    {loyaltyInfo.canDeactivate && (
                                        <div className="space-y-4">
                                            <div className="bg-amber-50/50 dark:bg-amber-950/20 p-5 rounded-2xl border border-amber-100 dark:border-amber-900/30">
                                                <h4 className="font-bold text-foreground text-sm mb-3 flex items-center gap-2">
                                                    <AlertTriangle size={14} className="text-amber-500" /> Vad händer vid avstängning?
                                                </h4>
                                                <ul className="space-y-2 text-xs text-foreground/60">
                                                    <li>• {LOYALTY_COOLDOWN_DAYS} dagars uppsägningstid startar</li>
                                                    <li>• Under dessa dagar tjänar kunder fortfarande poäng</li>
                                                    <li>• Inga nya poäng efter perioden</li>
                                                    <li>• Befintliga poäng kan alltid användas av kunder</li>
                                                    <li>• {LOYALTY_COOLDOWN_DAYS} dagars cooldown innan du kan aktivera igen</li>
                                                </ul>
                                            </div>
                                            <button
                                                onClick={handleDeactivateLoyalty}
                                                className="w-full border-2 border-red-300 dark:border-red-800 text-red-500 py-4 rounded-2xl font-bold hover:bg-red-50 dark:hover:bg-red-950/20 transition-all flex items-center justify-center gap-2"
                                            >
                                                Stäng av poängsystem
                                            </button>
                                        </div>
                                    )}

                                    {!loyaltyInfo.canActivate && !loyaltyInfo.canDeactivate && (
                                        <div className="bg-blue-50/50 dark:bg-blue-950/20 p-5 rounded-2xl border border-blue-100 dark:border-blue-900/30 flex items-start gap-3">
                                            <Clock size={16} className="text-blue-500 mt-0.5 shrink-0" />
                                            <p className="text-sm text-foreground/60">{loyaltyInfo.message}</p>
                                        </div>
                                    )}
                                </section>

                                {/* Skräddarsy dina belöningar */}
                                <section className="bg-card p-8 rounded-3xl border border-border shadow-sm space-y-6">
                                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                                        <div className="flex items-center gap-3">
                                            <div className="p-2 bg-champagne-50 dark:bg-champagne-950 text-champagne-700 dark:text-champagne-400 rounded-lg">
                                                <Sparkles size={20} />
                                            </div>
                                            <div>
                                                <h3 className="text-xl font-bold text-foreground">Skräddarsy dina belöningar</h3>
                                                <p className="text-foreground/60 text-xs">Anpassa vad dina kunder kan lösa in sina intjänade poäng mot hos dig.</p>
                                            </div>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <button
                                                type="button"
                                                onClick={handleResetRewardsToDefault}
                                                className="px-3 py-1.5 text-xs font-semibold text-foreground/50 hover:text-foreground transition-colors"
                                            >
                                                Återställ standard
                                            </button>
                                            <button
                                                type="button"
                                                onClick={handleSaveCustomRewards}
                                                disabled={isSavingRewards}
                                                className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#C2A26A] hover:bg-[#b09058] text-[#111] font-bold text-xs uppercase tracking-wider rounded-xl transition-all shadow-md active:scale-95 disabled:opacity-50"
                                            >
                                                {isSavingRewards ? (
                                                    <RefreshCw size={14} className="animate-spin" />
                                                ) : rewardsSaveSuccess ? (
                                                    <Check size={14} className="text-green-900" />
                                                ) : (
                                                    <Save size={14} />
                                                )}
                                                <span>{rewardsSaveSuccess ? 'Sparat!' : 'Spara belöningar'}</span>
                                            </button>
                                        </div>
                                    </div>

                                    {rewardsSaveSuccess && (
                                        <div className="p-3 bg-green-500/10 border border-green-500/20 text-green-700 dark:text-green-400 rounded-xl text-xs font-medium flex items-center gap-2">
                                            <CheckCircle2 size={16} />
                                            <span>Dina skräddarsydda belöningar har sparats och gäller nu för dina kunder vid bokning!</span>
                                        </div>
                                    )}

                                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4 pt-2">
                                        {customRewards.map((tier, idx) => (
                                            <div key={idx} className="bg-background/80 p-5 rounded-2xl border border-border/60 space-y-3 relative group">
                                                <div className="flex items-center justify-between pb-2 border-b border-border/40">
                                                    <span className="text-xs font-black uppercase tracking-wider text-champagne-600 dark:text-champagne-400">
                                                        Nivå {idx + 1}
                                                    </span>
                                                    {customRewards.length > 1 && (
                                                        <button
                                                            type="button"
                                                            onClick={() => handleRemoveTier(idx)}
                                                            className="text-foreground/30 hover:text-red-500 text-xs transition-colors p-1"
                                                            title="Ta bort nivå"
                                                        >
                                                            <Trash2 size={13} />
                                                        </button>
                                                    )}
                                                </div>

                                                <div className="space-y-3">
                                                    <div className="space-y-1">
                                                        <label className="text-[10px] font-bold uppercase tracking-wider text-foreground/50 block">
                                                            Glowpoints
                                                        </label>
                                                        <div className="relative">
                                                            <input
                                                                type="number"
                                                                min="50"
                                                                step="50"
                                                                value={tier.pointsCost}
                                                                onChange={(e) => handleUpdateTierPoints(idx, parseInt(e.target.value) || 0)}
                                                                className="w-full px-3 py-2 text-xs font-bold bg-background border border-border rounded-xl text-foreground focus:border-[#C2A26A] outline-none"
                                                            />
                                                            <span className="absolute right-3 top-2 text-[10px] text-foreground/40 font-bold">p</span>
                                                        </div>
                                                    </div>

                                                    <div className="space-y-1">
                                                        <label className="text-[10px] font-bold uppercase tracking-wider text-foreground/50 block">
                                                            Rabatt (kr)
                                                        </label>
                                                        <div className="relative">
                                                            <input
                                                                type="number"
                                                                min="10"
                                                                step="10"
                                                                value={tier.discountAmount}
                                                                onChange={(e) => handleUpdateTierDiscount(idx, parseInt(e.target.value) || 0)}
                                                                className="w-full px-3 py-2 text-xs font-bold bg-background border border-border rounded-xl text-emerald-600 dark:text-emerald-400 focus:border-[#C2A26A] outline-none"
                                                            />
                                                            <span className="absolute right-3 top-2 text-[10px] text-foreground/40 font-bold">kr</span>
                                                        </div>
                                                    </div>
                                                </div>

                                                <div className="pt-2 text-center bg-foreground/[0.03] py-2 rounded-xl border border-border/30">
                                                    <p className="text-[11px] font-bold text-foreground/80">
                                                        {tier.pointsCost}p = <span className="text-emerald-600 font-extrabold">{tier.discountAmount} kr</span>
                                                    </p>
                                                </div>
                                            </div>
                                        ))}
                                    </div>

                                    <div className="flex items-center justify-between pt-2">
                                        <button
                                            type="button"
                                            onClick={handleAddTier}
                                            className="inline-flex items-center gap-2 px-4 py-2 border border-border bg-card hover:bg-foreground/5 text-foreground font-bold text-xs rounded-xl transition-all"
                                        >
                                            <Plus size={14} />
                                            <span>Lägg till nivå</span>
                                        </button>
                                        <p className="text-[11px] text-foreground/40">Kunder kan välja att dra av dessa belopp direkt vid betalning.</p>
                                    </div>
                                </section>

                                {/* How it works */}
                                <section className="bg-card p-8 rounded-3xl border border-border shadow-sm space-y-6">
                                    <h3 className="text-lg font-bold text-foreground">Så fungerar Glowbook Loyalty</h3>
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                        {[
                                            { title: 'Poängintjäning', desc: '10 kr = 5 poäng, automatiskt efter genomförd bokning', icon: '⭐' },
                                            { title: 'Reward-nivåer', desc: '150p, 400p, 800p och 1500p med ökande värde', icon: '🎁' },
                                            { title: 'Medlemsnivåer', desc: 'Bronze → Silver → Gold → Diamond baserat på aktivitet', icon: '💎' },
                                            { title: 'Anti-manipulation', desc: '30 dagars minimitid, cooldown och skyddade poäng', icon: '🛡️' },
                                        ].map((item, i) => (
                                            <div key={i} className="p-4 bg-background rounded-2xl border border-border/50">
                                                <div className="text-2xl mb-2">{item.icon}</div>
                                                <h4 className="font-bold text-foreground text-sm mb-1">{item.title}</h4>
                                                <p className="text-xs text-foreground/40">{item.desc}</p>
                                            </div>
                                        ))}
                                    </div>

                                    <div className="bg-foreground/5 p-5 rounded-2xl border border-border/30">
                                        <h4 className="text-xs font-bold text-foreground/50 uppercase tracking-widest mb-3">Viktiga regler</h4>
                                        <ul className="space-y-2 text-xs text-foreground/50">
                                            <li>✦ Poäng kan inte köpas, överföras eller delas</li>
                                            <li>✦ Redan intjänade poäng kan aldrig raderas</li>
                                            <li>✦ Ingen poäng vid avbokning, no-show eller refund</li>
                                            <li>✦ Du kan ändra framtida regler – men inte retroaktivt</li>
                                        </ul>
                                    </div>
                                </section>
                            </div>
                        )}

                        {/* ===== INKORG TAB ===== */}
                        {activeTab === 'inbox' && (
                            <div className="space-y-6">
                                <div className="flex items-center justify-between mb-2">
                                    <div className="flex items-center gap-3">
                                        <div className="p-2 bg-blue-50 dark:bg-blue-950/30 text-blue-700 dark:text-blue-400 rounded-lg">
                                            <MessageSquare size={20} />
                                        </div>
                                        <div>
                                            <h2 className="text-xl font-bold text-foreground">Inkorg</h2>
                                            <p className="text-foreground/50 text-xs">Meddelanden från Glowbook Support & Admin.</p>
                                        </div>
                                    </div>
                                    {notifications.length > 0 && (
                                        <button
                                            onClick={() => {
                                                const updated = notifications.map(n => ({ ...n, read: true }));
                                                setNotifications(updated);
                                                localStorage.setItem('glowbook_provider_notifications', JSON.stringify(updated));
                                            }}
                                            className="text-[10px] font-black uppercase tracking-widest text-foreground/40 hover:text-foreground transition-colors"
                                        >
                                            Markera alla som lästa
                                        </button>
                                    )}
                                </div>

                                <div className="space-y-4">
                                    {notifications.length === 0 ? (
                                        <div className="bg-card border border-border rounded-3xl p-12 text-center space-y-4">
                                            <div className="w-16 h-16 bg-foreground/5 rounded-full flex items-center justify-center mx-auto text-foreground/20">
                                                <MessageSquare size={32} />
                                            </div>
                                            <div>
                                                <p className="font-bold text-foreground">Din inkorg är tom</p>
                                                <p className="text-sm text-foreground/40 leading-relaxed">
                                                    Här kommer du att se meddelanden från oss, till exempel när din verifiering har granskats.
                                                </p>
                                            </div>
                                        </div>
                                    ) : (
                                        notifications.map((n) => (
                                            <motion.div
                                                initial={{ opacity: 0, y: 10 }}
                                                animate={{ opacity: 1, y: 0 }}
                                                key={n.id}
                                                className={clsx(
                                                    "bg-card border p-6 rounded-3xl transition-all relative overflow-hidden",
                                                    !n.read ? "border-blue-500 shadow-blue-500/5 shadow-xl" : "border-border"
                                                )}
                                                onClick={() => markNotificationAsRead(n.id)}
                                            >
                                                {!n.read && (
                                                    <div className="absolute top-0 right-0 p-4">
                                                        <div className="w-2 h-2 rounded-full bg-blue-500" />
                                                    </div>
                                                )}
                                                <div className="flex gap-4">
                                                    <div className={clsx(
                                                        "w-12 h-12 rounded-2xl flex items-center justify-center shrink-0",
                                                        n.type?.includes('approved') ? "bg-green-50 dark:bg-green-950/30 text-green-500" :
                                                            n.type?.includes('rejected') ? "bg-red-50 dark:bg-red-950/30 text-red-500" :
                                                                "bg-blue-50 dark:bg-blue-950/30 text-blue-500"
                                                    )}>
                                                        {n.type?.includes('approved') ? <CheckCircle2 size={24} /> :
                                                            n.type?.includes('rejected') ? <XCircle size={24} /> :
                                                                <Bell size={24} />}
                                                    </div>
                                                    <div className="space-y-1">
                                                        <div className="flex items-center gap-2">
                                                            <h4 className="font-bold text-foreground">{n.title}</h4>
                                                            <span className="text-[10px] text-foreground/30 font-medium">
                                                                {new Date(n.timestamp).toLocaleDateString()} {new Date(n.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })}
                                                            </span>
                                                        </div>
                                                        <p className="text-sm text-foreground/60 leading-relaxed">{n.message}</p>
                                                    </div>
                                                </div>
                                            </motion.div>
                                        ))
                                    )}
                                </div>
                            </div>
                        )}

                        {/* ===== BETALNINGAR TAB ===== */}
                        {activeTab === 'payments' && (
                            <div className="space-y-8">
                                {/* Säkerhetstips & Branschrekommendation */}
                                <div className="p-6 sm:p-8 rounded-[32px] bg-gradient-to-br from-emerald-500/10 via-champagne-500/10 to-transparent border border-emerald-500/20 space-y-3">
                                    <div className="flex items-center gap-2.5 text-emerald-700 dark:text-emerald-400 font-bold text-sm sm:text-base">
                                        <Shield size={22} className="text-emerald-600 shrink-0" />
                                        <span>Glowbook Branschstandard: 100 % Spårbara Intäkter & No-Show Skydd</span>
                                    </div>
                                    <p className="text-xs sm:text-sm text-foreground/80 leading-relaxed">
                                        Glowbook verkar för en sund, professionell och trygg skönhetsbransch. Genom att ta betalt digitalt via Stripe redovisas alla intäkter transparent och säkert direkt till salongens bankkonto. Du slipper risken och osäkerheten med oredovisade kontanter eller uteblivna betalningar på plats, och aktiverar automatiskt <strong>No-Show skydd och kortgaranti</strong> för alla dina bokningar.
                                    </p>
                                    <div className="pt-2 border-t border-emerald-500/20 flex items-start gap-2 text-[11px] text-emerald-800 dark:text-emerald-300 font-medium leading-relaxed">
                                        <Info size={14} className="shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
                                        <span>
                                            <strong>Transparens om kortavgifter:</strong> Glowbook tar 0 % i bokningsprovision. Stripe tillämpar sedvanlig standardiserad transaktionsavgift (f.n. ca 1,5 % + 1,80 kr per transaktion för europeiska standardkort) direkt vid utbetalning för att garantera banksäkerhet, bedrägeriskydd och direkta bankutbetalningar.
                                        </span>
                                    </div>
                                </div>
                                {((salonData.tier || 'bas').toLowerCase() === 'bas') ? (
                                    <section className="bg-card p-10 rounded-[40px] border border-border shadow-sm text-center space-y-6 relative overflow-hidden">
                                        <div className="absolute top-0 right-0 p-10 opacity-5 rotate-12">
                                            <Wallet size={160} strokeWidth={1} />
                                        </div>
                                        <div className="max-w-md mx-auto space-y-4 relative z-10 py-8">
                                            <div className="w-16 h-16 bg-amber-500/10 text-amber-500 rounded-3xl flex items-center justify-center mx-auto shadow-inner border border-amber-500/10">
                                                <Lock size={32} />
                                            </div>
                                            <div className="space-y-2">
                                                <div className="inline-flex items-center gap-1.5 px-3 py-1 bg-amber-500/10 text-amber-600 dark:text-amber-400 text-[10px] font-black uppercase rounded-full tracking-widest border border-amber-500/20">
                                                    Guld-funktion
                                                </div>
                                                <h2 className="text-2xl font-heading font-black text-foreground">Onlinebetalningar</h2>
                                                <p className="text-sm text-foreground/75 leading-relaxed">
                                                    Att ta emot betalningar med <strong>kort</strong> och <strong>Klarna</strong> direkt vid bokning är en exklusiv funktion för salonger med <strong>Pro</strong> eller <strong>Luxe</strong>-medlemskap.
                                                </p>
                                            </div>
                                            <div className="pt-6">
                                                <button
                                                    onClick={() => setActiveTab('membership')}
                                                    className="inline-flex items-center gap-2 px-8 py-4 bg-foreground text-background dark:bg-foreground dark:text-background hover:bg-champagne-600 hover:text-white font-black text-xs uppercase tracking-[0.2em] rounded-2xl transition-all shadow-lg cursor-pointer border border-border"
                                                >
                                                    Uppgradera medlemskap <ArrowRight size={14} />
                                                </button>
                                            </div>
                                        </div>
                                    </section>
                                ) : (
                                    <>
                                        <section className="bg-card p-10 rounded-[40px] border border-border shadow-sm space-y-8 relative overflow-hidden">
                                    <div className="absolute top-0 right-0 p-10 opacity-5 rotate-12">
                                        <Wallet size={160} strokeWidth={1} />
                                    </div>

                                    <div className="relative z-10 space-y-6">
                                        <div className="flex items-center justify-between mb-8">
                                            <div className="space-y-1">
                                                <div className="flex items-center gap-2">
                                                    <h2 className="text-3xl font-heading font-bold text-foreground">Betalningar</h2>
                                                    <span className="px-2 py-0.5 bg-gradient-to-r from-amber-400 to-amber-600 text-white text-[8px] font-black rounded uppercase tracking-widest">Guld-val</span>
                                                </div>
                                                <p className="text-foreground/75 text-sm font-medium">Aktivera Stripe för att ta emot betalningar direkt vid bokning.</p>
                                            </div>
                                            <div className="w-12 h-12 bg-amber-100 dark:bg-amber-900/30 rounded-2xl flex items-center justify-center text-amber-600">
                                                <CreditCard size={24} />
                                            </div>
                                        </div>

                                        {!salonData.stripeConnected ? (
                                            <div className="grid grid-cols-1 lg:grid-cols-5 gap-8">
                                                {/* Left Column - Action Card */}
                                                <div className="lg:col-span-3 bg-gradient-to-br from-amber-50 to-white dark:from-amber-950/10 dark:to-card border border-amber-200 dark:border-amber-800/20 p-8 rounded-[32px] flex flex-col justify-between space-y-6 shadow-xl shadow-amber-500/5 relative overflow-hidden">
                                                    <div className="space-y-4">
                                                        <div className="w-12 h-12 bg-amber-500/10 text-amber-500 rounded-xl flex items-center justify-center">
                                                            <Star size={24} fill="currentColor" />
                                                        </div>
                                                        <div className="space-y-3">
                                                            <h3 className="text-xl font-bold text-foreground">Ta emot onlinebetalningar</h3>
                                                            <p className="text-sm text-foreground/80 leading-relaxed">
                                                                Genom att ansluta din salong till <strong>Stripe Connect</strong> kan dina kunder betala enkelt med <strong>kort</strong> eller delbetalning via <strong>Klarna</strong> direkt vid bokning.
                                                            </p>
                                                            <p className="text-sm text-foreground/80 leading-relaxed font-semibold text-amber-600 dark:text-amber-400">
                                                                Pengarna sätts in säkert på ditt bankkonto. Glowbook tar 0% i provision.
                                                            </p>

                                                            <div className="mt-4 p-4 bg-background/50 border border-border/60 rounded-2xl space-y-3">
                                                                <p className="text-xs font-bold text-foreground flex items-center gap-1.5">
                                                                    <Info size={14} className="text-amber-500" /> Transaktionsavgifter via Stripe:
                                                                </p>
                                                                <div className="grid grid-cols-2 gap-4 text-xs">
                                                                    <div className="p-3 bg-background/40 rounded-xl border border-border/30">
                                                                        <p className="font-semibold text-foreground/70">Kort & Apple Pay</p>
                                                                        <p className="text-sm font-bold text-foreground mt-0.5">1,4% + 1,80 kr</p>
                                                                        <p className="text-[10px] text-foreground/50">per lyckad transaktion</p>
                                                                    </div>
                                                                    <div className="p-3 bg-background/40 rounded-xl border border-border/30">
                                                                        <p className="font-semibold text-foreground/70">Klarna (inkl. Swish)</p>
                                                                        <p className="text-sm font-bold text-foreground mt-0.5">2,99% + 4,00 kr</p>
                                                                        <p className="text-[10px] text-foreground/50">full utbetalning direkt</p>
                                                                    </div>
                                                                </div>
                                                                <p className="text-[10px] text-foreground/60 leading-relaxed">
                                                                    Inga startavgifter eller dolda månadskostnader för betalningar. Du betalar endast när du säljer.
                                                                </p>
                                                            </div>
                                                        </div>
                                                    </div>

                                                    <div className="pt-6 border-t border-border/30">
                                                        {!stripeOnboardUrl ? (
                                                            <button
                                                                onClick={handleStripeConnect}
                                                                disabled={isConnectingStripe}
                                                                className="w-full py-4 bg-foreground text-background hover:bg-champagne-600 hover:text-white dark:bg-foreground dark:text-background dark:hover:bg-champagne-600 rounded-2xl font-black text-xs uppercase tracking-[0.2em] transition-all flex items-center justify-center gap-3 border border-border cursor-pointer shadow-md"
                                                            >
                                                                {isConnectingStripe ? (
                                                                    <>
                                                                        <RefreshCw className="animate-spin" size={18} /> Skapar länk...
                                                                    </>
                                                                ) : (
                                                                    <>
                                                                        <Plus size={18} /> Initiera Stripe-anslutning
                                                                    </>
                                                                )}
                                                            </button>
                                                        ) : (
                                                            <div className="space-y-4 animate-in fade-in slide-in-from-bottom-2 duration-300">
                                                                <a
                                                                    href={stripeOnboardUrl}
                                                                    target="_blank"
                                                                    rel="noopener noreferrer"
                                                                    className="w-full py-5 bg-gradient-to-r from-blue-500 to-indigo-600 hover:from-blue-600 hover:to-indigo-700 text-white rounded-2xl font-black text-xs uppercase tracking-[0.2em] transition-all flex items-center justify-center gap-3 shadow-lg shadow-blue-500/20 border border-blue-400/20 cursor-pointer"
                                                                >
                                                                    Fortsätt till registrering <ExternalLink size={16} />
                                                                </a>
                                                                <button
                                                                    onClick={() => setStripeOnboardUrl(null)}
                                                                    className="w-full text-center text-[10px] font-bold text-foreground/50 hover:text-foreground transition-colors cursor-pointer"
                                                                >
                                                                    Generera ny länk
                                                                </button>
                                                            </div>
                                                        )}

                                                        {stripeConnectError && (
                                                            <div className="mt-6 p-5 bg-red-500/5 border border-red-500/20 text-red-400 rounded-2xl text-xs space-y-3 leading-relaxed animate-in fade-in duration-300">
                                                                <div className="flex items-center gap-2 font-bold text-red-500">
                                                                    <XCircle size={16} />
                                                                    <span>Anslutningsfel</span>
                                                                </div>
                                                                <p className="text-foreground/75 text-[11px] font-medium leading-relaxed">{stripeConnectError}</p>
                                                                {stripeConnectError.includes('signed up for Connect') && (
                                                                     <div className="pt-3 border-t border-red-500/10 space-y-3">
                                                                         <p className="font-bold text-amber-500 flex items-center gap-1">
                                                                             <Info size={12} /> Vad beror detta på?
                                                                         </p>
                                                                         <p className="text-[11px] text-foreground/80 leading-relaxed">
                                                                             Glowbooks onlinebetalningar är under aktivering. Detta fel beror inte på ditt eget Stripe-konto, utan är en systeminställning på Glowbooks plattform.
                                                                         </p>
                                                                         <div className="bg-red-500/10 p-3.5 rounded-xl">
                                                                             <p className="font-bold text-foreground text-[10px] uppercase tracking-wider mb-1">Åtgärd för dig som utförare:</p>
                                                                             <p className="text-[11px] text-foreground/80 leading-relaxed">
                                                                                 Kontakta Glowbook support på <span className="font-bold text-red-400">support@glowbook.se</span> så hjälper vi dig att ansluta ditt konto omgående.
                                                                             </p>
                                                                         </div>
                                                                         
                                                                         <div className="pt-2">
                                                                             <button
                                                                                 onClick={() => setShowTroubleshoot(!showTroubleshoot)}
                                                                                 className="text-[10px] font-bold text-foreground/40 hover:text-foreground/70 underline flex items-center gap-1 cursor-pointer"
                                                                             >
                                                                                 {showTroubleshoot ? "Dölj" : "Visa"} admin-instruktioner (endast för plattformsägare)
                                                                             </button>
                                                                             
                                                                             {showTroubleshoot && (
                                                                                 <div className="mt-2 bg-blue-500/10 dark:bg-blue-500/5 p-3.5 rounded-xl space-y-1.5 border border-blue-500/20 text-blue-300 animate-in fade-in duration-200">
                                                                                     <p className="font-bold text-foreground text-[10px] uppercase tracking-wider flex items-center gap-1">
                                                                                         <Sparkles size={11} className="text-blue-400" /> Aktivera Connect i Live-läge:
                                                                                     </p>
                                                                                     <p className="text-[11px] text-foreground/85">
                                                                                         Logga in på ert plattformskonto hos Stripe och slutför Connect-aktiveringen:
                                                                                     </p>
                                                                                     <ol className="list-decimal pl-4 space-y-1 text-[10px] text-foreground/80">
                                                                                         <li>Gå till <a href="https://dashboard.stripe.com/connect" target="_blank" rel="noopener noreferrer" className="underline hover:text-white font-bold">dashboard.stripe.com/connect</a>.</li>
                                                                                         <li>Säkerställ att "Test mode" uppe till höger är avstängt.</li>
                                                                                         <li>Fyll i Connect-frågeformuläret för att slutföra ansökan i Live-läge.</li>
                                                                                     </ol>
                                                                                     <div className="pt-2">
                                                                                         <a
                                                                                             href="https://dashboard.stripe.com/connect"
                                                                                             target="_blank"
                                                                                             rel="noopener noreferrer"
                                                                                             className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-500 hover:bg-blue-600 text-white rounded-lg font-bold transition-all text-[9px] uppercase tracking-wider shadow-sm"
                                                                                         >
                                                                                             Gå till Connect <ExternalLink size={10} />
                                                                                         </a>
                                                                                     </div>
                                                                                 </div>
                                                                             )}
                                                                         </div>
                                                                     </div>
                                                                 )}
                                                            </div>
                                                        )}
                                                    </div>
                                                </div>

                                                {/* Right Column - Step-by-Step Guide */}
                                                <div className="lg:col-span-2 bg-card border border-border p-8 rounded-[32px] space-y-6 flex flex-col justify-between shadow-lg">
                                                    <div>
                                                        <h4 className="text-sm font-bold uppercase tracking-wider text-foreground mb-6 flex items-center gap-2 border-b border-border pb-3">
                                                            <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse"></span>
                                                            Hur du kopplar din salong
                                                        </h4>
                                                        <div className="space-y-6">
                                                            <div className="flex gap-4 relative">
                                                                {/* Visual Connector Line */}
                                                                <div className="absolute left-3.5 top-7 bottom-0 w-0.5 bg-border/80"></div>
                                                                <div className="w-7 h-7 rounded-full bg-amber-500/10 text-amber-500 flex items-center justify-center text-xs font-black shrink-0 border border-amber-500/20 shadow-sm relative z-10">
                                                                    1
                                                                </div>
                                                                <div className="space-y-1">
                                                                    <p className="text-xs font-bold text-foreground">Starta anslutningen</p>
                                                                    <p className="text-xs text-foreground/80 leading-relaxed">
                                                                        Klicka på knappen <strong className="text-foreground">"Initiera Stripe-anslutning"</strong> till vänster. Vi skapar då automatiskt ett säkert konto åt dig hos vår betalpartner Stripe.
                                                                    </p>
                                                                </div>
                                                            </div>

                                                            <div className="flex gap-4 relative">
                                                                {/* Visual Connector Line */}
                                                                <div className="absolute left-3.5 top-7 bottom-0 w-0.5 bg-border/80"></div>
                                                                <div className="w-7 h-7 rounded-full bg-amber-500/10 text-amber-500 flex items-center justify-center text-xs font-black shrink-0 border border-amber-500/20 shadow-sm relative z-10">
                                                                    2
                                                                </div>
                                                                <div className="space-y-1">
                                                                    <p className="text-xs font-bold text-foreground">Fyll i uppgifter hos Stripe</p>
                                                                    <p className="text-xs text-foreground/80 leading-relaxed">
                                                                        Följ stegen på skärmen hos Stripe för att ange ditt person-/organisationsnummer och det bankkonto du vill få dina utbetalningar till.
                                                                    </p>
                                                                    <p className="text-[11px] text-amber-600 dark:text-amber-400 font-semibold leading-relaxed flex items-center gap-1.5">
                                                                        <AlertTriangle size={13} className="shrink-0 text-amber-500" />
                                                                        <span>Det är viktigt att du slutför alla steg så att betalningarna kan godkännas och betalas ut till ditt konto enligt lag.</span>
                                                                    </p>
                                                                </div>
                                                            </div>

                                                            <div className="flex gap-4">
                                                                <div className="w-7 h-7 rounded-full bg-emerald-500/10 text-emerald-500 flex items-center justify-center text-xs font-black shrink-0 border border-emerald-500/20 shadow-sm relative z-10">
                                                                    3
                                                                </div>
                                                                <div className="space-y-1">
                                                                    <p className="text-xs font-bold text-foreground">Klart att ta emot bokningar!</p>
                                                                    <p className="text-xs text-foreground/80 leading-relaxed">
                                                                        När du är färdig hos Stripe skickas du automatiskt tillbaka hit. Din salong är nu direkt redo att ta emot betalningar med både kort och Klarna!
                                                                    </p>
                                                                </div>
                                                            </div>

                                                            {/* Felsökningstips för utförare */}
                                                            <div className="mt-6 p-4 bg-amber-500/[0.03] border border-amber-500/10 rounded-2xl animate-in fade-in duration-300">
                                                                <p className="text-[11px] font-bold text-amber-600 dark:text-amber-400 mb-1 flex items-center gap-1">
                                                                    <Info size={12} /> Stöter du på problem vid anslutningen?
                                                                </p>
                                                                <p className="text-[10px] text-foreground/75 leading-relaxed font-medium">
                                                                    Om du får ett felmeddelande som nämner <code className="px-1 py-0.5 bg-foreground/5 rounded font-mono text-[9px]">Connect</code> när du klickar på anslutningsknappen, beror det på plattformens inställningar. Kontakta oss direkt på <span className="font-bold">support@glowbook.se</span> så aktiverar vi det åt dig på under en minut!
                                                                </p>
                                                            </div>
                                                        </div>
                                                    </div>

                                                    <div className="pt-4 border-t border-border/50 flex items-center gap-2 text-[11px] text-foreground/70">
                                                        <Shield size={14} className="text-amber-500 shrink-0" />
                                                        <span>SSL-krypterat och PCI-certifierat för högsta säkerhet.</span>
                                                    </div>
                                                </div>
                                            </div>
                                        ) : (
                                            <div className="bg-gradient-to-br from-emerald-500/5 via-emerald-500/[0.02] to-transparent p-8 rounded-[36px] border border-emerald-500/20 dark:border-emerald-500/10 shadow-lg shadow-emerald-500/[0.02] relative overflow-hidden space-y-6">
                                                {/* Glowing Background Element */}
                                                <div className="absolute -top-12 -right-12 w-48 h-48 bg-emerald-500/10 rounded-full blur-3xl"></div>
                                                
                                                <div className="flex flex-col lg:flex-row items-start lg:items-center gap-6 relative z-10">
                                                    <div className="w-16 h-16 bg-emerald-500/10 text-emerald-500 rounded-2xl flex items-center justify-center shrink-0 border border-emerald-500/20 shadow-inner">
                                                        <CheckCircle2 size={36} className="text-emerald-500 animate-pulse" />
                                                    </div>
                                                    <div className="flex-1 space-y-2">
                                                        <div className="flex flex-wrap items-center gap-3">
                                                            <h3 className="font-heading font-black text-2xl text-foreground">
                                                                {stripeDetailsSubmitted ? 'Du är ansluten till online-betalningar' : 'Slutför din Stripe-anslutning'}
                                                            </h3>
                                                            {stripeDetailsSubmitted ? (
                                                                <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-[10px] font-black uppercase rounded-full tracking-widest border border-emerald-500/20 animate-pulse">
                                                                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                                                                    Aktiv & Kopplad
                                                                </span>
                                                            ) : (
                                                                <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-amber-500/15 text-amber-600 dark:text-amber-400 text-[10px] font-black uppercase rounded-full tracking-widest border border-amber-500/30">
                                                                    <span className="w-1.5 h-1.5 rounded-full bg-amber-500"></span>
                                                                    Verifiering ej slutförd
                                                                </span>
                                                            )}
                                                        </div>
                                                        <p className="text-sm text-foreground/80 leading-relaxed max-w-xl">
                                                            Kunder kan nu betala med kort och Klarna direkt vid bokning. Pengarna sätts in säkert på ditt bankkonto.
                                                        </p>
                                                        <p className="text-xs text-red-500/90 font-medium">
                                                            ℹ️ Om du väljer att koppla från online-betalsystemet försvinner möjligheten för kunder att betala via Klarna och kort.
                                                        </p>
                                                    </div>
                                                    <div className="w-full lg:w-auto flex flex-col sm:flex-row gap-3 shrink-0">
                                                        <button
                                                            onClick={handleStripeConnect}
                                                            disabled={isConnectingStripe}
                                                            className="px-6 py-4 bg-foreground text-background dark:bg-foreground dark:text-background rounded-2xl text-xs font-black uppercase tracking-widest hover:bg-champagne-600 hover:text-white transition-all flex items-center justify-center gap-2 cursor-pointer shadow-md border border-border"
                                                        >
                                                            {isConnectingStripe && <RefreshCw className="animate-spin" size={14} />}
                                                            Hantera hos Stripe
                                                        </button>
                                                        <button
                                                            onClick={handleDisconnectStripe}
                                                            disabled={isDisconnectingStripe}
                                                            className="px-6 py-4 bg-red-500/10 text-red-500 hover:bg-red-500/20 rounded-2xl text-xs font-black uppercase tracking-widest transition-all flex items-center justify-center gap-2 cursor-pointer shadow-sm border border-red-500/20"
                                                        >
                                                            {isDisconnectingStripe ? <RefreshCw className="animate-spin" size={14} /> : <XCircle size={14} />}
                                                            Koppla från
                                                        </button>
                                                    </div>
                                                </div>

                                                {/* Connection Details/Feature Checklists */}
                                                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-6 border-t border-border/40 relative z-10">
                                                    <div className="bg-foreground/[0.01] border border-border/80 p-5 rounded-2xl space-y-2">
                                                        <div className="flex items-center gap-2 text-xs font-bold text-foreground">
                                                            <div className="w-4 h-4 rounded-full bg-emerald-500/10 text-emerald-500 flex items-center justify-center">
                                                                <Check size={10} />
                                                            </div>
                                                            Kortbetalningar
                                                        </div>
                                                        <p className="text-[11px] text-foreground/70 leading-relaxed font-medium">
                                                            Visa, Mastercard, American Express och Apple Pay är aktiverade för direktbetalning.
                                                        </p>
                                                    </div>

                                                    <div className="bg-foreground/[0.01] border border-border/80 p-5 rounded-2xl space-y-2">
                                                        <div className="flex items-center gap-2 text-xs font-bold text-foreground">
                                                            <div className="w-4 h-4 rounded-full bg-emerald-500/10 text-emerald-500 flex items-center justify-center">
                                                                <Check size={10} />
                                                            </div>
                                                            Klarna Integration
                                                        </div>
                                                        <p className="text-[11px] text-foreground/70 leading-relaxed font-medium">
                                                            Möjlighet till faktura och delbetalning. Kom ihåg att slå på Klarna i din Stripe-dashboard.
                                                        </p>
                                                    </div>

                                                    <div className="bg-foreground/[0.01] border border-border/80 p-5 rounded-2xl space-y-2">
                                                        <div className="flex items-center gap-2 text-xs font-bold text-foreground">
                                                            <div className="w-4 h-4 rounded-full bg-emerald-500/10 text-emerald-500 flex items-center justify-center">
                                                                <Check size={10} />
                                                            </div>
                                                            Bankutbetalningar
                                                        </div>
                                                        <p className="text-[11px] text-foreground/70 leading-relaxed font-medium">
                                                            Dina pengar samlas på ditt Stripe-konto och betalas ut automatiskt till ditt bankkonto.
                                                        </p>
                                                    </div>
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                </section>

                                {/* Glowbook Shield: Kortgaranti & No-Show-skydd */}
                                <section className="bg-card border border-[#C2A26A]/30 rounded-[32px] p-8 space-y-6 shadow-sm">
                                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border pb-5">
                                        <div className="flex items-start gap-3.5">
                                            <div className="w-11 h-11 rounded-2xl bg-[#C2A26A]/15 text-[#C2A26A] border border-[#C2A26A]/30 flex items-center justify-center shrink-0">
                                                <Shield size={22} />
                                            </div>
                                            <div>
                                                <div className="flex items-center gap-2 flex-wrap">
                                                    <h3 className="text-lg font-heading font-bold text-foreground">Glowbook Shield</h3>
                                                    <span className="px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-widest bg-[#C2A26A]/15 text-[#C2A26A] border border-[#C2A26A]/30">
                                                        Kortgaranti & Riskskydd
                                                    </span>
                                                </div>
                                                <p className="text-xs text-foreground/70 mt-1 max-w-xl">
                                                    Kräv 0 kr kortgaranti via Stripe även när kunder väljer &quot;Betala på plats&quot;, och kräv automatiskt förskottsbetalning för kunder med upprepade no-shows.
                                                </p>
                                            </div>
                                        </div>

                                        <button
                                            type="button"
                                            disabled={!salonData.stripeConnected}
                                            onClick={() =>
                                                setSalonData(prev => ({
                                                    ...prev,
                                                    card_guarantee_enabled: !prev.card_guarantee_enabled,
                                                }))
                                            }
                                            className={clsx(
                                                "px-5 py-2.5 rounded-xl text-xs font-bold uppercase tracking-wider transition-all border shrink-0",
                                                !salonData.stripeConnected
                                                    ? "bg-foreground/5 text-foreground/30 border-border cursor-not-allowed"
                                                    : salonData.card_guarantee_enabled
                                                        ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/25 cursor-pointer"
                                                        : "bg-foreground/5 text-foreground/70 border-border hover:border-[#C2A26A]/50 cursor-pointer"
                                            )}
                                        >
                                            {!salonData.stripeConnected
                                                ? 'Kräver Stripe'
                                                : salonData.card_guarantee_enabled
                                                    ? 'Kortgaranti aktiv'
                                                    : 'Aktivera kortgaranti'}
                                        </button>
                                    </div>

                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                        <div className="space-y-3">
                                            <label className="text-xs font-bold uppercase tracking-wider text-foreground/70 block">
                                                No-Show-avgift vid uteblivet besök
                                            </label>
                                            <div className="grid grid-cols-3 gap-2.5">
                                                {[50, 75, 100].map(pct => (
                                                    <button
                                                        key={pct}
                                                        type="button"
                                                        onClick={() => setSalonData(prev => ({ ...prev, no_show_fee_percent: pct }))}
                                                        className={clsx(
                                                            "py-3 rounded-xl border text-xs font-bold transition-all cursor-pointer",
                                                            (salonData.no_show_fee_percent ?? 100) === pct
                                                                ? "border-[#C2A26A] bg-[#C2A26A]/15 text-[#DFCA9B]"
                                                                : "border-border bg-background/40 text-foreground/70 hover:border-foreground/30"
                                                        )}
                                                    >
                                                        {pct} %
                                                    </button>
                                                ))}
                                            </div>
                                            <p className="text-[11px] text-foreground/55">
                                                Andel av behandlingspriset som debiteras med ett klick när en kund inte dyker upp.
                                            </p>
                                        </div>

                                        <div className="space-y-3">
                                            <label className="text-xs font-bold uppercase tracking-wider text-foreground/70 block">
                                                Automatiskt förskottskrav efter antal No-Shows
                                            </label>
                                            <div className="grid grid-cols-4 gap-2">
                                                {[
                                                    { value: 1, label: '1 st' },
                                                    { value: 2, label: '2 st' },
                                                    { value: 3, label: '3 st' },
                                                    { value: 0, label: 'Av' },
                                                ].map(opt => (
                                                    <button
                                                        key={opt.value}
                                                        type="button"
                                                        onClick={() => setSalonData(prev => ({ ...prev, prepay_no_show_threshold: opt.value }))}
                                                        className={clsx(
                                                            "py-3 rounded-xl border text-xs font-bold transition-all cursor-pointer",
                                                            (salonData.prepay_no_show_threshold ?? 2) === opt.value
                                                                ? "border-[#C2A26A] bg-[#C2A26A]/15 text-[#DFCA9B]"
                                                                : "border-border bg-background/40 text-foreground/70 hover:border-foreground/30"
                                                        )}
                                                    >
                                                        {opt.label}
                                                    </button>
                                                ))}
                                            </div>
                                            <p className="text-[11px] text-foreground/55">
                                                Kunder som når gränsen måste betala online vid nästa bokning.
                                            </p>
                                        </div>
                                    </div>

                                    <div className="flex items-center justify-between pt-4 border-t border-border/60">
                                        <span className="text-xs text-emerald-400 font-medium">
                                            {shieldSaveSuccess ? 'Glowbook Shield-inställningar sparade.' : ''}
                                        </span>
                                        <button
                                            type="button"
                                            disabled={isSavingShield}
                                            onClick={async () => {
                                                if (!salonData.id) return;
                                                setIsSavingShield(true);
                                                setShieldSaveSuccess(false);
                                                try {
                                                    const res = await fetch('/api/salons/update', {
                                                        method: 'POST',
                                                        headers: { 'Content-Type': 'application/json' },
                                                        body: JSON.stringify({
                                                            id: salonData.id,
                                                            card_guarantee_enabled: Boolean(salonData.card_guarantee_enabled),
                                                            no_show_fee_percent: salonData.no_show_fee_percent ?? 100,
                                                            prepay_no_show_threshold: salonData.prepay_no_show_threshold ?? 2,
                                                        }),
                                                    });
                                                    const json = await res.json();
                                                    if (!res.ok || !json.success) {
                                                        alert(json.error || 'Kunde inte spara inställningarna.');
                                                    } else {
                                                        for (const storage of [localStorage, sessionStorage]) {
                                                            const raw = storage.getItem('glowbook_salon');
                                                            if (raw) {
                                                                try {
                                                                    const parsed = JSON.parse(raw);
                                                                    storage.setItem(
                                                                        'glowbook_salon',
                                                                        JSON.stringify({
                                                                            ...parsed,
                                                                            card_guarantee_enabled: Boolean(salonData.card_guarantee_enabled),
                                                                            no_show_fee_percent: salonData.no_show_fee_percent ?? 100,
                                                                            prepay_no_show_threshold: salonData.prepay_no_show_threshold ?? 2,
                                                                        })
                                                                    );
                                                                } catch {}
                                                            }
                                                        }
                                                        window.dispatchEvent(new Event('glowbook_update'));
                                                        setShieldSaveSuccess(true);
                                                        setTimeout(() => setShieldSaveSuccess(false), 3500);
                                                    }
                                                } catch {
                                                    alert('Ett fel uppstod när inställningarna skulle sparas.');
                                                } finally {
                                                    setIsSavingShield(false);
                                                }
                                            }}
                                            className="px-6 py-3 rounded-xl bg-[#C2A26A] hover:bg-[#DFCA9B] text-[#0B0B0C] font-bold text-xs uppercase tracking-wider transition-all cursor-pointer disabled:opacity-50"
                                        >
                                            {isSavingShield ? 'Sparar...' : 'Spara Shield-inställningar'}
                                        </button>
                                    </div>
                                </section>

                                {/* Money Flow Diagram */}
                                <div className="bg-card border border-border rounded-[32px] p-8 space-y-6 shadow-sm">
                                    <div className="flex items-center gap-3">
                                        <div className="p-2 bg-amber-500/10 text-amber-500 rounded-xl">
                                            <Wallet size={20} />
                                        </div>
                                        <div>
                                            <h3 className="font-bold text-base text-foreground">Så fungerar utbetalningsflödet</h3>
                                            <p className="text-xs text-foreground/80 font-medium">Från kundens bokning till pengar på ditt bankkonto</p>
                                        </div>
                                    </div>
                                    
                                    <div className="grid grid-cols-1 md:grid-cols-3 gap-6 relative">
                                        {/* Step A */}
                                        <div className="bg-foreground/[0.02] border border-border p-6 rounded-2xl flex flex-col items-center text-center space-y-3 relative">
                                            <div className="w-10 h-10 rounded-xl bg-amber-500/10 text-amber-500 flex items-center justify-center font-bold">
                                                A
                                            </div>
                                            <p className="text-sm font-bold text-foreground">Kunden betalar</p>
                                            <p className="text-xs text-foreground/80 leading-relaxed">
                                                Kunden väljer kort eller delbetalning/faktura via Klarna direkt i checkouten på Glowbook.
                                            </p>
                                        </div>
                                        
                                        {/* Step B */}
                                        <div className="bg-foreground/[0.02] border border-border p-6 rounded-2xl flex flex-col items-center text-center space-y-3 relative">
                                            <div className="w-10 h-10 rounded-xl bg-blue-500/10 text-blue-500 flex items-center justify-center font-bold">
                                                B
                                            </div>
                                            <p className="text-sm font-bold text-foreground">Säker förvaring</p>
                                            <p className="text-xs text-foreground/80 leading-relaxed">
                                                Betalningen tas emot säkert av Stripe Connect. Pengarna öronmärks direkt på din salongs konto och Glowbook tar 0% i provision.
                                            </p>
                                        </div>
                                        
                                        {/* Step C */}
                                        <div className="bg-foreground/[0.02] border border-border p-6 rounded-2xl flex flex-col items-center text-center space-y-3 relative">
                                            <div className="w-10 h-10 rounded-xl bg-emerald-500/10 text-emerald-500 flex items-center justify-center font-bold">
                                                C
                                            </div>
                                            <p className="text-sm font-bold text-foreground">Automatisk utbetalning</p>
                                            <p className="text-xs text-foreground/80 leading-relaxed">
                                                Dina intäkter betalas automatiskt ut till ditt kopplade bankkonto den 25:e varje månad utan extra avgifter.
                                            </p>
                                        </div>
                                    </div>
                                </div>

                                {salonData.stripeConnected && (
                                    <section className="bg-blue-500/5 p-8 rounded-3xl border border-blue-500/20 flex gap-4">
                                        <Info size={24} className="text-blue-500 shrink-0" />
                                        <div className="space-y-1">
                                            <p className="text-sm font-bold text-foreground">Aktivera Klarna i Stripe</p>
                                            <p className="text-xs text-foreground/85 leading-relaxed">
                                                För att erbjuda dina kunder att betala med Klarna, klicka dig in på din Stripe-dashboard via knappen ovan ("Hantera hos Stripe") och aktivera <strong>Klarna</strong> under inställningarna för betalningsmetoder (Payment Methods).
                                            </p>
                                        </div>
                                    </section>
                                )}

                                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                    <section className="bg-card p-8 rounded-3xl border border-border shadow-sm space-y-4">
                                        <div className="flex items-center gap-3">
                                            <div className="p-2 bg-champagne-50 dark:bg-champagne-950 text-champagne-600 rounded-lg">
                                                <Clock size={18} />
                                            </div>
                                            <h3 className="font-bold text-base text-foreground">Utbetalningsschema</h3>
                                        </div>
                                        <p className="text-sm text-foreground/80 leading-relaxed">
                                            Dina intäkter betalas ut automatiskt till ditt bankkonto den <span className="text-foreground font-bold">25:e varje månad</span>.
                                        </p>
                                        <div className="pt-2">
                                            <span className="text-xs font-bold text-champagne-600 bg-champagne-50 dark:bg-champagne-950/30 px-3 py-1.5 rounded-full uppercase tracking-widest">
                                                Nästa utbetalning: {getNextPayoutDate()}
                                            </span>
                                        </div>
                                    </section>

                                    <section className="bg-card p-8 rounded-3xl border border-border shadow-sm space-y-4">
                                        <div className="flex items-center gap-3">
                                            <div className="p-2 bg-purple-50 dark:bg-purple-950 text-purple-600 rounded-lg">
                                                <Check size={18} />
                                            </div>
                                            <h3 className="font-bold text-base text-foreground">Betalmetoder</h3>
                                        </div>
                                        <div className="grid grid-cols-2 gap-3">
                                            <div className="flex items-center gap-2 text-xs font-bold text-foreground/80">
                                                <div className={clsx("w-4 h-4 rounded-full flex items-center justify-center", salonData.stripeConnected ? "bg-emerald-500/10 text-emerald-500" : "bg-foreground/10 text-foreground/40")}>
                                                    <Check size={10} />
                                                </div>
                                                <span>Kortbetalning</span>
                                            </div>
                                            <div className="flex items-center gap-2 text-xs font-bold text-foreground/80">
                                                <div className={clsx("w-4 h-4 rounded-full flex items-center justify-center", salonData.stripeConnected ? "bg-emerald-500/10 text-emerald-500" : "bg-foreground/10 text-foreground/40")}>
                                                    <Check size={10} />
                                                </div>
                                                <span>Klarna</span>
                                            </div>
                                            <div className="flex items-center gap-2 text-xs font-bold text-foreground/80">
                                                <div className="w-4 h-4 rounded-full bg-emerald-500/10 text-emerald-500 flex items-center justify-center">
                                                    <Check size={10} />
                                                </div>
                                                <span>På plats</span>
                                            </div>
                                            <div className="flex items-center gap-2 text-xs font-bold text-foreground/80">
                                                <div className={clsx("w-4 h-4 rounded-full flex items-center justify-center", (salonData.stripeConnected && ['pro', 'luxe'].includes((salonData.tier || '').toLowerCase())) ? "bg-champagne-500/20 text-champagne-600" : "bg-foreground/10 text-foreground/40")}>
                                                    <Check size={10} />
                                                </div>
                                                <span>Presentkort (Add-on)</span>
                                            </div>
                                        </div>
                                    </section>
                                </div>

                                {/* Presentkort Add-on Status Card */}
                                {(() => {
                                    const isGcActive = salonData.stripeConnected && ['pro', 'luxe'].includes((salonData.tier || '').toLowerCase());
                                    const isBas = (salonData.tier || '').toLowerCase() === 'bas';

                                    if (isGcActive) {
                                        return (
                                            <section className="bg-champagne-500/10 p-8 rounded-3xl border border-champagne-500/30 flex flex-col md:flex-row gap-5 items-start md:items-center justify-between shadow-sm">
                                                <div className="flex gap-4 items-start">
                                                    <div className="w-12 h-12 rounded-2xl bg-champagne-500 text-white flex items-center justify-center shrink-0 shadow-md">
                                                        <Gift size={24} />
                                                    </div>
                                                    <div className="space-y-1">
                                                        <div className="flex items-center gap-2">
                                                            <h4 className="text-sm font-bold text-foreground">Glowbook Presentkort är aktiverat</h4>
                                                            <span className="text-[10px] bg-champagne-500 text-white px-2 py-0.5 rounded-full font-black uppercase tracking-wider">Aktivt add-on</span>
                                                        </div>
                                                        <p className="text-xs text-foreground/80 leading-relaxed max-w-2xl">
                                                            Kunder kan lösa in Glowbook Presentkort vid bokning hos din salong. När ett presentkort används överförs 100% av beloppet direkt till ditt Stripe-konto utan transaktionsavgift.
                                                        </p>
                                                    </div>
                                                </div>
                                            </section>
                                        );
                                    }

                                    return (
                                        <section className="bg-card p-8 rounded-3xl border border-border shadow-sm flex flex-col md:flex-row gap-5 items-start md:items-center justify-between">
                                            <div className="flex gap-4 items-start">
                                                <div className="w-12 h-12 rounded-2xl bg-foreground/5 text-foreground/40 flex items-center justify-center shrink-0">
                                                    <Gift size={24} />
                                                </div>
                                                <div className="space-y-1">
                                                    <div className="flex items-center gap-2">
                                                        <h4 className="text-sm font-bold text-foreground">Glowbook Presentkort (Tillägg)</h4>
                                                        <span className="text-[10px] bg-foreground/10 text-foreground/60 px-2 py-0.5 rounded-full font-black uppercase tracking-wider">Ej aktiverat</span>
                                                    </div>
                                                    <p className="text-xs text-foreground/70 leading-relaxed max-w-2xl">
                                                        {!salonData.stripeConnected && isBas
                                                            ? 'För att erbjuda presentkort som betalsätt behöver du ansluta Stripe Connect och uppgradera till Pro eller Luxe.'
                                                            : !salonData.stripeConnected
                                                            ? 'För att erbjuda presentkort som betalsätt behöver du ansluta ditt Stripe-konto ovan.'
                                                            : 'Presentkort är ett exklusivt tillägg för Pro och Luxe. Uppgradera ditt medlemskap för att ta emot presentkort från dina kunder.'}
                                                    </p>
                                                </div>
                                            </div>
                                            {isBas && (
                                                <button
                                                    onClick={() => setActiveTab('membership')}
                                                    className="px-5 py-3 rounded-2xl bg-foreground text-background hover:bg-champagne-600 hover:text-white text-xs font-bold transition-all shrink-0 cursor-pointer"
                                                >
                                                    Uppgradera till Pro
                                                </button>
                                            )}
                                        </section>
                                    );
                                })()}

                                <section className="bg-amber-500/5 p-8 rounded-3xl border border-amber-500/20 flex gap-4">
                                    <AlertTriangle size={24} className="text-amber-500 shrink-0" />
                                    <div className="space-y-1">
                                        <p className="text-sm font-bold text-foreground">Endast onlinebetalningar</p>
                                        <p className="text-xs text-foreground/80 leading-relaxed">
                                            Genom att aktivera Stripe Connect bekräftar du att du vill erbjuda onlinebetalning. Salonger utan ansluten Stripe kan endast erbjuda betalning på plats.
                                        </p>
                                    </div>
                                </section>
                                    </>
                                )}
                            </div>
                        )}

                        {/* ===== NOTISER TAB ===== */}
                        {activeTab === 'notifications' && (
                            <>
                                <section className="bg-card p-8 rounded-3xl border border-border shadow-sm space-y-6">
                                    <div className="flex items-center gap-3 mb-2">
                                        <div className="p-2 bg-yellow-50 dark:bg-yellow-950/30 text-yellow-700 dark:text-yellow-400 rounded-lg">
                                            <Bell size={20} />
                                        </div>
                                        <h2 className="text-xl font-bold text-foreground">{t('tab_notifications')}</h2>
                                    </div>
                                    <p className="text-foreground/50 text-sm">{t('desc_notifications_settings')}</p>

                                    <div className="space-y-4">
                                        {[
                                            { key: 'newBookings' as const, label: t('notif_new_bookings'), desc: t('notif_new_bookings_desc') },
                                            { key: 'cancellations' as const, label: t('notif_cancellations'), desc: t('notif_cancellations_desc') },
                                            { key: 'reminders' as const, label: t('notif_reminders'), desc: t('notif_reminders_desc') },
                                            { key: 'marketing' as const, label: t('notif_marketing'), desc: t('notif_marketing_desc') },
                                        ].map((item) => {
                                            const checked = (salonData as any).notificationSettings?.[item.key] ?? (item.key === 'newBookings' || item.key === 'cancellations');
                                            return (
                                                <div key={item.key} className="flex items-center justify-between py-3 border-b border-border/50 last:border-0">
                                                    <div>
                                                        <p className="font-bold text-foreground text-sm">{item.label}</p>
                                                        <p className="text-xs text-foreground/40">{item.desc}</p>
                                                    </div>
                                                    <label className="relative inline-flex items-center cursor-pointer">
                                                        <input
                                                            type="checkbox"
                                                            checked={checked}
                                                            onChange={(e) => {
                                                                hasUnsavedChanges.current = true;
                                                                setSalonData({
                                                                    ...salonData,
                                                                    notificationSettings: {
                                                                        ...((salonData as any).notificationSettings || {}),
                                                                        [item.key]: e.target.checked
                                                                    }
                                                                });
                                                            }}
                                                            className="sr-only peer"
                                                        />
                                                        <div className="w-11 h-6 bg-background border border-border peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-card after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-card after:border-border after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-foreground transition-colors"></div>
                                                    </label>
                                                </div>
                                            );
                                        })}
                                    </div>
                                </section>

                                <section className="bg-card p-8 rounded-3xl border border-border shadow-sm space-y-6 mt-8">
                                    <div className="flex items-center gap-3 mb-2">
                                        <div className="p-2 bg-champagne-50 dark:bg-champagne-950/30 text-champagne-700 dark:text-champagne-400 rounded-lg">
                                            <Clock size={20} />
                                        </div>
                                        <h2 className="text-xl font-bold text-foreground">Avbokningspolicy</h2>
                                    </div>
                                    <p className="text-foreground/50 text-sm">Bestäm hur långt innan en behandling som kunder har rätt att själva avboka eller omboka sin tid online.</p>

                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                        {[
                                            { value: 24, label: '24 Timmar', desc: 'Standardpolicy. Ger kunder flexibilitet men skyddar din planering.' },
                                            { value: 48, label: '48 Timmar', desc: 'Mer strikt. Ger dig mer tid att fylla avbokade tider med nya kunder.' }
                                        ].map((policy) => (
                                            <button
                                                key={policy.value}
                                                type="button"
                                                onClick={() => setSalonData({ ...salonData, cancellation_window_hours: policy.value })}
                                                className={clsx(
                                                    "p-6 rounded-2xl border text-left transition-all space-y-2 relative overflow-hidden group",
                                                    (salonData.cancellation_window_hours ?? 24) === policy.value 
                                                        ? "border-champagne-500 bg-champagne-500/5 shadow-md shadow-champagne-500/5" 
                                                        : "border-border hover:border-champagne-300 hover:bg-champagne-500/[0.01]"
                                                )}
                                            >
                                                <div className="flex items-center justify-between">
                                                    <span className="font-bold text-foreground text-base">{policy.label}</span>
                                                    <div className={clsx(
                                                        "w-5 h-5 rounded-full border flex items-center justify-center transition-colors",
                                                        (salonData.cancellation_window_hours ?? 24) === policy.value 
                                                            ? "border-champagne-500 bg-champagne-500 text-white" 
                                                            : "border-border bg-card group-hover:border-champagne-300"
                                                    )}>
                                                        {(salonData.cancellation_window_hours ?? 24) === policy.value && <Check size={12} strokeWidth={3} />}
                                                    </div>
                                                </div>
                                                <p className="text-xs text-foreground/50 leading-relaxed font-medium">{policy.desc}</p>
                                            </button>
                                        ))}
                                    </div>
                                </section>
                            </>
                        )}

                        {/* ===== MARKNADSFÖRING TAB ===== */}
                        {activeTab === 'marketing' && (
                            <div className="space-y-8">
                                <section className="bg-card p-8 rounded-3xl border border-border shadow-sm space-y-8 text-foreground transition-colors">
                                    <div className="flex items-center gap-3">
                                        <div className="p-2 bg-pink-50 dark:bg-pink-950/30 text-pink-600 dark:text-pink-400 rounded-lg transition-colors">
                                            <Sparkles size={20} />
                                        </div>
                                        <div>
                                            <h2 className="text-xl font-bold">{t('marketing_title')}</h2>
                                            <p className="text-foreground/50 text-xs">{t('marketing_desc')}</p>
                                        </div>
                                    </div>

                                    {/* Profile Links */}
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                        {salonData.tier === 'bas' && (
                                            <div className="space-y-4">
                                                <label className="block text-[10px] font-black uppercase tracking-widest text-foreground/30">{t('profile_link_label')}</label>
                                                <div className="flex gap-2">
                                                    <input
                                                        readOnly
                                                        type="text"
                                                        value={`${typeof window !== 'undefined' ? window.location.origin : ''}/salon/${(salonData as any).slug || slugifySalonName(salonData.name)}`}
                                                        className="flex-1 px-5 py-4 rounded-2xl border border-border bg-[#1a1a1a] text-white text-sm outline-none transition-colors shadow-inner font-medium tracking-wide"
                                                    />
                                                    <button
                                                        onClick={() => {
                                                            const url = `${window.location.origin}/salon/${(salonData as any).slug || slugifySalonName(salonData.name)}`;
                                                            navigator.clipboard.writeText(url);
                                                            setSavedSuccess(true);
                                                            setTimeout(() => setSavedSuccess(false), 2000);
                                                        }}
                                                        className="px-6 bg-white text-black rounded-2xl font-black text-xs uppercase tracking-widest hover:scale-105 transition-all shadow-lg shadow-white/10"
                                                    >
                                                        {t('copy_link_btn')}
                                                    </button>
                                                </div>
                                            </div>
                                        )}

                                        {salonData.tier !== 'bas' && (
                                            <div className="space-y-4">
                                                <div className="flex items-center justify-between">
                                                    <label className="block text-[10px] font-black uppercase tracking-widest text-champagne-600">Glow-tag (Kort-länk)</label>
                                                    <span className="text-[9px] font-black bg-champagne-500/10 text-champagne-600 px-2 py-0.5 rounded-md uppercase tracking-widest">Premium</span>
                                                </div>
                                                <div className="flex gap-2 p-1.5 bg-gradient-to-r from-champagne-500/5 to-transparent rounded-[24px] border border-champagne-500/10 transition-all hover:border-champagne-500/30">
                                                    <div className="flex-1 flex items-center px-5 py-4 bg-[#111] rounded-[18px] text-white text-sm font-heading font-black tracking-tight border border-white/5 overflow-hidden">
                                                        <span className="opacity-30 mr-1.5">glowbook.se/</span>
                                                        {salonData.slug || (salonData.name ? salonData.name.toLowerCase().trim().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '') : '...')}
                                                    </div>
                                                    <button
                                                        onClick={() => {
                                                            const actualSlug = salonData.slug || (salonData.name ? salonData.name.toLowerCase().trim().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '') : '');
                                                            if (!actualSlug) return;
                                                            const url = `${window.location.origin}/${actualSlug}`;
                                                            navigator.clipboard.writeText(url);
                                                            setSavedSuccess(true);
                                                            setTimeout(() => setSavedSuccess(false), 2000);
                                                        }}
                                                        className="px-8 bg-champagne-500 text-white rounded-[18px] font-black text-xs uppercase tracking-widest hover:bg-champagne-600 transition-all shadow-xl shadow-champagne-500/20 active:scale-95 flex items-center gap-2 group"
                                                    >
                                                        Kopiera
                                                        <ArrowRight size={14} className="group-hover:translate-x-1 transition-transform" />
                                                    </button>
                                                </div>
                                                <p className="text-[10px] text-foreground/30 font-medium px-1">
                                                    Använd din korta länk på Instagram och TikTok för att göra det enkelt för kunder att boka.
                                                </p>
                                            </div>
                                        )}

                                    </div>



                                    <div className="h-4" />

                                    {/* QR Section */}
                                    <div className="bg-card p-10 rounded-[40px] border border-border shadow-sm flex flex-col md:flex-row gap-12 items-center md:items-start">
                                        <div className="w-48 h-48 bg-white p-4 rounded-3xl shadow-xl flex-shrink-0 flex items-center justify-center border border-black/5 overflow-hidden group">
                                            {/* Legit QR Code Generation */}
                                            {(() => {
                                                const actualSlug = salonData.slug || (salonData.name ? salonData.name.toLowerCase().trim().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '') : '');
                                                const baseUrl = typeof window !== 'undefined' ? window.location.origin : 'https://glowbook.se';
                                                const finalUrl = salonData.tier !== 'bas'
                                                    ? `${baseUrl}/${actualSlug}`
                                                    : `${baseUrl}/salon/${actualSlug}`;

                                                return (
                                                    <img
                                                        src={`https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=${encodeURIComponent(finalUrl)}&margin=10&bgcolor=ffffff&color=000000`}
                                                        alt="Salon QR Code"
                                                        className="w-full h-full object-contain transition-transform group-hover:scale-110 duration-500"
                                                    />
                                                );
                                            })()}
                                        </div>
                                        <div className="space-y-6 flex-1 text-center md:text-left">
                                            <div className="space-y-2">
                                                <h3 className="text-2xl font-bold text-foreground">{t('qr_title')}</h3>
                                                <p className="text-sm text-foreground/50 leading-relaxed">{t('qr_desc')}</p>
                                            </div>
                                            <div className="flex flex-wrap gap-4 justify-center md:justify-start">
                                                <button 
                                                    onClick={() => {
                                                        const actualSlug = salonData.slug || (salonData.name ? salonData.name.toLowerCase().trim().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '') : '');
                                                        const baseUrl = typeof window !== 'undefined' ? window.location.origin : 'https://glowbook.se';
                                                        const finalUrl = salonData.tier !== 'bas'
                                                            ? `${baseUrl}/${actualSlug}`
                                                            : `${baseUrl}/salon/${actualSlug}`;
                                                        const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=1024x1024&data=${encodeURIComponent(finalUrl)}&margin=20&bgcolor=ffffff&color=000000`;
                                                        
                                                        fetch(qrUrl)
                                                            .then(res => res.blob())
                                                            .then(blob => {
                                                                const url = window.URL.createObjectURL(blob);
                                                                const a = document.createElement('a');
                                                                a.style.display = 'none';
                                                                a.href = url;
                                                                a.download = `glowbook-qr-${actualSlug}.png`;
                                                                document.body.appendChild(a);
                                                                a.click();
                                                                window.URL.revokeObjectURL(url);
                                                                document.body.removeChild(a);
                                                            });
                                                    }}
                                                    className="px-8 py-4 bg-foreground text-background rounded-2xl font-bold text-sm hover:scale-[1.02] transition-transform shadow-xl shadow-black/10">
                                                    {t('download_qr')}
                                                </button>

                                            </div>
                                        </div>
                                    </div>
                                </section>

                            </div>
                        )}


                        {/* ===== MALLAR TAB ===== */}
                        {activeTab === 'templates' && (
                            <div className="space-y-8">
                                <section className="bg-card p-8 rounded-3xl border border-border shadow-sm space-y-8 text-foreground transition-colors overflow-hidden">
                                    <div className="flex items-center gap-3">
                                        <div className="p-2 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-600 dark:text-emerald-400 rounded-lg transition-colors">
                                            <ClipboardList size={20} />
                                        </div>
                                        <div>
                                            <h2 className="text-xl font-bold">{t('templates_title')}</h2>
                                            <p className="text-foreground/50 text-xs">{t('templates_desc')}</p>
                                        </div>
                                    </div>

                                    <div className="space-y-6">
                                        {[
                                            { id: 'directions', label: t('templates_label_directions'), placeholder: 'T.ex. Vi ligger 5 min från T-centralen, porten till vänster om Apoteket...' },
                                            { id: 'policy', label: t('templates_label_policy'), placeholder: 'T.ex. Avbokning sker senast 24h innan besöket...' },
                                            { id: 'preparation', label: t('templates_label_preparation'), placeholder: 'T.ex. Kom utan smink till din fransbehandling för bästa resultat...' },
                                        ].map((tpl) => (
                                            <div key={tpl.id} className="space-y-2">
                                                <label className="block text-[10px] font-black uppercase tracking-widest text-foreground/30 pl-1">{tpl.label}</label>
                                                <div className="relative group">
                                                    <textarea
                                                        value={salonData.messageTemplates?.[tpl.id as keyof typeof salonData.messageTemplates] || ''}
                                                        onChange={(e) => {
                                                            setSalonData(prev => ({
                                                                ...prev,
                                                                messageTemplates: {
                                                                    ...prev.messageTemplates,
                                                                    [tpl.id]: e.target.value
                                                                }
                                                            }));
                                                        }}
                                                        placeholder={tpl.placeholder}
                                                        className="w-full p-5 rounded-2xl border border-border bg-background text-sm outline-none focus:border-champagne-500 transition-all min-h-[120px] resize-none pr-12 transition-colors"
                                                    />
                                                    <div className="absolute top-4 right-4 text-foreground/10 group-focus-within:text-champagne-500 transition-colors">
                                                        <Save size={18} />
                                                    </div>
                                                </div>
                                            </div>
                                        ))}

                                        <div className="p-6 bg-emerald-50/50 dark:bg-emerald-950/20 rounded-2xl border border-emerald-100 dark:border-emerald-900/10 flex items-start gap-4 transition-colors">
                                            <div className="p-1.5 bg-emerald-500 text-white rounded-full shrink-0"><Check size={12} /></div>
                                            <p className="text-xs text-emerald-800/70 dark:text-emerald-300/60 leading-relaxed italic font-medium">
                                                Dessa mallar kan skickas med ett klick via chatten eller skickas automatiskt i bokningsbekräftelsen om du har Premium-paket.
                                            </p>
                                        </div>

                                        <button
                                            onClick={() => handleSave(salonData)}
                                            disabled={isSaving}
                                            className="w-full py-5 bg-[#111] dark:bg-white text-white dark:text-[#111] rounded-2xl font-black text-xs uppercase tracking-[0.2em] hover:bg-champagne-600 hover:text-white transition-all shadow-xl active:scale-95 font-body disabled:opacity-50"
                                        >
                                            {isSaving ? 'Sparar...' : t('templates_save_btn')}
                                        </button>
                                    </div>
                                </section>
                            </div>
                        )}

                        {/* ===== UTFÖRARE TAB (LUXE ONLY) ===== */}
                        {activeTab === 'practitioners' && (
                            <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
                                <section className="bg-card p-8 rounded-3xl border border-border shadow-sm space-y-8 text-foreground transition-colors overflow-hidden">
                                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                                        <div className="flex items-center gap-3">
                                            <div className="p-2 bg-blue-50 dark:bg-blue-950/30 text-blue-600 dark:text-blue-400 rounded-lg">
                                                <Users size={20} />
                                            </div>
                                            <div>
                                                <h2 className="text-xl font-bold">{t('practitioners_title')}</h2>
                                                <p className="text-foreground/50 dark:text-white/60 text-xs">
                                                    {salonData.tier === 'bas'
                                                        ? 'BAS-planen är begränsad till en (1) utförare.'
                                                        : t('practitioners_desc')}
                                                </p>
                                            </div>
                                        </div>
                                        <button
                                            onClick={() => {
                                                if (salonData.tier !== 'luxe' && (salonData.practitioners?.length || 0) >= 1) {
                                                    alert("Du behöver uppgradera till LUXE för att lägga till fler än en utövare.");
                                                    setActiveTab('membership');
                                                } else {
                                                    setEditingPractitionerId(null);
                                                    setNewPractitioner({ name: '', role: '', title: '', categories: [], image: '' });
                                                    setIsAddPractitionerModalOpen(true);
                                                }
                                            }}
                                            className={clsx(
                                                "px-6 py-3 rounded-xl font-bold text-xs uppercase tracking-widest hover:scale-105 transition-transform flex items-center gap-2",
                                                salonData.tier !== 'luxe' && (salonData.practitioners?.length || 0) >= 1
                                                    ? "bg-foreground/10 text-foreground/30 cursor-not-allowed"
                                                    : "bg-foreground text-background"
                                            )}
                                        >
                                            <Plus size={16} /> {t('practitioners_add_btn')}
                                            {salonData.tier !== 'luxe' && (salonData.practitioners?.length || 0) >= 1 && (
                                                <span className="ml-1 text-[8px] bg-amber-500 text-white px-1.5 py-0.5 rounded-full ring-2 ring-card">LUXE krävs</span>
                                            )}
                                        </button>
                                    </div>

                                    <div className="grid grid-cols-1 gap-6">
                                        {salonData.practitioners.length > 0 ? (
                                            salonData.practitioners.map((p: any) => (
                                                <div key={p.id} className="space-y-4 animate-in fade-in slide-in-from-bottom-2 duration-300">
                                                    <div className="p-6 rounded-[32px] border border-border bg-foreground/[0.02] flex items-center justify-between group hover:border-blue-500/30 transition-all">
                                                        <div className="flex items-center gap-4">
                                                            {p.image ? (
                                                                <img src={p.image} alt={p.name} className="w-14 h-14 rounded-2xl object-cover shadow-lg shadow-blue-500/10" />
                                                            ) : (
                                                                <div className="w-14 h-14 rounded-2xl bg-blue-500 text-white flex items-center justify-center font-bold text-xl shadow-lg shadow-blue-500/10">
                                                                    {p.name.charAt(0)}
                                                                </div>
                                                            )}
                                                            <div>
                                                                <h4 className="font-bold text-lg">{p.name}</h4>
                                                                <p className="text-[10px] text-foreground/40 font-bold uppercase tracking-[0.2em]">{p.title || p.role}</p>
                                                                {p.title && p.role && p.title !== p.role && <p className="text-[9px] text-foreground/25 font-medium">{p.role}</p>}
                                                                {(p.categories && p.categories.length > 0) && (
                                                                    <div className="flex flex-wrap gap-1 mt-1.5">
                                                                        {p.categories.map((cat: string) => (
                                                                            <span key={cat} className="px-2 py-0.5 bg-violet-100 dark:bg-violet-900/30 text-violet-700 dark:text-violet-300 text-[9px] font-bold rounded-md uppercase tracking-wider">
                                                                                {cat}
                                                                            </span>
                                                                        ))}
                                                                    </div>
                                                                )}
                                                            </div>
                                                        </div>
                                                        <div className="flex items-center gap-3">
                                                            <button
                                                                onClick={() => {
                                                                    setEditingPractitionerId(p.id);
                                                                    setNewPractitioner({
                                                                        name: p.name,
                                                                        role: p.role,
                                                                        title: p.title,
                                                                        categories: p.categories || [],
                                                                        image: p.image || ''
                                                                    });
                                                                    setShowCategorySelector(p.categories && p.categories.length > 0);
                                                                    setIsAddPractitionerModalOpen(true);
                                                                }}
                                                                className="p-3 text-foreground/20 hover:text-blue-500 transition-colors bg-foreground/5 rounded-xl"
                                                                title="Redigera Profil"
                                                            >
                                                                <User size={18} />
                                                            </button>
                                                            <button
                                                                onClick={() => {
                                                                    if (managingScheduleId === p.id) {
                                                                        setManagingScheduleId(null);
                                                                    } else {
                                                                        setManagingScheduleId(p.id);
                                                                        setScheduleBuffer(p.schedule || {});
                                                                    }
                                                                }}
                                                                className={clsx(
                                                                    "px-5 py-2.5 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all",
                                                                    managingScheduleId === p.id ? "bg-blue-500 text-white" : "bg-foreground/5 text-foreground/50 hover:bg-foreground/10"
                                                                )}
                                                            >
                                                                {managingScheduleId === p.id ? 'Stäng Schema' : 'Hantera Schema'}
                                                            </button>
                                                            <button
                                                                onClick={() => {
                                                                    const updated = {
                                                                        ...salonData,
                                                                        practitioners: salonData.practitioners.filter((ptr: any) => ptr.id !== p.id)
                                                                    };
                                                                    setSalonData(updated);
                                                                    localStorage.setItem('glowbook_salon', JSON.stringify(updated));
                                                                }}
                                                                className="p-3 text-foreground/20 hover:text-red-500 transition-colors bg-foreground/5 rounded-xl"
                                                            >
                                                                <Plus size={18} className="rotate-45" />
                                                            </button>
                                                        </div>
                                                    </div>

                                                </div>

                                            ))
                                        ) : (
                                            <div className="py-20 flex flex-col items-center justify-center text-center space-y-4 bg-foreground/[0.02] rounded-[32px] border border-dashed border-border">
                                                <div className="w-16 h-16 bg-foreground/5 rounded-full flex items-center justify-center text-foreground/20">
                                                    <Users size={32} />
                                                </div>
                                                <div className="space-y-1">
                                                    <p className="font-bold text-foreground">Ingen personal tillagd</p>
                                                    <p className="text-xs text-foreground/40">Lägg till dina kollegor för att komma igång.</p>
                                                </div>
                                            </div>
                                        )}
                                    </div>

                                    <div className="p-6 bg-blue-50/50 dark:bg-blue-600/10 rounded-2xl border border-blue-100 dark:border-blue-500/10">
                                        <p className="text-[11px] text-blue-800/70 dark:text-blue-100 leading-relaxed italic font-medium">
                                            Som LUXE-användare kan du Lägga till obegränsat antal utförare. Kunder kommer se dessa val när de väljer behandling.
                                        </p>
                                    </div>
                                </section>
                            </div>
                        )}
                    </div>

                {/* Auto-save floating indicator */}
                {saveStatus !== 'idle' && (
                    <div className="fixed bottom-6 right-6 sm:bottom-10 sm:right-10 z-[100]">
                        <motion.div
                            initial={{ opacity: 0, y: 10 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: 10 }}
                            className={clsx(
                                "flex items-center gap-2 px-5 py-3 rounded-full text-xs font-bold shadow-xl",
                                saveStatus === 'success' ? "bg-emerald-500 text-white"
                                : "bg-red-500 text-white"
                            )}
                        >
                            {saveStatus === 'success' && <Check size={14} strokeWidth={3} />}
                            {saveStatus === 'error' && <X size={14} strokeWidth={3} />}
                            {saveStatus === 'success' ? 'Sparat!' : errorMessage || 'Fel'}
                        </motion.div>
                    </div>
                )}
            </main >

            {/* Verification Modal */}
            <AnimatePresence>
                {
                    isVerificationModalOpen && (
                        <>
                            <motion.div
                                initial={{ opacity: 0 }}
                                animate={{ opacity: 1 }}
                                exit={{ opacity: 0 }}
                                onClick={() => setIsVerificationModalOpen(false)}
                                className="fixed inset-0 bg-background/80 backdrop-blur-md z-[200]"
                            />
                            <motion.div
                                initial={{ opacity: 0, scale: 0.95, y: 20 }}
                                animate={{ opacity: 1, scale: 1, y: 0 }}
                                exit={{ opacity: 0, scale: 0.95, y: 20 }}
                                className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-full max-w-lg bg-card rounded-[40px] shadow-2xl z-[201] overflow-hidden border border-border p-10 space-y-8"
                            >
                                <div className="text-center space-y-2">
                                    <div className="w-20 h-20 bg-blue-50 dark:bg-blue-950/30 text-blue-500 rounded-3xl flex items-center justify-center mx-auto mb-6">
                                        <Shield size={40} />
                                    </div>
                                    <h3 className="text-2xl font-bold font-heading">{t('verification_modal_title')}</h3>
                                    <p className="text-sm text-foreground/50 leading-relaxed">
                                        {t('verification_modal_desc')}
                                    </p>
                                </div>

                                <div className="space-y-6">
                                     {/* Category Dropdown Selection */}
                                     <div className="space-y-2 text-left">
                                         <label className="block text-[10px] font-black uppercase tracking-widest text-foreground/45">Vilken kategori avser diplomet?</label>
                                         <div className="relative">
                                             <select
                                                 value={verificationCategory}
                                                 onChange={(e) => setVerificationCategory(e.target.value)}
                                                 className="w-full px-5 py-4 rounded-xl border border-border bg-card text-foreground focus:border-champagne-500 outline-none transition-all shadow-sm appearance-none cursor-pointer font-bold"
                                             >
                                                 {["Naglar", "Hudvård", "Hårvård", "Massage", "Fransar & Bryn", "Estetisk Injektion", "Tatuering", "Spa", "Makeup", "Fotvård", "Kiropraktik", "Naprapati", "Tandblekning", "Piercing", "Barberare"].map(cat => (
                                                     <option key={cat} value={cat}>{cat}</option>
                                                 ))}
                                             </select>
                                             <div className="absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none text-foreground/30">
                                                 <ChevronDown size={20} />
                                             </div>
                                         </div>
                                     </div>

                                    <label className="block p-10 border-2 border-dashed border-border rounded-[32px] hover:border-blue-500/50 transition-all cursor-pointer group bg-foreground/[0.02]">
                                        <input
                                            type="file"
                                            className="sr-only"
                                            onChange={(e) => {
                                                const file = e.target.files?.[0];
                                                if (file) {
                                                    if (file.size > 5 * 1024 * 1024) {
                                                        alert('Filen är för stor. Max 5 MB.');
                                                        return;
                                                    }
                                                    setUploadedDiplomaFile(file);
                                                    setUploadedDiploma(file.name);
                                                }
                                            }}
                                        />
                                        <div className="flex flex-col items-center gap-3 text-foreground/30 group-hover:text-blue-500 transition-colors">
                                            {uploadedDiploma ? (
                                                <div className="flex flex-col items-center gap-2">
                                                    <CheckCircle2 size={32} className="text-green-500" />
                                                    <span className="text-xs font-bold text-green-500 uppercase tracking-widest">Fil vald</span>
                                                </div>
                                            ) : (
                                                <>
                                                    <Upload size={32} />
                                                    <div className="text-center">
                                                        <p className="text-xs font-bold uppercase tracking-widest">{t('verification_upload_btn')}</p>
                                                        <p className="text-[10px] opacity-60 mt-1">PDF, JPG eller PNG (Max 5MB)</p>
                                                    </div>
                                                </>
                                            )}
                                        </div>
                                    </label>

                                    <div className="p-5 bg-foreground/[0.03] rounded-2xl flex gap-4 items-start border border-border">
                                        <Info size={16} className="text-blue-400 shrink-0 mt-0.5" />
                                        <p className="text-[10px] text-foreground/40 font-medium leading-relaxed italic">
                                            När du är verifierad kommer en blå badge visas på din offentliga profil. Detta ökar chansen för bokningar med upp till 40%.
                                        </p>
                                    </div>
                                    <button
                                        disabled={!uploadedDiplomaFile || isSubmittingVerification}
                                        onClick={async () => {
                                            if (!uploadedDiplomaFile || !salonData.id) return;
                                            setIsSubmittingVerification(true);
                                            try {
                                                const formData = new FormData();
                                                formData.append('file', uploadedDiplomaFile);
                                                const uploadRes = await fetch('/api/blob/upload', {
                                                    method: 'POST',
                                                    body: formData
                                                });
                                                const uploadJson = await uploadRes.json();
                                                if (!uploadRes.ok || !uploadJson.url) {
                                                    throw new Error(uploadJson.error || 'Uppladdningen misslyckades');
                                                }

                                                const updateRes = await fetch('/api/salons/update', {
                                                    method: 'POST',
                                                    headers: { 'Content-Type': 'application/json' },
                                                    body: JSON.stringify({
                                                        id: salonData.id,
                                                        verification_requested: true,
                                                        verificationDocumentUrl: uploadJson.url,
                                                        verificationCategory
                                                    })
                                                });
                                                if (!updateRes.ok) {
                                                    const uJson = await updateRes.json().catch(() => ({}));
                                                    throw new Error(uJson.error || 'Kunde inte spara verifieringsansökan');
                                                }

                                                const updatedSalonState = {
                                                    ...salonData,
                                                    verification_requested: true,
                                                    verificationStatus: 'pending' as const
                                                };
                                                setSalonData(updatedSalonState);
                                                localStorage.setItem('glowbook_salon', JSON.stringify(updatedSalonState));
                                                sessionStorage.setItem('glowbook_salon', JSON.stringify(updatedSalonState));

                                                setIsVerificationModalOpen(false);
                                                setUploadedDiploma(null);
                                                setUploadedDiplomaFile(null);
                                                setSavedSuccess(true);
                                                setTimeout(() => setSavedSuccess(false), 3000);
                                                window.dispatchEvent(new Event('glowbook_update'));
                                            } catch (err: any) {
                                                alert(err.message || 'Ett fel uppstod vid uppladdning.');
                                            } finally {
                                                setIsSubmittingVerification(false);
                                            }
                                        }}
                                        className="w-full py-5 bg-blue-600 text-white rounded-2xl font-black text-xs uppercase tracking-[0.2em] shadow-xl hover:bg-blue-700 transition-all disabled:opacity-50 disabled:cursor-not-allowed group"
                                    >
                                        {isSubmittingVerification ? (
                                            <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin mx-auto" />
                                        ) : (
                                            t('verification_submit_btn') || 'Skicka för granskning'
                                        )}
                                    </button>
                                </div>
                            </motion.div>
                        </>
                    )
                }
            </AnimatePresence >

            {/* Add Practitioner Modal */}
            <AnimatePresence>
                {
                    isAddPractitionerModalOpen && (
                        <>
                            <motion.div
                                initial={{ opacity: 0 }}
                                animate={{ opacity: 1 }}
                                exit={{ opacity: 0 }}
                                onClick={() => setIsAddPractitionerModalOpen(false)}
                                className="fixed inset-0 bg-background/80 backdrop-blur-md z-[200]"
                            />
                            <motion.div
                                initial={{ opacity: 0, scale: 0.95, y: 20 }}
                                animate={{ opacity: 1, scale: 1, y: 0 }}
                                exit={{ opacity: 0, scale: 0.95, y: 20 }}
                                className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-full max-w-md bg-card rounded-[40px] shadow-2xl z-[201] overflow-hidden border border-border"
                            >
                                <div className="bg-blue-600 p-8 text-white flex justify-between items-center">
                                    <div>
                                        <h3 className="text-xl font-bold">{editingPractitionerId ? 'Redigera utförare' : 'Lägg till utförare'}</h3>
                                        <p className="text-white/60 text-xs">Personalen synas i bokningsflödet baserat på titel</p>
                                    </div>
                                    <button onClick={() => {
                                        setIsAddPractitionerModalOpen(false);
                                        setEditingPractitionerId(null);
                                        setNewPractitioner({ name: '', role: '', title: '', categories: [], image: '' });
                                        setShowCategorySelector(false);
                                    }} className="hover:rotate-90 transition-transform"><Plus size={24} className="rotate-45" /></button>
                                </div>

                                <div className="p-8 space-y-6">
                                    <div className="space-y-4">
                                        <div>
                                            <label className="block text-[10px] font-black uppercase tracking-widest text-foreground/30 mb-2">Fullständigt namn</label>
                                            <input
                                                type="text"
                                                value={newPractitioner.name}
                                                onChange={(e) => setNewPractitioner({ ...newPractitioner, name: e.target.value })}
                                                className="w-full px-5 py-4 rounded-2xl bg-foreground/5 border border-border focus:border-blue-500 outline-none transition-all placeholder:text-foreground/20"
                                                placeholder="T.ex. Maria Nilsson"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-[10px] font-black uppercase tracking-widest text-foreground/30 mb-2">Yrkestitel</label>
                                            <div className="relative">
                                                <select
                                                    value={newPractitioner.title}
                                                    onChange={(e) => setNewPractitioner({ ...newPractitioner, title: e.target.value })}
                                                    className="w-full px-5 py-4 rounded-2xl bg-foreground/5 border border-border focus:border-blue-500 outline-none transition-all text-foreground appearance-none cursor-pointer"
                                                >
                                                    <option value="" className="bg-card">Välj primär yrkestitel...</option>
                                                    <option value="Frisör" className="bg-card">Frisör</option>
                                                    <option value="Barberare" className="bg-card">Barberare</option>
                                                    <option value="Fransstylist" className="bg-card">Fransstylist</option>
                                                    <option value="Nagelterapeut" className="bg-card">Nagelterapeut</option>
                                                    <option value="Hudterapeut" className="bg-card">Hudterapeut</option>
                                                    <option value="Massör" className="bg-card">Massör / Massageterapeut</option>
                                                    <option value="Makeup-artist" className="bg-card">Makeup-artist</option>
                                                    <option value="Brow stylist" className="bg-card">Brow stylist</option>
                                                    <option value="Tatuerare" className="bg-card">Tatuerare</option>
                                                    <option value="Piercing" className="bg-card">Piercing</option>
                                                    <option value="Kiropraktor" className="bg-card">Kiropraktor</option>
                                                    <option value="Naprapat" className="bg-card">Naprapat</option>
                                                    <option value="Tandblekare" className="bg-card">Tandblekare</option>
                                                    <option value="Estetisk Injektionsspecialist" className="bg-card">Estetisk Injektionsspecialist</option>
                                                    <option value="SPA-terapeut" className="bg-card">SPA-terapeut</option>
                                                    <option value="Lasertekniker" className="bg-card">Lasertekniker</option>
                                                    <option value="Fotvårdsterapeut" className="bg-card">Fotvårdsterapeut</option>
                                                    <option value="Personal" className="bg-card">Övrig personal</option>
                                                </select>
                                                <ChevronDown className="absolute right-5 top-1/2 -translate-y-1/2 text-foreground/30 pointer-events-none" size={18} />
                                            </div>
                                        </div>

                                        <div>
                                            <button
                                                type="button"
                                                onClick={() => setShowCategorySelector(!showCategorySelector)}
                                                className="text-xs font-bold text-violet-600 hover:text-violet-700 flex items-center gap-1.5 transition-colors duration-200 mt-2 hover:underline select-none"
                                            >
                                                {showCategorySelector ? '− Dölj extra kategorier' : '+ Lägg till fler kategorier / specialiseringar'}
                                            </button>
                                            
                                            {showCategorySelector && (
                                                <div className="mt-3 space-y-2 border-t border-border/40 pt-3 animate-in fade-in slide-in-from-top-2 duration-300">
                                                    <label className="block text-[10px] font-black uppercase tracking-widest text-foreground/30 mb-1">Extra kategorier</label>
                                                    <p className="text-[10px] text-foreground/50 mb-3 leading-relaxed">Välj ytterligare kategorier som utövaren kan utföra tjänster inom.</p>
                                                    <div className="flex flex-wrap gap-2">
                                                        {['Frisör', 'Barberare', 'Fransstylist', 'Nagelterapeut', 'Hudterapeut', 'Massör', 'Makeup-artist', 'Brow stylist', 'Tatuerare', 'Piercing', 'Kiropraktor', 'Naprapat', 'Tandblekning', 'Estetisk Injektion', 'Spa', 'Lasertekniker', 'Fotvårdsterapeut'].map(cat => (
                                                            <button
                                                                key={cat}
                                                                type="button"
                                                                onClick={() => {
                                                                    const cats = newPractitioner.categories || [];
                                                                    setNewPractitioner({
                                                                        ...newPractitioner,
                                                                        categories: cats.includes(cat)
                                                                            ? cats.filter(c => c !== cat)
                                                                            : [...cats, cat]
                                                                    });
                                                                }}
                                                                className={clsx(
                                                                    "px-3 py-1.5 rounded-xl text-[10px] font-bold transition-all border select-none",
                                                                    (newPractitioner.categories || []).includes(cat)
                                                                        ? "bg-violet-600 text-white border-violet-600 shadow-md"
                                                                        : "bg-foreground/5 text-foreground/40 border-border hover:border-violet-300 hover:text-violet-500"
                                                                )}
                                                            >
                                                                {cat}
                                                            </button>
                                                        ))}
                                                    </div>
                                                </div>
                                            )}
                                        </div>

                                        <div>
                                            <label className="block text-[10px] font-black uppercase tracking-widest text-foreground/30 mb-2">Beskrivning / Specialisering (valfritt)</label>
                                            <input
                                                type="text"
                                                value={newPractitioner.role}
                                                onChange={(e) => setNewPractitioner({ ...newPractitioner, role: e.target.value })}
                                                className="w-full px-5 py-4 rounded-2xl bg-foreground/5 border border-border focus:border-blue-500 outline-none transition-all placeholder:text-foreground/20"
                                                placeholder="T.ex. Specialiserad på balayage"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-[10px] font-black uppercase tracking-widest text-foreground/30 mb-2">Profilbilds-URL (valfritt)</label>
                                            <input
                                                type="text"
                                                value={newPractitioner.image}
                                                onChange={(e) => setNewPractitioner({ ...newPractitioner, image: e.target.value })}
                                                className="w-full px-5 py-4 rounded-2xl bg-foreground/5 border border-border focus:border-blue-500 outline-none transition-all placeholder:text-foreground/20 text-xs"
                                                placeholder="Klistra in bildlänk (t.ex. https://image.com/my-pic.jpg)"
                                            />
                                            {newPractitioner.image && (
                                                <div className="mt-3 flex items-center gap-3 bg-foreground/5 p-3 rounded-2xl border border-border">
                                                    <img src={newPractitioner.image} alt="Preview" className="w-10 h-10 rounded-full object-cover shadow-md" onError={(e) => { (e.target as any).style.display = 'none'; }} />
                                                    <span className="text-[10px] text-foreground/50 font-bold uppercase tracking-wider">Förhandsvisning</span>
                                                </div>
                                            )}
                                        </div>
                                    </div>

                                    <div className="p-4 bg-blue-500/10 rounded-2xl border border-blue-500/20">
                                        <p className="text-[10px] text-blue-600 dark:text-blue-300 font-medium leading-relaxed">
                                            <strong className="text-blue-700 dark:text-blue-200 uppercase font-black tracking-tighter mr-1">Tips:</strong> Yrkestiteln avgör vilka tjänster som visas för kunden. En &quot;Fransstylist&quot; kopplas automatiskt till franstjänster, inte klippning.
                                        </p>
                                    </div>

                                    <motion.button
                                        whileHover={{ scale: 1.01 }}
                                        whileTap={{ scale: 0.99 }}
                                        onClick={() => {
                                            if (!newPractitioner.name || !newPractitioner.title) return;

                                            if (editingPractitionerId) {
                                                // Update existing
                                                const updatedPractitioners = salonData.practitioners.map((ptr: any) =>
                                                    ptr.id === editingPractitionerId
                                                        ? {
                                                            ...ptr,
                                                            name: newPractitioner.name,
                                                            title: newPractitioner.title,
                                                            role: newPractitioner.role || newPractitioner.title,
                                                            categories: newPractitioner.categories.length > 0 ? newPractitioner.categories : [newPractitioner.title],
                                                            image: newPractitioner.image
                                                        }
                                                        : ptr
                                                );
                                                const updated = { ...salonData, practitioners: updatedPractitioners };
                                                setSalonData(updated as any);
                                                localStorage.setItem('glowbook_salon', JSON.stringify(updated));
                                                setEditingPractitionerId(null);
                                            } else {
                                                // Create new
                                                const p = {
                                                    id: crypto.randomUUID(),
                                                    name: newPractitioner.name,
                                                    title: newPractitioner.title,
                                                    role: newPractitioner.role || newPractitioner.title,
                                                    image: newPractitioner.image,
                                                    schedule: {},
                                                    status: 'active',
                                                    categories: newPractitioner.categories.length > 0 ? newPractitioner.categories : [newPractitioner.title]
                                                };
                                                const updated = {
                                                    ...salonData,
                                                    practitioners: [...(salonData.practitioners || []), p]
                                                };
                                                setSalonData(updated as any);
                                                localStorage.setItem('glowbook_salon', JSON.stringify(updated));
                                            }

                                            setIsAddPractitionerModalOpen(false);
                                            setNewPractitioner({ name: '', role: '', title: '', categories: [], image: '' });
                                            setShowCategorySelector(false);
                                            setSavedSuccess(true);
                                            setTimeout(() => setSavedSuccess(false), 2000);
                                        }}
                                        disabled={!newPractitioner.name || !newPractitioner.title}
                                        className={clsx(
                                            "w-full py-5 rounded-2xl font-black text-xs uppercase tracking-[0.2em] shadow-xl transition-all font-body",
                                            newPractitioner.name && newPractitioner.title
                                                ? (editingPractitionerId ? "bg-emerald-600 text-white hover:bg-emerald-700" : "bg-blue-600 text-white hover:bg-blue-700")
                                                : "bg-foreground/10 text-foreground/30 cursor-not-allowed"
                                        )}
                                    >
                                        {editingPractitionerId ? 'Spara ändringar' : 'Lägg till personal'}
                                    </motion.button>
                                </div>
                            </motion.div>
                        </>
                    )
                }
            </AnimatePresence >

            {/* Schedule Edit Modal - uses extracted component */}
            <AnimatePresence>
                {
                    managingScheduleId && (() => {
                        const practitioner = salonData.practitioners.find(p => p.id === managingScheduleId);
                        if (!practitioner) return null;
                        return (
                            <WeeklyScheduleGrid
                                practitioner={practitioner}
                                appointments={salonData.appointments || []}
                                onClose={() => setManagingScheduleId(null)}
                                onSave={(normalized) => {
                                    const updatedPractitioners = salonData.practitioners.map((ptr: any) =>
                                        ptr.id === managingScheduleId ? { ...ptr, schedule: normalized } : ptr
                                    );
                                    const updated = { ...salonData, practitioners: updatedPractitioners };
                                    setSalonData(updated as any);
                                    localStorage.setItem('glowbook_salon', JSON.stringify(updated));
                                    setManagingScheduleId(null);
                                    setSavedSuccess(true);
                                    setTimeout(() => setSavedSuccess(false), 2000);
                                }}
                            />
                        );
                    })()
                }
            </AnimatePresence>

        </div>
    );
}

