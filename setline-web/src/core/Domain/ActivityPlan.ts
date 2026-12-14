// ActivityPlan.swift — cardio or stretching put on a day ahead of time:
// once, on one date, or every week on that weekday. Kept with the account
// (`iosActivityPlans`), next to the workout a date holds and never in its
// place: "Change this day" still decides the session, this only adds to it.
//
// A plan is done on a date once something of its kind is logged that day, so
// logging an incline walk from the card ticks off the planned one.
import { DayActivity, type DayActivity_Kind, type DayActivity_Machine, Machine } from "./DayActivity";

export interface ActivityPlan {
  id: string;
  /** The date it was put on, `yyyy-MM-dd`; a weekly plan starts here. */
  date: string;
  /** Every week on the weekday of `date`. */
  weekly: boolean;
  /** The dates a weekly plan leaves out, `yyyy-MM-dd`. */
  skips?: string[];
  /** Cardio or stretching; a warm-up comes with the workout itself. */
  kind: DayActivity_Kind;
  machine?: DayActivity_Machine;
  minutes: number;
  incline?: number;
  speed?: number;
  level?: number;
  zone?: number;
  link?: string;
  /** Seconds since 1970, which orders a day's plans. */
  createdAt: number;
}

/** One plan on one date, and what was logged for it, if anything. */
export interface ActivityPlan_OnDay {
  plan: ActivityPlan;
  done: DayActivity | undefined;
}

/**
 * What a date holds besides lifting: the cardio and stretching logged on it and, from today on, what is still
 * planned. A warm-up belongs to its workout, so it doesn't count. On a day without a workout this is what the day
 * is: a cardio day, a stretching day.
 */
export interface ActivityPlan_DayExtras {
  logged: DayActivity[];
  open: ActivityPlan[];
}

export const DayExtras = {
  /** Cardio when there is any, else stretching. */
  kind(extras: ActivityPlan_DayExtras): DayActivity_Kind | undefined {
    const kinds = [...extras.logged.map((a) => a.kind), ...extras.open.map((p) => p.kind)];
    if (kinds.includes("cardio")) return "cardio";
    if (kinds.includes("stretch")) return "stretch";
    return undefined;
  },

  /** Something was done and nothing is left to do. */
  isDone(extras: ActivityPlan_DayExtras): boolean {
    return extras.logged.length > 0 && extras.open.length === 0;
  },

  isEmpty(extras: ActivityPlan_DayExtras): boolean {
    return extras.logged.length === 0 && extras.open.length === 0;
  },

  /** What the day is named for: its first activity of the day's kind, done before planned. */
  figure(extras: ActivityPlan_DayExtras): DayActivity | undefined {
    const kind = DayExtras.kind(extras);
    if (kind === undefined) return undefined;
    const logged = extras.logged.find((a) => a.kind === kind);
    if (logged) return logged;
    const plan = extras.open.find((p) => p.kind === kind);
    return plan && ActivityPlan.activity(plan, plan.date);
  },

  /** "Incline walk 30 min", "Stretching 15 min": done first, then planned. */
  parts(extras: ActivityPlan_DayExtras): string[] {
    return [
      ...extras.logged.map((a) => `${DayActivity.title(a)} ${a.minutes} min`),
      ...extras.open.map((p) => `${ActivityPlan.title(p)} ${p.minutes} min`),
    ];
  },

  /** "Cardio", "Stretching": the day's name when it holds no workout. */
  title(extras: ActivityPlan_DayExtras): string | undefined {
    switch (DayExtras.kind(extras)) {
      case "cardio":
        return "Cardio";
      case "stretch":
        return "Stretching";
      default:
        return undefined;
    }
  },
};

const KINDS: readonly DayActivity_Kind[] = ["cardio", "stretch", "warmup"];

/** The weekday of a `yyyy-MM-dd` date, the same in every time zone. */
function weekday(key: string): number | undefined {
  const parts = key.split("-").map(Number);
  if (parts.length !== 3 || parts.some((p) => !Number.isFinite(p))) return undefined;
  return new Date(Date.UTC(parts[0], parts[1] - 1, parts[2])).getUTCDay();
}

