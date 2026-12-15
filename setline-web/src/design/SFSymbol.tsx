// SF Symbols can't ship on the web (Apple's licence), so each symbol the iOS
// app names is drawn with its closest Lucide icon at the same size and weight.
import type { CSSProperties } from "react";
import { SL } from "./tokens";
import {
  Activity, ArrowDown, Bike, ArrowUp, ArrowUpRight, BadgeCheck, Bell, BellRing, Camera, ChartColumn, ChartScatter, Check,
  ChevronDown, ChevronLeft, ChevronRight, ChevronUp, ChevronsUpDown, CircleCheck, CircleEqual, CirclePlus, CircleUser, CircleX,
  CloudUpload, CornerDownRight, Maximize2, Minimize2, History, Dumbbell, Ellipsis, Eye, EyeOff, Flame, Footprints, Gauge, Globe, Grid2x2, Hand,
  HeartPulse, House, Image, Images, Info, ListMusic, Lock, LocateFixed, MapPin, Medal, MessageCircle,
  MessageSquareWarning, Minus, Moon, Mountain, Music, Music2, Pause, Pencil, PersonStanding, Play, Plus, QrCode, Rabbit,
  Redo2, RefreshCw, RotateCcw, RotateCw, Scale, ScanBarcode, ScanFace, ScanLine, Search, Server, Share, Shield,
  ShieldCheck, SlidersHorizontal, Sparkles, SquareDashed, Star, StarOff, Sunrise, SwitchCamera, TextCursorInput,
  Thermometer, Timer, Trash2, Trees, Triangle, Trophy, Users, Volume2, WifiOff, X, Layers, Fingerprint, Hash,
  Settings, Utensils, Circle, Calendar, CalendarCheck, ArrowLeftRight, SkipForward, Bandage, Briefcase, Plane, Hourglass, Target, Send, MessagesSquare, ImagePlus, Sun, Carrot, CircleAlert, SquarePen, FileText,
  type LucideIcon,
} from "lucide-react";

