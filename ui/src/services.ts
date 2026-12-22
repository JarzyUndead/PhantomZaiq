import {
  AtSign,
  BookOpen,
  Camera,
  Cloud,
  Crown,
  Crosshair,
  Feather,
  Figma,
  Gamepad,
  Gamepad2,
  Github,
  Globe,
  Hash,
  Headphones,
  Joystick,
  MessageCircle,
  MessageSquare,
  MessagesSquare,
  MonitorPlay,
  Music2,
  Network,
  NotebookText,
  Palette,
  Pin,
  Play,
  Radio,
  Search,
  Send,
  ShieldCheck,
  Snowflake,
  Star,
  Store,
  Swords,
  Tv,
  type LucideIcon,
} from "lucide-react";
import type { ServiceTarget } from "./api";

/** Описание категории сервисов для плиток и переключателей. */
export interface ServiceCategoryVisual {
  id: string;
  label: string;
  description: string;
  icon: LucideIcon;
}

export const SERVICE_CATEGORIES: readonly ServiceCategoryVisual[] = [
  { id: "discord", label: "Discord", description: "Чат, голос и медиа-серверы", icon: Gamepad2 },
  { id: "youtube", label: "YouTube", description: "Видео, Shorts и превью", icon: Play },
  { id: "google", label: "Google", description: "Поиск и статика", icon: Search },
  { id: "cloudflare", label: "Cloudflare", description: "Сайт и CDN", icon: Cloud },
  { id: "public dns (ping-only)", label: "DNS", description: "Публичные DNS-серверы (ping)", icon: Radio },
  { id: "instagram", label: "Instagram", description: "Лента, API, CDN и капча", icon: Camera },
  { id: "telegram", label: "Telegram", description: "Веб-версия и статика", icon: Send },
  { id: "threads", label: "Threads", description: "Веб-версия и CDN", icon: AtSign },
  { id: "x", label: "X", description: "Веб-версия, API и CDN", icon: Hash },
  { id: "tiktok", label: "TikTok", description: "Веб-версия, API и CDN", icon: Music2 },
  { id: "steam", label: "Steam", description: "Магазин, сообщество и CDN", icon: Joystick },
  { id: "twitch", label: "Twitch", description: "Стримы, плеер и CDN", icon: Tv },
  { id: "epic", label: "Epic Games", description: "Магазин, Fortnite и Unreal Engine", icon: Gamepad },
  { id: "riot", label: "Riot Games", description: "Сайт Riot и лаунчер", icon: Swords },
  { id: "leagueoflegends", label: "League of Legends", description: "Сайт и CDN игры", icon: Crown },
  { id: "valorant", label: "Valorant", description: "Сайт и CDN игры", icon: Crosshair },
  { id: "gog", label: "GOG", description: "Магазин игр GOG", icon: Store },
  { id: "blizzard", label: "Battle.net", description: "Battle.net и Blizzard", icon: Snowflake },
  { id: "ea", label: "EA App", description: "EA App / Origin", icon: Gamepad2 },
  { id: "ubisoft", label: "Ubisoft Connect", description: "Ubisoft Connect и CDN", icon: MonitorPlay },
  { id: "rockstar", label: "Rockstar Games", description: "Rockstar Games и Social Club", icon: Star },
  { id: "whatsapp", label: "WhatsApp", description: "WhatsApp Web", icon: MessageCircle },
  { id: "signal", label: "Signal", description: "Signal Messenger", icon: ShieldCheck },
  { id: "element", label: "Element", description: "Element / Matrix-клиент", icon: MessagesSquare },
  { id: "matrix", label: "Matrix", description: "Matrix.org и matrix.to", icon: Network },
  { id: "reddit", label: "Reddit", description: "Reddit и media CDN", icon: MessageSquare },
  { id: "bluesky", label: "Bluesky", description: "Bluesky и AT Protocol", icon: Feather },
  { id: "pinterest", label: "Pinterest", description: "Pinterest и Pinimg CDN", icon: Pin },
  { id: "tumblr", label: "Tumblr", description: "Tumblr и CDN", icon: BookOpen },
  { id: "soundcloud", label: "SoundCloud", description: "SoundCloud и аудио-CDN", icon: Headphones },
  { id: "github", label: "GitHub", description: "GitHub, API и CDN", icon: Github },
  { id: "notion", label: "Notion", description: "Notion, сайты и CDN", icon: NotebookText },
  { id: "figma", label: "Figma", description: "Figma и CDN", icon: Figma },
  { id: "canva", label: "Canva", description: "Canva и статика", icon: Palette },
];

const VISUALS_BY_ID = new Map<string, ServiceCategoryVisual>(
  SERVICE_CATEGORIES.map((item) => [item.id, item]),
);

export function serviceVisual(id: string): ServiceCategoryVisual {
  return VISUALS_BY_ID.get(id) ?? { id, label: id, description: "", icon: Globe };
}

/** Категории в порядке targets.json; при отсутствии конфига — полный каталог. */
export function categoriesFromTargets(targets: readonly ServiceTarget[] | null | undefined): ServiceCategoryVisual[] {
  if (!targets || targets.length === 0) return [...SERVICE_CATEGORIES];
  const result: ServiceCategoryVisual[] = [];
  const seen = new Set<string>();
  for (const target of targets) {
    const id=target.category.trim().toLowerCase();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    result.push(serviceVisual(id));
  }
  return result.length > 0 ? result : [...SERVICE_CATEGORIES];
}