export const ActivityPlan = {
  make(a: Omit<ActivityPlan, "id" | "createdAt"> & { id?: string; createdAt?: Date }): ActivityPlan {
    const plan: ActivityPlan = {
      id: a.id ?? crypto.randomUUID().toUpperCase(),
      date: a.date,
      weekly: a.weekly,
      kind: a.kind,
      minutes: a.minutes,
      createdAt: (a.createdAt ?? new Date()).getTime() / 1000,
    };
    if (a.skips !== undefined) plan.skips = a.skips;
    if (a.machine !== undefined) plan.machine = a.machine;
    if (a.incline !== undefined) plan.incline = a.incline;
    if (a.speed !== undefined) plan.speed = a.speed;
    if (a.level !== undefined) plan.level = a.level;
    if (a.zone !== undefined) plan.zone = a.zone;
    if (a.link !== undefined) plan.link = a.link;
    return plan;
  },

  /**
   * Whether it is on this date: its own date, or for a weekly plan the same weekday from its first date on, unless
   * that date is skipped.
   */
  applies(plan: ActivityPlan, dateKey: string): boolean {
    if ((plan.skips ?? []).includes(dateKey)) return false;
    if (dateKey === plan.date) return true;
    if (!plan.weekly || dateKey <= plan.date) return false;
    const start = weekday(plan.date);
    return start !== undefined && start === weekday(dateKey);
  },

  /** What it would log as on this date: the settings to start from. */
  activity(plan: ActivityPlan, dateKey: string): DayActivity {
    return DayActivity.make({
      date: dateKey,
      kind: plan.kind,
      machine: plan.machine,
      minutes: plan.minutes,
      incline: plan.incline,
      speed: plan.speed,
      level: plan.level,
      zone: plan.zone,
      link: plan.link,
      planID: plan.id,
    });
  },

  title(plan: ActivityPlan): string {
    return DayActivity.title(ActivityPlan.activity(plan, plan.date));
  },

  summary(plan: ActivityPlan): string {
    return DayActivity.summary(ActivityPlan.activity(plan, plan.date));
  },

  /** The same plan without this one date. */
  skipping(plan: ActivityPlan, dateKey: string): ActivityPlan {
    return { ...plan, skips: [...new Set([...(plan.skips ?? []), dateKey])].sort() };
  },

  /**
   * The date's plans in the order they were made, each matched to what was logged that day: first what was started
   * from the plan itself, then anything else of the same kind (and machine, for cardio). One logged activity ticks
   * off one plan at most.
   */
  onDay(dateKey: string, plans: ActivityPlan[], activities: DayActivity[]): ActivityPlan_OnDay[] {
    const todays = plans.filter((p) => ActivityPlan.applies(p, dateKey)).sort((a, b) => a.createdAt - b.createdAt);
    const logged = DayActivity.on(activities, dateKey);
    const done = new Map<string, DayActivity>();
    for (const plan of todays) {
      const index = logged.findIndex((a) => a.planID === plan.id);
      if (index !== -1) done.set(plan.id, logged.splice(index, 1)[0]);
    }
    for (const plan of todays) {
      if (done.has(plan.id)) continue;
      const index = logged.findIndex((a) => a.planID === undefined && matches(plan, a));
      if (index !== -1) done.set(plan.id, logged.splice(index, 1)[0]);
    }
    return todays.map((plan) => ({ plan, done: done.get(plan.id) }));
  },

  /** A date's extras. Plans count from today on; a day gone by keeps only what was logged on it. */
  extras(dateKey: string, today: string, plans: ActivityPlan[], activities: DayActivity[]): ActivityPlan_DayExtras {
    const logged = DayActivity.on(activities, dateKey).filter((a) => a.kind !== "warmup");
    const open =
      dateKey < today
        ? []
        : ActivityPlan.onDay(dateKey, plans, activities)
            .filter((d) => d.done === undefined)
            .map((d) => d.plan);
    return { logged, open };
  },

  /** What storage gave back, kept only when it is a plan. */
  decode(raw: unknown): ActivityPlan | undefined {
    if (typeof raw !== "object" || raw === null) return undefined;
    const o = raw as Record<string, unknown>;
    const number = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : undefined);
    if (typeof o.id !== "string" || typeof o.date !== "string" || typeof o.weekly !== "boolean") return undefined;
    if (!KINDS.includes(o.kind as DayActivity_Kind)) return undefined;
    const minutes = number(o.minutes);
    const createdAt = number(o.createdAt);
    if (minutes === undefined || createdAt === undefined) return undefined;
    const plan: ActivityPlan = { id: o.id, date: o.date, weekly: o.weekly, kind: o.kind as DayActivity_Kind, minutes, createdAt };
    if (Array.isArray(o.skips)) plan.skips = o.skips.filter((s): s is string => typeof s === "string");
    if (Machine.all.includes(o.machine as DayActivity_Machine)) plan.machine = o.machine as DayActivity_Machine;
    const incline = number(o.incline);
    if (incline !== undefined) plan.incline = incline;
    const speed = number(o.speed);
    if (speed !== undefined) plan.speed = speed;
    const level = number(o.level);
    if (level !== undefined) plan.level = level;
    const zone = number(o.zone);
    if (zone !== undefined) plan.zone = zone;
    if (typeof o.link === "string") plan.link = o.link;
    return plan;
  },
};

function matches(plan: ActivityPlan, activity: DayActivity): boolean {
  if (activity.kind !== plan.kind) return false;
  return plan.kind !== "cardio" || plan.machine === undefined || activity.machine === plan.machine;
}