const MAP: Record<string, LucideIcon> = {
  "arrow.clockwise": RotateCw,
  "arrow.counterclockwise": RotateCcw,
  "arrow.down": ArrowDown,
  "arrow.up": ArrowUp,
  "arrow.up.right": ArrowUpRight,
  "arrow.triangle.2.circlepath": RefreshCw,
  "arrow.triangle.2.circlepath.camera": SwitchCamera,
  "arrow.turn.down.right": CornerDownRight,
  "arrow.uturn.forward": Redo2,
  "barcode.viewfinder": ScanBarcode,
  "bell.badge.fill": BellRing,
  "bell.fill": Bell,
  "bolt.heart.fill": HeartPulse,
  "bubble.left": MessageCircle,
  "bubble.left.and.bubble.right.fill": MessagesSquare,
  "paperplane.fill": Send,
  "photo.badge.plus": ImagePlus,
  "target": Target,
  "camera.badge.ellipsis": Camera,
  "camera.fill": Camera,
  camera: Camera,
  circle: Circle,
  hourglass: Hourglass,
  calendar: Calendar,
  "calendar.badge.checkmark": CalendarCheck,
  "arrow.left.arrow.right": ArrowLeftRight,
  "forward.end": SkipForward,
  bandage: Bandage,
  "bandage.fill": Bandage,
  briefcase: Briefcase,
  "briefcase.fill": Briefcase,
  airplane: Plane,
  "camera.viewfinder": ScanLine,
  "character.cursor.ibeam": TextCursorInput,
  "chart.bar.fill": ChartColumn,
  "chart.dots.scatter": ChartScatter,
  checkmark: Check,
  "checkmark.circle.fill": CircleCheck,
  "equal.circle.fill": CircleEqual,
  "checkmark.seal.fill": BadgeCheck,
  "checkmark.shield.fill": ShieldCheck,
  "chevron.down": ChevronDown,
  "chevron.left": ChevronLeft,
  "chevron.right": ChevronRight,
  "chevron.up": ChevronUp,
  "chevron.up.chevron.down": ChevronsUpDown,
  "circle.grid.2x1": Grid2x2,
  "dumbbell.fill": Dumbbell,
  ellipsis: Ellipsis,
  "exclamationmark.bubble": MessageSquareWarning,
  "exclamationmark.triangle.fill": Triangle,
  "eye.fill": Eye,
  "eye.slash": EyeOff,
  faceid: ScanFace,
  touchid: Fingerprint,
  opticid: Eye,
  "figure.core.training": PersonStanding,
  "figure.cross.training": Activity,
  "figure.rower": Activity,
  "figure.step.training": Footprints,
  "figure.strengthtraining.functional": Dumbbell,
  "figure.strengthtraining.traditional": Dumbbell,
  "figure.walk": Footprints,
  "figure.run": Activity,
  "figure.indoor.cycle": Bike,
  "figure.stair.stepper": Mountain,
  "figure.elliptical": Activity,
  "figure.cooldown": PersonStanding,
  flame: Flame,
  "flame.fill": Flame,
  "fork.knife": Utensils,
  gearshape: Settings,
  "gauge.with.dots.needle.33percent": Gauge,
  globe: Globe,
  "hand.raised.fill": Hand,
  "hare.fill": Rabbit,
  "house.fill": House,
  "icloud.and.arrow.up": CloudUpload,
  "info.circle": Info,
  "location.fill": LocateFixed,
  "lock.fill": Lock,
  "lock.shield": Shield,
  "lock.shield.fill": Shield,
  magnifyingglass: Search,
  "mappin.and.ellipse": MapPin,
  "mappin.circle.fill": MapPin,
  "medal.fill": Medal,
  minus: Minus,
  "moon.zzz.fill": Moon,
  "mountain.2.fill": Mountain,
  "music.apple": Music2,
  "music.note": Music,
  "music.note.list": ListMusic,
  number: Hash,
  "pause.fill": Pause,
  pencil: Pencil,
  "person.2.fill": Users,
  "person.crop.circle": CircleUser,
  photo: Image,
  "photo.on.rectangle": Images,
  "play.fill": Play,
  "arrow.up.left.and.arrow.down.right": Maximize2,
  "clock.arrow.circlepath": History,
  "arrow.down.right.and.arrow.up.left": Minimize2,
  plus: Plus,
  "plus.circle": CirclePlus,
  "plus.circle.fill": CirclePlus,
  qrcode: QrCode,
  "questionmark.square.dashed": SquareDashed,
  scalemass: Scale,
  "scalemass.fill": Scale,
  scope: LocateFixed,
  "server.rack": Server,
  "slider.horizontal.3": SlidersHorizontal,
  sparkles: Sparkles,
  "speaker.wave.2.fill": Volume2,
  "square.and.arrow.up": Share,
  "square.stack.3d.up": Layers,
  "square.stack.3d.up.fill": Layers,
  star: Star,
  "star.fill": Star,
  "star.slash": StarOff,
  "sun.horizon.fill": Sunrise,
  "thermometer.medium": Thermometer,
  timer: Timer,
  trash: Trash2,
  "trash.fill": Trash2,
  "tree.fill": Trees,
  "triangle.fill": Triangle,
  "trophy.fill": Trophy,
  "wifi.exclamationmark": WifiOff,
  "wifi.slash": WifiOff,
  xmark: X,
  "xmark.circle.fill": CircleX,
  "carrot.fill": Carrot,
  "exclamationmark.circle.fill": CircleAlert,
  "moon.fill": Moon,
  "sun.max.fill": Sun,
  "sunrise.fill": Sunrise,
  "square.and.pencil": SquarePen,
  "doc.text": FileText,
};

/** Filled circles with a mark inside, which SF cuts out of the fill. */
const KNOCKOUT = new Set(["checkmark.circle.fill", "equal.circle.fill", "exclamationmark.circle.fill", "plus.circle.fill", "xmark.circle.fill"]);

const STROKE: Record<number, number> = { 400: 1.75, 500: 2, 600: 2.25, 700: 2.5 };

/** `Image(systemName:)` with `.font(.system(size:weight:))`. */
export function SFSymbol(p: { name: string; size?: number; weight?: 400 | 500 | 600 | 700; color?: string; style?: CSSProperties }) {
  const Icon = MAP[p.name] ?? SquareDashed;
  const filled = p.name.endsWith(".fill") && !["dumbbell.fill", "person.2.fill", "lock.shield.fill"].includes(p.name);
  const size = (p.size ?? 17) * 1.15;
  if (filled && KNOCKOUT.has(p.name)) {
    // SF draws the mark inside a filled circle as a cut-out; filling the
    // Lucide icon would cover it, so the mark is drawn again on top in the
    // ground colour, without its circle.
    const stroke = STROKE[p.weight ?? 400];
    const color = p.color ?? "currentColor";
    return (
      <span aria-hidden style={{ position: "relative", display: "block", width: size, height: size, flexShrink: 0, ...p.style }}>
        <Icon size={size} strokeWidth={stroke} color={color} fill={color} style={{ display: "block" }} />
        <Icon className="sl-sf-knockout" size={size} strokeWidth={stroke} color={SL.Surface.ground} fill="none" style={{ position: "absolute", inset: 0, display: "block" }} />
      </span>
    );
  }
  return (
    <Icon
      aria-hidden
      size={size}
      strokeWidth={STROKE[p.weight ?? 400]}
      color={p.color ?? "currentColor"}
      fill={filled ? (p.color ?? "currentColor") : "none"}
      style={{ flexShrink: 0, display: "block", ...p.style }}
    />
  );
}
