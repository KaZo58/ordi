import {
  Accessibility, AppWindow, Baby, Bandage, Bike, Briefcase, Building2, Bus, Car, Clapperboard,
  Cloud, Coins, CreditCard, Droplets, Dumbbell, FileText, Flame, Gamepad2, Globe, GraduationCap,
  HandCoins, Headphones, Heart, HeartPulse, Heater, House, Landmark, Lock, MonitorPlay, Music,
  Newspaper, Package, PawPrint, Phone, Plane, Radio, Scale, Shield, ShieldCheck, Smartphone,
  Smile, Sofa, Sparkles, Stethoscope, Tag, Trash2, Trophy, Truck, Tv, Wifi, Wrench, Zap, BookOpen,
  type LucideIcon,
} from 'lucide-react';
import type { Category } from '../types';

/**
 * The selectable types per category.
 *
 * Generic types are translated (see `type.<id>` in src/i18n). Well-known
 * services are listed by name only, as plain text, to tell the user which
 * service an entry refers to. No logos or other brand assets are used; every
 * type is shown with a generic icon. See the trademark notice in the app.
 */
export interface TypeDef {
  id: string;
  icon: LucideIcon;
  /** Proper name of a third-party service. Shown as is, never translated. */
  brand?: string;
  /** Sub-heading in the picker (subscriptions only). */
  group?: SubscriptionGroup;
}

export type SubscriptionGroup = 'video' | 'music' | 'reading' | 'software' | 'gaming' | 'more';
export const SUBSCRIPTION_GROUPS: readonly SubscriptionGroup[] = [
  'video', 'music', 'reading', 'software', 'gaming', 'more',
];

export const CUSTOM_TYPE = 'custom';

const brand = (id: string, name: string, icon: LucideIcon, group: SubscriptionGroup): TypeDef => ({
  id, icon, brand: name, group,
});

const CONTRACT_TYPES: TypeDef[] = [
  { id: 'electricity', icon: Zap },
  { id: 'gas', icon: Flame },
  { id: 'water', icon: Droplets },
  { id: 'heating', icon: Heater },
  { id: 'internet', icon: Wifi },
  { id: 'mobile', icon: Smartphone },
  { id: 'landline', icon: Phone },
  { id: 'tv', icon: Tv },
  { id: 'broadcast_fee', icon: Radio },
  { id: 'rent', icon: House },
  { id: 'waste', icon: Trash2 },
  { id: 'bank_account', icon: Landmark },
  { id: 'credit_card', icon: CreditCard },
  { id: 'loan', icon: HandCoins },
  { id: 'leasing', icon: Car },
  { id: 'public_transport', icon: Bus },
  { id: 'gym', icon: Dumbbell },
  { id: 'membership', icon: Trophy },
  { id: 'education', icon: GraduationCap },
  { id: 'childcare', icon: Baby },
  { id: 'maintenance', icon: Wrench },
];

const INSURANCE_TYPES: TypeDef[] = [
  { id: 'health', icon: HeartPulse },
  { id: 'private_health', icon: Stethoscope },
  { id: 'dental', icon: Smile },
  { id: 'care', icon: Accessibility },
  { id: 'liability', icon: Shield },
  { id: 'legal', icon: Scale },
  { id: 'household', icon: Sofa },
  { id: 'building', icon: Building2 },
  { id: 'car_insurance', icon: Car },
  { id: 'life', icon: Heart },
  { id: 'disability', icon: Briefcase },
  { id: 'accident', icon: Bandage },
  { id: 'pension', icon: Coins },
  { id: 'travel', icon: Plane },
  { id: 'pet', icon: PawPrint },
  { id: 'bike_insurance', icon: Bike },
  { id: 'device', icon: ShieldCheck },
];

const SUBSCRIPTION_TYPES: TypeDef[] = [
  brand('netflix', 'Netflix', Clapperboard, 'video'),
  brand('prime_video', 'Prime Video', Clapperboard, 'video'),
  brand('disney_plus', 'Disney+', Clapperboard, 'video'),
  brand('apple_tv', 'Apple TV', Clapperboard, 'video'),
  brand('youtube_premium', 'YouTube Premium', MonitorPlay, 'video'),
  brand('hbo_max', 'HBO Max', Clapperboard, 'video'),
  brand('paramount_plus', 'Paramount+', Clapperboard, 'video'),
  brand('dazn', 'DAZN', Tv, 'video'),
  brand('sky', 'Sky', Tv, 'video'),
  brand('crunchyroll', 'Crunchyroll', Clapperboard, 'video'),
  { id: 'video_other', icon: MonitorPlay, group: 'video' },

  brand('spotify', 'Spotify', Music, 'music'),
  brand('apple_music', 'Apple Music', Music, 'music'),
  brand('youtube_music', 'YouTube Music', Music, 'music'),
  brand('amazon_music', 'Amazon Music', Music, 'music'),
  brand('deezer', 'Deezer', Music, 'music'),
  brand('tidal', 'Tidal', Music, 'music'),
  { id: 'music_other', icon: Headphones, group: 'music' },

  brand('audible', 'Audible', Headphones, 'reading'),
  brand('kindle_unlimited', 'Kindle Unlimited', BookOpen, 'reading'),
  { id: 'news', icon: Newspaper, group: 'reading' },
  { id: 'books', icon: BookOpen, group: 'reading' },

  brand('google_one', 'Google One', Cloud, 'software'),
  brand('icloud', 'iCloud+', Cloud, 'software'),
  brand('dropbox', 'Dropbox', Cloud, 'software'),
  brand('microsoft_365', 'Microsoft 365', AppWindow, 'software'),
  brand('adobe_cc', 'Adobe Creative Cloud', AppWindow, 'software'),
  brand('chatgpt', 'ChatGPT', Sparkles, 'software'),
  brand('claude', 'Claude', Sparkles, 'software'),
  { id: 'cloud_storage', icon: Cloud, group: 'software' },
  { id: 'software', icon: AppWindow, group: 'software' },
  { id: 'ai_assistant', icon: Sparkles, group: 'software' },
  { id: 'vpn', icon: Lock, group: 'software' },
  { id: 'hosting', icon: Globe, group: 'software' },

  brand('xbox_game_pass', 'Xbox Game Pass', Gamepad2, 'gaming'),
  brand('playstation_plus', 'PlayStation Plus', Gamepad2, 'gaming'),
  brand('nintendo_switch_online', 'Nintendo Switch Online', Gamepad2, 'gaming'),
  { id: 'gaming', icon: Gamepad2, group: 'gaming' },

  brand('amazon_prime', 'Amazon Prime', Package, 'more'),
  { id: 'fitness_app', icon: Dumbbell, group: 'more' },
  { id: 'delivery', icon: Truck, group: 'more' },
  { id: 'donation', icon: Heart, group: 'more' },
];

export const TYPES: Record<Category, readonly TypeDef[]> = {
  contract: CONTRACT_TYPES,
  insurance: INSURANCE_TYPES,
  subscription: SUBSCRIPTION_TYPES,
};

const FALLBACK_ICON: Record<Category, LucideIcon> = {
  contract: FileText,
  insurance: Shield,
  subscription: Tag,
};

export function findType(category: Category, id: string): TypeDef | undefined {
  return TYPES[category].find((type) => type.id === id);
}

export function typeIcon(category: Category, id: string): LucideIcon {
  return findType(category, id)?.icon ?? FALLBACK_ICON[category];
}

export const CATEGORY_ICON = FALLBACK_ICON;
