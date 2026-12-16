// NutritionHomeView.swift — Redesign 1c · Voeding, refined.
//
// Status first: the day against its goal ("1,240 / 3,100 kcal", what is left,
// the bar), the three macros in three columns, and the one way to log. Then
// the day's four meals, the quick adds, the last seven days against the goal,
// and last the coaching. Tapping a row opens the item to change any of it; a
// swipe offers to take it off the day; holding it moves it to another meal.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { SL, slFont, slListCard, slNumerals } from "../../design/tokens";
import {
  ConfirmationDialog, HStack, Pressable, ScrollView, Sheet, Spacer, Text, VStack, useAppStorage, useScenePhase,
} from "../../design/swiftui";
import { SFSymbol } from "../../design/SFSymbol";
import { SLPrimaryButton, SLMotion, colorOpacity, spring } from "../../design/SetlineTokens";
import { useReduceMotion } from "../../design/support";
import { slFixed, slLineHeight } from "../../design/SLDynamicType";
import { SLSound } from "../../design/SLSound";
import { SLChip } from "../../design/components/SLChip";
import { SLGlyph } from "../../design/components/SLGlyph";
import { SLHairline, slBody, slLead, slMeta } from "../../design/components/SLText";
import {
  SLAdaptiveRow, SLBar, SLDateText, SLHeaderButton, SLTabHeader, SLTabHeaderPinned, slUnbroken,
} from "../../design/components/SLPieces";
import { SLPress } from "../../design/components/SLPress";
import { SLUndoToast } from "../../design/components/SLUndoToast";
import { useApp } from "../../data/AppState";
import { NumberDisplay } from "../../core/Engine/NumberDisplay";
import { Schedule } from "../../core/Engine/Schedule";
import { FoodIdea, FoodIdeas } from "../../core/Nutrition/FoodIdeas";
import { FavoriteFood } from "../../core/Nutrition/FoodLookup";
import { FoodMemory } from "../../core/Nutrition/FoodMemory";
import { MealIdeas, MealIdeas_Kind, type MealIdeas_Idea, type MealIdeas_Suggestion } from "../../core/Nutrition/MealIdeas";
import { Recipe } from "../../core/Nutrition/Recipes";
import { Macro, Meal, MealSection, NutritionDay, NutritionEntry } from "../../core/Nutrition/NutritionDay";
import { NutritionHistory, NutritionHistory_Day, NutritionHistory_KcalFit } from "../../core/Nutrition/NutritionHistory";
import { MacroWeek, MacroWeek_Row, MonthReport, MonthReport_Point, type MacroAverages } from "../../core/Nutrition/NutritionReport";
import { GoalCheck, MealWindow, WeightGoal } from "../../core/Progress/WeightGoal";
import { BodyProgress } from "../../core/Progress/BodyProgress";
import { addDays, addMonths, daysBetween, formatEnUS } from "../../core/Support/calendar";
import { deepEqual, rounded, uuid } from "../../core/Support/swift";
import { GoalCheckCard, GoalPreference, NutritionReminders } from "../Progress/GoalViews";
import { TargetsSheet } from "../Account/TargetsSheet";
import { AddFoodSheet } from "./AddFoodSheet";
import { FoodEntrySheet } from "./FoodEntrySheet";
import { FoodHistorySheet } from "./FoodHistorySheet";
import { MonthReportExt, MonthReportSheet } from "./MonthReportSheet";
import { BodyProfilePreference, NutritionPlan, NutritionPlanCard, NutritionPlanSheet } from "./PlanViews";
import { savedMealFromRecipe } from "./MealBuilder";
import { RecipePhoto, RecipeSheet } from "./RecipeViews";

/** `NutritionHomeView.Sheet` — one sheet at a time. */
export type NutritionHomeView_Sheet =
  | { kind: "add"; value: Meal }
  | { kind: "edit"; value: NutritionEntry }
  | { kind: "targets" }
  | { kind: "plan" }
  | { kind: "history" }
  /** A month's summary for a dietitian, by its first day. */
  | { kind: "monthReport"; value: Date }
  /** A meal idea, at the servings and for the meal it was offered for. */
  | { kind: "recipe"; value: Recipe; servings: number; meal: Meal };

const sheetID = (s: NutritionHomeView_Sheet | undefined): string | undefined => {
  if (!s) return undefined;
  switch (s.kind) {
    case "add":
      return `add-${s.value}`;
    case "edit":
      return `edit-${s.value.id}`;
    case "targets":
      return "targets";
    case "plan":
      return "plan";
    case "history":
      return "history";
    case "monthReport":
      return `month-${s.value.getTime() / 1000}`;
    case "recipe":
      return `recipe-${s.value.id}`;
  }
};

interface Toast {
  id: string;
  message: string;
  undo?: () => void;
}

/**
 * Where the day on screen stands against its kcal goal. Within 100 kcal of it,
 * either way, is on it — the week card reads it the same way. A gap only turns
 * amber once it is also more than a tenth of the goal: a normal day's swing is
 * not a warning. Today is still being eaten, so it is never short.
 */
type DayFit =
  | { kind: "noGoal" }
  | { kind: "open" }
  | { kind: "reached" }
  | { kind: "partial" }
  | { kind: "over"; meaningful: boolean }
  | { kind: "short"; meaningful: boolean };

/** Where a macro stands, in words and colour. */
interface MacroStatus {
  text?: string;
  ink: string;
  bar: string;
  met: boolean;
}

/** One food a tap logs, with what it is and what it brings. */
interface QuickAdd {
  id: string;
  name: string;
  portion?: string;
  calories: number;
  protein: number;
  isFavorite: boolean;
  /** The entry for this moment, on the day on screen, at this meal. */
  entry: (moment: Date, meal: Meal) => NutritionEntry;
}

/** One day of the week card; `key` undefined is today. */
interface WeekDay {
  key: string | undefined;
  date: Date;
  summary: NutritionDay;
  fit: NutritionHistory_KcalFit;
}

const swipeReveal = 112;
/** 48 in the design; it has to grow with the text or "12:45" is cut. */
const timeWidth = 48;

/** "12:45" — the hour it was logged, as the clock had it. */
function clock(date: Date): string {
  return formatEnUS(date, "HH:mm");
}

const foodID = (moment: Date) => `food-${Math.trunc(moment.getTime())}`;

/** How far back the week card pages: five weeks. */
const daysBack = 35;
/** Pages of seven days back, as far as the history reaches. */
const weekPages = 5;
/** Into a month this many days, the month card opens on the month before. */
const lastMonthDays = 7;
/** How far back the month card goes: a year. */
const monthPages = 12;
const chartHeight = 64;
const chartLabel = 14;

/** How many meal ideas show before "Show more". */
const IDEAS_FIRST = 3;

/**
 * Redesign 1c · Voeding. Amber appears once, and only when the account's own
 * log earns it: two or more whole days in a row under the protein target.
 */
export function NutritionHomeView({ onAccount = () => {} }: { /** The avatar's way to Account, as on Training. */ onAccount?: () => void }) {
  const app = useApp();
  const display = app.display;
  const whole = (v: number) => NumberDisplay.whole(display, v);
  const kcal = (v: number) => NumberDisplay.kcal(display, v);
  /** The protein goal's moment has played for this date. */
  const [proteinCelebrated, setProteinCelebrated] = useAppStorage("setline.nutrition.proteinCelebrated", "");
  const [proteinPops, setProteinPops] = useState(0);
  /** The quick add just tapped, shown as added for a moment. */
  const [addedIdea, setAddedIdea] = useState<string | undefined>(undefined);
  const addedRef = useRef<string | undefined>(undefined);
  addedRef.current = addedIdea;
  const reduceMotion = useReduceMotion();
  /** The kind of meal idea asked for, kept between visits. */
  const [ideaKindRaw, setIdeaKindRaw] = useAppStorage<string>("setline.mealIdeas.kind", "best");
  /** Whether the ideas card shows all it has, or the first three. */
  const [moreIdeas, setMoreIdeas] = useState(false);
  const ideaKindsRef = useRef<HTMLDivElement>(null);
  const scenePhase = useScenePhase();

  /**
   * The clock this screen is reading. Held rather than asked for on every
   * line, so the date, the meal the sheet opens on and what a tap logs are
   * one moment; read again whenever the screen is come back to.
   */
  const [now, setNow] = useState(() => new Date());

  const [sheet, setSheet] = useState<NutritionHomeView_Sheet | undefined>(undefined);
  /** The sheet on screen, kept through its exit so it does not empty as it slides away. */
  const lastSheet = useRef<NutritionHomeView_Sheet | undefined>(undefined);
  if (sheet) lastSheet.current = sheet;
  const [toast, setToast] = useState<Toast | undefined>(undefined);
  /** The row whose delete is showing, by entry id. One at a time. */
  const [swiped, setSwiped] = useState<string | undefined>(undefined);
  /** The meals opened to their items. Every meal starts folded to one line of what was eaten, so the screen doesn't grow with each add. */
  const [openMeals, setOpenMeals] = useState<ReadonlySet<Meal>>(() => new Set());
  /** The day on screen, by date key; nil is today. */
  const [diaryDay, setDiaryDay] = useState<string | undefined>(undefined);
  const [mealReminders, setMealReminders] = useAppStorage<boolean>(NutritionReminders.mealsKey, false);
  /** The offer to switch reminders on, once answered, isn't made again. */
  const [remindersOffered, setRemindersOffered] = useAppStorage<boolean>("setline.reminders.offered", false);
  const [remindersDenied, setRemindersDenied] = useState(false);
  /** A held row's menu (`.contextMenu`). */
  const [menuEntry, setMenuEntry] = useState<NutritionEntry | undefined>(undefined);
  /** Which seven days the week card shows: 0 is the last seven, 1 the seven before, … */
  const [weekPage, setWeekPage] = useState(0);
  /**
   * The month the month card shows, in months back: 0 is this one. Nil
   * follows the calendar: in a month's first week, the month just over,
   * which is the one worth reading then.
   */
  const [monthPage, setMonthPage] = useState<number | undefined>(undefined);
  /** The page's scroller, so a day picked in the week opens at the top. */
  const scrollRef = useRef<HTMLDivElement>(null);

  const day: NutritionDay = app.nutrition({ on: now });
  const sections = NutritionDay.sections(day);
  /** Five weeks back, for the week card, and a week further, so its oldest week has seven days before it to be compared with. */
  const history: NutritionHistory = app.nutritionHistory({ days: daysBack + 7, before: now });
  const isToday = diaryDay === undefined;
  /** The picked earlier day, when one is picked. */
  const shownPast: NutritionHistory_Day | undefined = (() => {
    if (diaryDay === undefined) return undefined;
    const inStrip = history.days.find((d) => NutritionHistory_Day.id(d) === diaryDay);
    if (inStrip) return inStrip;
    // A day further back than the strip, opened from History.
    const date = Schedule.date({ fromKey: diaryDay });
    return date ? app.nutritionHistory({ days: 1, before: addDays(date, 1) }).days[0] : undefined;
  })();
  /** The day on screen: today, or the one picked in the strip. */
  const shown: NutritionDay = shownPast?.summary ?? day;
  /** The day as a date: now for today, the start of a picked day. */
  const selectedDate: Date = shownPast?.date ?? now;
  /** Where something added lands: the moment the sheet opened today, or the picked day. */
  const addDate: Date = isToday ? now : selectedDate;

  // .onAppear / scenePhase active: read the clock again.
  useEffect(() => {
    if (scenePhase === "active") setNow(new Date());
  }, [scenePhase]);

  // A tap anywhere else puts a revealed row back.
  const currentSheetID = sheetID(sheet);
  useEffect(() => {
    setSwiped(undefined);
  }, [currentSheetID]);

  // The undo leaves after the design system's window.
  useEffect(() => {
    if (!toast) return;
    const id = toast.id;
    const t = setTimeout(() => setToast((current) => (current?.id === id ? undefined : current)), SL.Metric.undoWindow * 1000);
    return () => clearTimeout(t);
  }, [toast?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // MARK: - Writing one entry

  const show = (message: string, undo: (() => void) | undefined) => {
    setToast({
      id: uuid(),
      message,
      undo: undo
        ? () => {
            undo();
            setToast(undefined);
          }
        : undefined,
    });
  };

  const mealName = (entry: NutritionEntry): string => {
    const meal = Meal.fromRawValue(entry.meal);
    return meal ? Meal.label(meal) : "Snacks";
  };

  /**
   * An item added to an earlier day says it was eaten at its meal's usual
   * time there, not at the hour it was typed in.
   */
  const stamped = (entry: NutritionEntry): NutritionEntry => {
    if (entry.date === Schedule.dateKey(new Date()) || entry.date !== Schedule.dateKey(selectedDate)) return entry;
    const meal = Meal.fromRawValue(entry.meal) ?? Meal.snack;
    return { ...entry, loggedAt: Meal.moment(meal, { on: selectedDate }) };
  };

  const add = (given: NutritionEntry) => {
    const entry = stamped(given);
    void app.log({ food: entry });
    SLSound.play("pop");
    navigator.vibrate?.(10);
    show(`${entry.name} added to ${mealName(entry).toLowerCase()}`, () => {
      void app.removeFood({ id: entry.id });
    });
  };

  /** A meal scan's items, or yesterday's meal, in one go, with one undo for all of them. */
  const addAll = (given: NutritionEntry[], meal?: string) => {
    const entries = given.map(stamped);
    if (entries.length === 0) return;
    void (async () => {
      for (const entry of entries) await app.log({ food: entry });
    })();
    SLSound.play("pop");
    navigator.vibrate?.(10);
    const place = meal === undefined ? "" : ` to ${meal.toLowerCase()}`;
    show(entries.length === 1 ? `${entries[0].name} added${place}` : `${entries.length} foods added${place}`, () => {
      void (async () => {
        for (const entry of entries) await app.removeFood({ id: entry.id });
      })();
    });
  };

  const save = (changed: NutritionEntry, previous: NutritionEntry) => {
    if (deepEqual(changed, previous)) return;
    void app.log({ food: changed });
    show(`${changed.name} updated`, () => {
      void app.log({ food: previous });
    });
  };

  /** The same item under another meal: nothing is deleted or typed again. */
  const move = (entry: NutritionEntry, meal: Meal) => {
    const moved: NutritionEntry = { ...entry, meal };
    void app.log({ food: moved });
    show(`${entry.name} moved to ${MealSection.title({ of: meal }).toLowerCase()}`, () => {
      void app.log({ food: entry });
    });
  };

  const del = (entry: NutritionEntry) => {
    setSwiped(undefined);
    void app.removeFood({ id: entry.id });
    show(`${entry.name} deleted`, () => {
      void app.log({ food: entry });
    });
  };

  // MARK: - What is left

  /** Over the target there is nothing left to eat: the card says by how much it was passed. */
  const over: number = (() => {
    const target = shown.targets?.calories;
    if (!NutritionDay.hasTarget(shown) || target === undefined) return 0;
    return Math.max(0, shown.calories - target);
  })();

  const dayFit: DayFit = (() => {
    const target = shown.targets?.calories;
    if (!NutritionDay.hasTarget(shown) || target === undefined) return { kind: "noGoal" };
    if (!isToday && shownPast !== undefined && NutritionHistory_Day.isPartial(shownPast)) return { kind: "partial" };
    const fit = NutritionHistory.fit({ calories: shown.calories, target, judgesCompleteness: false });
    switch (fit.kind) {
      case "over": return { kind: "over", meaningful: fit.meaningful };
      case "short": return isToday ? { kind: "open" } : { kind: "short", meaningful: fit.meaningful };
      case "onGoal": return { kind: "reached" };
      default: return { kind: "noGoal" };
    }
  })();

  // MARK: - The day

  const proteinTarget = NutritionDay.target(shown, { for: Macro.protein });
  const proteinEaten = NutritionDay.total(shown, { of: Macro.protein });
  const proteinMet = proteinTarget > 0 && proteinEaten >= proteinTarget;

  // .onChange(of: proteinMet, initial: true)
  useEffect(() => {
    // Only today's goal is celebrated: an old day looked at again has nothing new to cheer.
    const key = Schedule.dateKey(now);
    if (!proteinMet || !isToday || proteinCelebrated === key) return;
    setProteinCelebrated(key);
    setProteinPops((n) => n + 1);
    SLSound.play("chime");
  }, [proteinMet]); // eslint-disable-line react-hooks/exhaustive-deps

  // MARK: - The head

  /** Training's head: the avatar to Account, the tab's name and the date, and one round button — the targets. */
  const header = (
    <SLTabHeader
      title="Nutrition"
      subtitle={SLDateText.long(selectedDate)}
      onAccount={onAccount}
      trailing={<SLHeaderButton glyph="target" label="Daily targets" action={() => setSheet({ kind: "targets" })} />}
    />
  );

  // MARK: - Nudges

  /**
   * The in-app side of the meal reminders: a meal whose reminder time has
   * passed with nothing logged says so here, with the way to log it; and
   * while reminders are off, the app offers them once.
   */
  const logPill = (text: string, onPress: () => void, label?: string) => (
    <SLPress scale={0.94} aria-label={label} onPress={onPress} style={{ flexShrink: 0 }}>
      <span
        style={{
          ...slFont(SL.TypeSize.body, SL.Weight.semibold),
          color: SL.Ink.primary,
          display: "flex",
          alignItems: "center",
          paddingLeft: SL.Space.s4,
          paddingRight: SL.Space.s4,
          minHeight: 36,
          borderRadius: SL.Radius.pill,
          background: SL.Surface.raised2,
        }}
      >
        {text}
      </span>
    </SLPress>
  );

  // Information, not a warning: plain ink, no circle, a plain pill.
  const nudgeCard = { alignSelf: "stretch" as const, paddingTop: SL.Space.s3, paddingBottom: SL.Space.s3, paddingLeft: SL.Space.s4, paddingRight: SL.Space.s4, ...slListCard({ radius: SL.Radius.xl }) };
  const missingMeal = isToday ? MealWindow.missing({ entries: app.nutritionEntries, now }) : undefined;

  /** A meal whose reminder time has passed with nothing logged, above the meals, with the way to log it. */
  const mealNudge = (() => {
    const missing = missingMeal;
    if (missing) {
      return (
        <HStack spacing={SL.Space.s3} style={nudgeCard}>
          <span aria-hidden style={{ width: 22, flexShrink: 0, display: "grid", placeItems: "center" }}>
            <SFSymbol name="bell.badge.fill" size={16} weight={600} color={SL.Ink.secondary} />
          </span>
          <VStack alignment="leading" spacing={1} style={{ flex: "0 1 auto", minWidth: 0 }}>
            <Text {...slBody(SL.Weight.semibold)} color={SL.Ink.primary}>
              {`${missing.label} isn't logged yet`}
            </Text>
            <Text {...slMeta()} color={SL.Ink.secondary}>
              Log it now, or any time later — no meal closes.
            </Text>
          </VStack>
          <Spacer minLength={SL.Space.s2} />
          {logPill("Log", () => {
            setNow(new Date());
            setSheet({ kind: "add", value: missing.meal });
          }, `Log ${missing.label.toLowerCase()}`)}
        </HStack>
      );
    }
    return null;
  })();

  /** While reminders are off, the app offers them once: under the meals, so the meals stay on the first screen. */
  const remindersOffer = (() => {
    if (isToday && !missingMeal && !mealReminders && !remindersOffered) {
      return (
        <HStack alignment="top" spacing={SL.Space.s3} style={nudgeCard}>
          <span aria-hidden style={{ width: 22, flexShrink: 0, display: "grid", placeItems: "center", paddingTop: 2 }}>
            <SFSymbol name="bell.fill" size={15} weight={600} color={SL.Ink.secondary} />
          </span>
          <VStack alignment="leading" spacing={SL.Space.s2} style={{ flex: "0 1 auto", minWidth: 0 }}>
            <VStack alignment="leading" spacing={1}>
              <Text {...slBody(SL.Weight.semibold)} color={SL.Ink.primary}>
                Get a nudge when a meal isn't logged
              </Text>
              <Text {...slMeta()} color={SL.Ink.secondary}>
                {remindersDenied
                  ? "Notifications are off for Setline. Turn them on in Settings › Setline › Notifications."
                  : "Breakfast at 10:30, lunch at 14:30, dinner at 20:30 — only when nothing is logged yet."}
              </Text>
            </VStack>
            <HStack spacing={SL.Space.s2}>
              {logPill(remindersDenied ? "Try again" : "Turn on", () => {
                void (async () => {
                  if (await NutritionReminders.requestPermission()) {
                    setMealReminders(true);
                    setRemindersOffered(true);
                    await NutritionReminders.update(app);
                  } else {
                    setRemindersDenied(true);
                  }
                })();
              })}
              <Pressable
                onPress={() => setRemindersOffered(true)}
                style={{ ...slFont(SL.TypeSize.body, SL.Weight.medium), color: SL.Ink.secondary, minHeight: 36, background: "transparent" }}
              >
                Not now
              </Pressable>
            </HStack>
          </VStack>
          <Spacer minLength={0} />
        </HStack>
      );
    }
    return null;
  })();

  /** Weight, goal and whether the eating fits it: where people look for it. */
  const planCard = (
    <NutritionPlanCard
      plan={NutritionPlan.make(app, GoalPreference.goal, BodyProfilePreference.profile)}
      onOpen={() => setSheet({ kind: "plan" })}
    />
  );

  // MARK: - The hero card

  /** A phone that can buzz says so when food lands; iPhones ignore it. */
  useEffect(() => {
    if (proteinPops > 0) navigator.vibrate?.([12, 60, 12]);
  }, [proteinPops]);

  /** "1,860 kcal left" today; on a day that ended, how it ended: on the goal, over it or short of it. */
  const leftLine = (() => {
    const remaining = NutritionDay.remaining(shown);
    const left = whole(remaining);
    switch (dayFit.kind) {
      case "noGoal": return "Set a daily goal";
      case "over": return `${whole(over)} kcal over`;
      case "short":
      case "partial": return `${left} kcal short`;
      case "open": return `${left} kcal left`;
      case "reached":
        // Within 100 of the goal; the number beside it says by how much.
        return isToday && remaining > 0 ? `${left} kcal left` : "Goal reached";
    }
  })();

  const showsReachedCheck = dayFit.kind === "reached" && !(isToday && NutritionDay.remaining(shown) > 0);

  /** Amber only for a gap worth acting on; plain for a normal swing. */
  const gapInk = (meaningful: boolean) => (meaningful ? SL.Signal.attention : SL.Ink.secondary);

  /**
   * Lime means one thing on this screen besides Log food: you got there. On
   * the way it is plain white; amber only for a gap worth acting on; grey for
   * a normal swing or a partly logged day.
   */
  const leftInk = dayFit.kind === "reached"
    ? SL.Signal.action
    : dayFit.kind === "open" ? SL.Ink.primary
    : dayFit.kind === "over" || dayFit.kind === "short" ? gapInk(dayFit.meaningful) : SL.Ink.secondary;

  const barInk = dayFit.kind === "reached"
    ? SL.Signal.action
    : dayFit.kind === "over" || dayFit.kind === "short" ? gapInk(dayFit.meaningful)
    : dayFit.kind === "partial" ? SL.Ink.secondary : SL.Ink.primary;

  /**
   * Today: the meal the clock suggests — or a snack, once that meal was eaten
   * a while ago. Another day: its first empty meal, since that is most likely
   * what was forgotten. Log food, the quick adds and "See all" all go here;
   * the sheet is one tap from any other meal.
   */
  const heroMeal: Meal = (() => {
    if (isToday) {
      const suggested = Meal.suggested({ at: now, entries: app.nutritionEntries });
      return suggested === Meal.preWorkout ? Meal.snack : suggested;
    }
    return NutritionDay.sections(shown).find((s) => MealSection.isEmpty(s))?.meal ?? Meal.snack;
  })();

  const heroAction = isToday ? "Log food" : `Log food for ${formatEnUS(selectedDate, "EEEE")}`;

  /** Which day the card is about, and the way back to today from another. */
  const heroEyebrow = (
    <HStack spacing={SL.Space.s2} style={{ alignSelf: "stretch", minHeight: 32 }}>
      <Text size={SL.TypeSize.micro} weight={SL.Weight.semibold} tracking={SL.TypeSize.micro * 0.08} color={SL.Ink.secondary} lineLimit={1}>
        {isToday ? "TODAY" : formatEnUS(selectedDate, "EEE d MMM").toUpperCase()}
      </Text>
      {shownPast !== undefined && NutritionHistory_Day.onTarget(shownPast)
        ? flagChip("On target", SL.Signal.action)
        : shownPast !== undefined && NutritionHistory_Day.isPartial(shownPast)
          ? flagChip("Partly logged", SL.Ink.secondary)
          : null}
      <Spacer minLength={0} />
      {!isToday && (
        <Pressable
          onPress={() => setDiaryDay(undefined)}
          style={{
            ...slFont(SL.TypeSize.meta, SL.Weight.semibold),
            color: SL.Signal.action,
            minHeight: SL.Space.hitMin,
            display: "inline-flex",
            alignItems: "center",
            gap: 2,
            background: "transparent",
            flexShrink: 0,
            whiteSpace: "nowrap",
          }}
        >
          Back to today
          <SLGlyph name="chevronRight" size={11} fixed />
        </Pressable>
      )}
    </HStack>
  );

  // MARK: - Macros

  /**
   * Where a macro stands: a few grams past a target is a normal day and stays
   * plain; only more than a tenth over turns amber. More protein than the
   * target is never a problem.
   */
  const macroStatus = (macro: Macro, total: number, target: number): MacroStatus => {
    // White on the way, lime once the goal is hit.
    if (!(target > 0)) return { ink: SL.Ink.secondary, bar: SL.Ink.primary, met: false };
    const gap = rounded(total) - rounded(target);
    if (gap === 0 || (macro === Macro.protein && gap > 0)) {
      return { text: "Goal hit", ink: SL.Signal.action, bar: SL.Signal.action, met: true };
    }
    if (gap > 0) {
      const meaningful = total > target * (1 + NutritionHistory.meaningfulShare) && gap >= 5;
      return {
        text: `${whole(gap)} g over`,
        ink: meaningful ? SL.Signal.attention : SL.Ink.secondary,
        bar: meaningful ? SL.Signal.attention : SL.Ink.primary,
        met: false,
      };
    }
    const left = whole(-gap);
    return { text: isToday ? `${left} g left` : `${left} g short`, ink: SL.Ink.secondary, bar: SL.Ink.primary, met: false };
  };

  /** One macro: the name, eaten over target, a thin bar, and what is left. */
  const macroColumn = (macro: Macro) => {
    const total = NutritionDay.total(shown, { of: macro });
    const target = NutritionDay.target(shown, { for: macro });
    const status = macroStatus(macro, total, target);
    return (
      <VStack
        key={macro}
        alignment="leading"
        spacing={4}
        role="group"
        aria-label={
          target > 0
            ? `${Macro.label(macro)}, ${whole(total)} of ${whole(target)} grams. ${status.text ?? ""}`
            : `${Macro.label(macro)}, ${whole(total)} grams`
        }
        style={{ flex: "1 1 0", minWidth: 0 }}
      >
        <Text {...slMeta()} color={SL.Ink.secondary} lineLimit={1}>
          {Macro.label(macro)}
        </Text>
        <HStack alignment="firstTextBaseline" spacing={2} style={{ ...slNumerals, whiteSpace: "nowrap", maxWidth: "100%" }}>
          <Text size={SL.TypeSize.title} weight={SL.Weight.semibold} color={SL.Ink.primary} numerals lineLimit={1} minimumScaleFactor={0.7}>
            {whole(total)}
          </Text>
          <Text {...slMeta()} color={SL.Ink.secondary} numerals lineLimit={1} minimumScaleFactor={0.7} style={{ whiteSpace: "pre" }}>
            {target > 0 ? `/${whole(target)} g` : "g"}
          </Text>
        </HStack>
        {target > 0 && <SLBar fraction={Math.min(1, total / target)} height={4} fill={status.bar} style={{ marginTop: 2, alignSelf: "stretch" }} />}
        {status.text !== undefined && (
          <HStack spacing={3} style={{ color: status.ink, maxWidth: "100%" }}>
            {status.met && <SLGlyph name="check" size={10} fixed />}
            <Text size={SL.TypeSize.micro} weight={SL.Weight.semibold} numerals color={status.ink} lineLimit={1} minimumScaleFactor={0.8}>
              {status.text}
            </Text>
          </HStack>
        )}
      </VStack>
    );
  };

  /** Protein, carbs and fat as three equal columns. Protein lives here, once. */
  const macroRow = (
    <HStack alignment="top" spacing={SL.Space.s4} style={{ alignSelf: "stretch" }}>
      {Macro.allCases.map(macroColumn)}
    </HStack>
  );

  /**
   * The day against its goal, as people read a fuel gauge: what was eaten
   * over the goal ("1,240 / 3,100 kcal") with what is left beside it — under
   * it when there is no room — the bar, the three macros, and the one way to
   * log.
   */
  const hero = (() => {
    const target = shown.targets?.calories ?? 0;
    const eaten = shown.calories;
    const hasTarget = NutritionDay.hasTarget(shown);
    return (
      <VStack alignment="leading" spacing={0} style={{ alignSelf: "stretch", padding: SL.Space.s4, ...slListCard({ radius: SL.Radius.xl }) }}>
        {heroEyebrow}

        <Pressable
          onPress={() => setSheet({ kind: "targets" })}
          aria-label={`${hasTarget ? `${whole(eaten)} of ${kcal(target)} eaten` : `${kcal(eaten)} eaten`}. ${leftLine}. Opens your daily targets`}
          style={{
            alignSelf: "stretch",
            display: "flex",
            flexWrap: "wrap",
            alignItems: "baseline",
            justifyContent: "space-between",
            columnGap: SL.Space.s3,
            rowGap: SL.Space.s1,
            background: "transparent",
            textAlign: "left",
          }}
        >
          <span style={{ display: "inline-flex", alignItems: "baseline", gap: 6, minWidth: 0, maxWidth: "100%" }}>
            <Text size={44} weight={SL.Weight.bold} tracking={-1.2} numerals color={SL.Ink.primary} lineLimit={1} minimumScaleFactor={0.6} style={{ flexShrink: 1, lineHeight: 1.15 }}>
              {whole(eaten)}
            </Text>
            <Text {...slLead(SL.Weight.medium)} numerals color={SL.Ink.secondary} lineLimit={1} style={{ flexShrink: 0 }}>
              {hasTarget ? `/ ${whole(target)} kcal` : "kcal eaten"}
            </Text>
          </span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 4, color: leftInk, whiteSpace: "nowrap", flexShrink: 0 }}>
            {showsReachedCheck && <SLGlyph name="check" size={12} fixed />}
            <span style={{ ...slFont(SL.TypeSize.body, SL.Weight.semibold), ...slNumerals }}>{leftLine}</span>
          </span>
        </Pressable>

        {hasTarget && <SLBar fraction={NutritionDay.consumed(shown)} height={8} fill={barInk} style={{ marginTop: SL.Space.s3, alignSelf: "stretch" }} />}

        <div aria-hidden style={{ height: SL.Metric.border, background: SL.Surface.hairline, marginTop: SL.Space.s4, marginBottom: SL.Space.s4, alignSelf: "stretch" }} />

        {macroRow}

        <div style={{ alignSelf: "stretch", display: "flex", flexDirection: "column", marginTop: SL.Space.s4 }}>
          <SLPrimaryButton
            aria-label={`${heroAction}. Opens on ${Meal.spoken(heroMeal)}; you can pick another meal there`}
            onPress={() => {
              // The clock is read again as the sheet opens: a screen left open
              // since breakfast must not log lunch as breakfast, or on
              // yesterday's date.
              setNow(new Date());
              setSheet({ kind: "add", value: heroMeal });
            }}
          >
            <span style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
              <SLGlyph name="plus" size={16} />
              {heroAction}
            </span>
          </SLPrimaryButton>
        </div>
      </VStack>
    );
  })();

  // MARK: - Quick adds

  /**
   * Four at most, so they fit without scrolling sideways: favorites first,
   * then what is often eaten at this meal, then everyday ideas — high-protein
   * ones while protein is what is missing. "See all" opens the full lists.
   * The day on screen is left out of "often", so a tap never reshuffles the
   * cards under the finger.
   */
  const quickAdds: QuickAdd[] = (() => {
    const out: QuickAdd[] = [];
    const names = new Set<string>();
    const offer = (item: QuickAdd) => {
      const name = item.name.toLowerCase();
      if (out.length >= 4 || names.has(name)) return;
      names.add(name);
      out.push(item);
    };
    const on = (moment: Date) => (isToday ? moment : selectedDate);
    for (const favorite of app.foodFavorites) {
      offer({
        id: `fav-${FavoriteFood.id(favorite)}`, name: favorite.name, portion: FavoriteFood.portion(favorite),
        calories: favorite.calories, protein: favorite.protein, isFavorite: true,
        entry: (moment, meal) => FavoriteFood.entry(favorite, { id: foodID(moment), on: on(moment), meal }),
      });
    }
    for (const often of FoodMemory.often({ at: heroMeal, in: app.nutritionEntries, excluding: Schedule.dateKey(selectedDate), limit: 4 })) {
      offer({
        id: `often-${often.id}`, name: often.name, portion: NutritionEntry.portion(often),
        calories: often.calories, protein: often.protein, isFavorite: false,
        entry: (moment, meal) => FoodMemory.repeated(often, { on: on(moment), meal, id: foodID(moment), loggedAt: moment }),
      });
    }
    for (const idea of FoodIdeas.ordered({ proteinLeft: Math.max(0, proteinTarget - proteinEaten) })) {
      offer({
        id: idea.id, name: idea.name, portion: idea.portion,
        calories: FoodIdea.calories(idea), protein: FoodIdea.protein(idea), isFavorite: false,
        entry: (moment, meal) => FoodIdea.entry(idea, { id: foodID(moment), date: on(moment), meal }),
      });
    }
    return out;
  })();

  /** A quick add: the name in full, then portion · kcal and protein. The whole card is the button; once tapped it says where the food went. */
  const quickCard = (item: QuickAdd) => {
    const justAdded = addedIdea === item.id;
    const meal = heroMeal;
    const label = [item.isFavorite ? "Favorite" : undefined, item.name, item.portion, kcal(item.calories), `${whole(item.protein)} grams of protein`]
      .filter((s): s is string => s !== undefined)
      .join(", ");
    return (
      <SLPress
        key={item.id}
        aria-label={`${label}.${justAdded ? " Added." : ""} Adds it to ${Meal.spoken(meal)}${isToday ? "" : " on this day"}`}
        onPress={() => {
          const moment = new Date();
          setNow(moment);
          add(item.entry(moment, meal));
          setAddedIdea(item.id);
          setTimeout(() => {
            if (addedRef.current === item.id) setAddedIdea(undefined);
          }, 1600);
        }}
        style={{ textAlign: "left", display: "flex", minWidth: 0 }}
      >
        <VStack
          alignment="leading"
          spacing={SL.Space.s2}
          style={{
            flex: "1 1 auto",
            minWidth: 0,
            padding: SL.Space.s3,
            background: SL.Surface.raised,
            borderRadius: SL.Radius.lg,
            boxShadow: `inset 0 0 0 ${SL.Metric.border}px ${justAdded ? colorOpacity(SL.Signal.action, 0.5) : SL.Surface.hairline}`,
            transition: reduceMotion ? "none" : `box-shadow ${spring(0.3, 0.7)}`,
          }}
        >
          {/* The name gets the card's whole width; the add sits by the numbers. */}
          <Text {...slBody(SL.Weight.semibold)} color={SL.Ink.primary} lineLimit={2} style={{ maxWidth: "100%" }}>
            {item.isFavorite && <SFSymbol name="star.fill" size={11} weight={600} color={SL.Ink.secondary} style={{ display: "inline-block", marginRight: 4, verticalAlign: "-1px" }} />}
            {item.name}
          </Text>
          <Spacer minLength={0} />
          <HStack alignment="bottom" spacing={SL.Space.s2} style={{ alignSelf: "stretch" }}>
            <VStack alignment="leading" spacing={1} style={{ flex: "1 1 auto", minWidth: 0 }}>
              <Text {...slMeta()} numerals color={justAdded ? SL.Signal.action : SL.Ink.secondary} lineLimit={1} minimumScaleFactor={0.8} style={{ maxWidth: "100%" }}>
                {justAdded ? `Added to ${Meal.spoken(meal)}` : [item.portion, kcal(item.calories)].filter((s): s is string => s !== undefined).join(" · ")}
              </Text>
              <Text {...slMeta()} numerals color={SL.Ink.tertiary} lineLimit={1} style={{ maxWidth: "100%" }}>
                {`${whole(item.protein)} g protein`}
              </Text>
            </VStack>
            <div
              aria-hidden
              style={{
                width: 28,
                height: 28,
                flexShrink: 0,
                borderRadius: "50%",
                display: "grid",
                placeItems: "center",
                // Plain until it is tapped; lime is the moment it lands.
                background: justAdded ? SL.Signal.action : SL.Surface.raised2,
                transition: reduceMotion ? "none" : `background-color ${spring(0.3, 0.7)}`,
              }}
            >
              <SLGlyph name={justAdded ? "check" : "plus"} size={12} fixed color={justAdded ? SL.Signal.onAction : SL.Ink.primary} />
            </div>
          </HStack>
        </VStack>
      </SLPress>
    );
  };

  /** The head says where a tap goes before it is made; the cards are two to a row, whole names, portion and kcal with their units. */
  // MARK: - Meal ideas

  /**
   * What the next meal could be: the app's recipes at the servings that fit
   * what is left of today, picked for the goal in Plan. Today only, with a
   * calorie target and enough left to plan a meal around; it follows every
   * item logged, so it is always about what is left now.
   */
  const ideaKind = MealIdeas_Kind.fromRawValue(ideaKindRaw) ?? "best";
  const mealIdeas = isToday
    ? MealIdeas.suggest({ meal: heroMeal, day: shown, goal: GoalPreference.goal, kind: ideaKind, now, limit: MealIdeas.most })
    : undefined;

  /** "900 kcal and 62 g protein left" — or, with meals still to come, the part of it this meal is aimed at. */
  const ideasLeftLine = (card: MealIdeas_Suggestion): string => {
    const protein = card.proteinLeft !== undefined && card.proteinLeft >= 5 ? ` and ${whole(card.proteinLeft)} g protein` : "";
    const left = `${kcal(card.caloriesLeft)}${protein} left`;
    if (card.later.length === 0) return left;
    return `About ${kcal(card.budget)} of your ${left}`;
  };

  /** Why these: the goal's lean, and what the servings are set to. */
  const ideasWhy = (card: MealIdeas_Suggestion): string => {
    const lean = (() => {
      switch (card.goal) {
        case "cut": return "Cut: high in protein, and never over what's left.";
        case "recomp": return "Recomp: protein first, landing on your target.";
        case "leanBulk": return "Lean bulk: plenty of protein and carbs to fill what's left.";
        case "bulk": return "Bulk: filling, to reach your target.";
        case "maintain": return "Maintain: balanced, landing on your target.";
        default: return "Balanced picks. Set a goal in Plan for ideas made for it.";
      }
    })();
    const first = (() => {
      switch (card.meal) {
        case "Lunch":
        case "Avondeten": return "lunches and dinners";
        case "Ontbijt": return "breakfasts";
        case "Snack":
        case "Pre-workout": return "snacks";
      }
    })();
    const kind = card.kind === "best" ? "" : ` ${MealIdeas_Kind.title(card.kind)} only, from every recipe: ${first} first.`;
    const room = card.later.length === 0 ? "" : ` Room is kept for ${card.later.map(Meal.spoken).join(" and ")}.`;
    return `${lean}${kind}${room} Servings are set to fit; tap one for the recipe.`;
  };

  /** One idea: the photo, the name, the servings with what they give, and what is left after it. */
  const mealIdeaRow = (idea: MealIdeas_Idea, meal: Meal, index: number) => {
    const servings = idea.servings === 1 ? "1 serving" : `${Recipe.servingsLabel(idea.servings)} servings`;
    const leaves =
      Math.abs(idea.leaves) < 50 ? "Right on what's left" : idea.leaves > 0 ? `Leaves ${kcal(idea.leaves)}` : `${kcal(-idea.leaves)} over`;
    const numbers = `${servings} · ${kcal(idea.macros.calories)} · ${whole(idea.macros.protein)} g protein`;
    return (
      <div key={idea.recipe.id} style={{ position: "relative", alignSelf: "stretch" }}>
        {index > 0 && <SLHairline style={{ position: "absolute", top: 0, left: 0, right: 0 }} />}
        <SLPress
          scale={0.98}
          aria-label={`${idea.recipe.name}, ${numbers}, ${leaves}. Opens the recipe, set to ${servings}, to log it to ${Meal.spoken(meal)}`}
          onPress={() => setSheet({ kind: "recipe", value: idea.recipe, servings: idea.servings, meal })}
          style={{ display: "flex", width: "100%", textAlign: "left" }}
        >
          <HStack spacing={SL.Space.s3} style={{ flex: "1 1 auto", minWidth: 0, paddingTop: SL.Space.s3, paddingBottom: SL.Space.s3 }}>
            <RecipePhoto name={idea.recipe.imageName} size={48} />
            <VStack alignment="leading" spacing={2} style={{ flex: "1 1 auto", minWidth: 0 }}>
              <Text {...slBody(SL.Weight.semibold)} color={SL.Ink.primary}>
                {idea.recipe.name}
              </Text>
              <Text {...slMeta()} numerals color={SL.Ink.secondary}>
                {numbers}
              </Text>
              <Text {...slMeta()} numerals color={SL.Ink.tertiary}>
                {leaves}
              </Text>
            </VStack>
            <SLGlyph name="chevronRight" size={12} color={SL.Ink.tertiary} />
          </HStack>
        </SLPress>
      </div>
    );
  };

  /** The kinds of idea, one row that scrolls to the screen's edges. The choice is kept, and the row opens on it; a new kind starts again at three ideas. */
  const ideaKinds = (
    <div
      ref={ideaKindsRef}
      role="group"
      aria-label="Kind of idea"
      style={{
        alignSelf: "stretch",
        display: "flex",
        gap: SL.Space.s2,
        overflowX: "auto",
        scrollbarWidth: "none",
        flexShrink: 0,
        marginLeft: -SL.Space.gutterSession,
        marginRight: -SL.Space.gutterSession,
        paddingLeft: SL.Space.gutterSession,
        paddingRight: SL.Space.gutterSession,
      }}
    >
      {MealIdeas_Kind.allCases.map((option) => (
        <SLChip
          key={option}
          title={MealIdeas_Kind.title(option)}
          look={option === ideaKind ? "selected" : "unselected"}
          horizontalPadding={14}
          action={() => {
            if (option === ideaKind) return;
            setIdeaKindRaw(option);
            setMoreIdeas(false);
          }}
        />
      ))}
    </div>
  );

  const shownIdeas = mealIdeas === undefined ? [] : moreIdeas ? mealIdeas.ideas : mealIdeas.ideas.slice(0, IDEAS_FIRST);

  // The row opens on the kind that is kept, even when it is past the edge.
  const hasIdeas = mealIdeas !== undefined;
  useEffect(() => {
    const row = ideaKindsRef.current;
    const chip = row?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!row || !chip) return;
    const a = row.getBoundingClientRect();
    const b = chip.getBoundingClientRect();
    row.scrollLeft += b.left - a.left - (a.width - b.width) / 2;
    // Only when the card appears: a tap keeps the row where it was.
  }, [hasIdeas]);

  const mealIdeasSection = mealIdeas && (
    <VStack alignment="leading" spacing={SL.Space.s2} style={{ alignSelf: "stretch" }}>
      <HStack alignment="firstTextBaseline" spacing={SL.Space.s2} style={{ alignSelf: "stretch", paddingLeft: SL.Space.s1, paddingRight: SL.Space.s1 }}>
        <VStack alignment="leading" spacing={2} style={{ flex: "1 1 auto", minWidth: 0 }}>
          <Text as="h3" {...slLead()} color={SL.Ink.primary}>
            {`${mealIdeas.meal === Meal.snack ? "Snack" : Meal.label(mealIdeas.meal)} ideas`}
          </Text>
          <Text {...slMeta()} numerals color={SL.Ink.secondary}>
            {ideasLeftLine(mealIdeas)}
          </Text>
        </VStack>
        {/* The goal the ideas are picked for, and the way to change it. */}
        <Pressable
          onPress={() => setSheet({ kind: "plan" })}
          aria-label={`${mealIdeas.goal !== undefined ? `Goal: ${WeightGoal.title(mealIdeas.goal)}` : "Set a goal"}. Opens your plan`}
          style={{ minHeight: SL.Space.hitMin, display: "flex", alignItems: "center", background: "transparent", flexShrink: 0 }}
        >
          <span
            style={{
              ...slFont(SL.TypeSize.meta, SL.Weight.semibold),
              color: SL.Ink.primary,
              background: SL.Surface.raised2,
              borderRadius: SL.Radius.pill,
              paddingLeft: SL.Space.s3,
              paddingRight: SL.Space.s3,
              minHeight: 30,
              display: "inline-flex",
              alignItems: "center",
              whiteSpace: "nowrap",
            }}
          >
            {mealIdeas.goal !== undefined ? WeightGoal.title(mealIdeas.goal) : "Set a goal"}
          </span>
        </Pressable>
      </HStack>
      {ideaKinds}
      <VStack alignment="leading" spacing={0} style={{ alignSelf: "stretch", paddingLeft: SL.Space.s4, paddingRight: SL.Space.s4, ...slListCard({ radius: SL.Radius.xl }) }}>
        {shownIdeas.length === 0 && (
          <Text {...slBody()} color={SL.Ink.secondary} style={{ alignSelf: "stretch", paddingTop: SL.Space.s4, paddingBottom: SL.Space.s4 }}>
            {`No ${MealIdeas_Kind.spoken(mealIdeas.kind)} recipe fits about ${kcal(mealIdeas.budget)} for ${Meal.spoken(mealIdeas.meal)}. Try another kind.`}
          </Text>
        )}
        {shownIdeas.map((idea, index) => mealIdeaRow(idea, mealIdeas.meal, index))}
        {mealIdeas.ideas.length > IDEAS_FIRST && (
          <div style={{ position: "relative", alignSelf: "stretch" }}>
            <SLHairline style={{ position: "absolute", top: 0, left: 0, right: 0 }} />
            <Pressable
              onPress={() => setMoreIdeas((more) => !more)}
              style={{ display: "flex", width: "100%", alignItems: "center", gap: SL.Space.s2, minHeight: SL.Space.hitMin + 2 * SL.Space.s1, background: "transparent", textAlign: "left" }}
            >
              <Text {...slBody(SL.Weight.semibold)} color={SL.Ink.primary} style={{ flex: "1 1 auto" }}>
                {moreIdeas ? "Show fewer" : `Show ${mealIdeas.ideas.length - IDEAS_FIRST} more`}
              </Text>
              <span
                aria-hidden
                style={{
                  display: "inline-flex",
                  transform: `rotate(${moreIdeas ? -90 : 90}deg)`,
                  transition: reduceMotion ? "none" : `transform ${SL.Motion.base}s ease-out`,
                }}
              >
                <SLGlyph name="chevronRight" size={12} color={SL.Ink.tertiary} />
              </span>
            </Pressable>
          </div>
        )}
      </VStack>
      <Text {...slMeta()} color={SL.Ink.tertiary} style={{ ...slLineHeight(SL.LineHeight.body, { size: SL.TypeSize.meta }), paddingLeft: SL.Space.s1, paddingRight: SL.Space.s1 }}>
        {ideasWhy(mealIdeas)}
      </Text>
    </VStack>
  );

  const ideasSection = (
    <VStack alignment="leading" spacing={SL.Space.s2} style={{ alignSelf: "stretch" }}>
      <HStack alignment="firstTextBaseline" spacing={SL.Space.s2} style={{ alignSelf: "stretch", paddingLeft: SL.Space.s1, paddingRight: SL.Space.s1 }}>
        <Text as="h3" {...slLead()} color={SL.Ink.primary} style={{ flexShrink: 0 }}>
          Quick adds
        </Text>
        <Text {...slMeta()} color={SL.Ink.secondary} lineLimit={1} style={{ flex: "0 1 auto", minWidth: 0 }}>
          {isToday ? `to ${Meal.spoken(heroMeal)}` : `to ${Meal.spoken(heroMeal)}, ${formatEnUS(selectedDate, "EEE")}`}
        </Text>
        <Spacer minLength={SL.Space.s2} />
        {/* A link like History, not lime: Log food is this screen's one lime button. */}
        <Pressable
          onPress={() => openAdd(heroMeal)}
          aria-label="See all. Opens all your foods, meals and recipes"
          style={{ ...slFont(SL.TypeSize.meta, SL.Weight.semibold), color: SL.Ink.secondary, display: "flex", alignItems: "center", gap: 6, minHeight: SL.Space.hitMin, background: "transparent", flexShrink: 0, whiteSpace: "nowrap" }}
        >
          See all
          <SLGlyph name="chevronRight" size={11} />
        </Pressable>
      </HStack>
      <div style={{ alignSelf: "stretch", display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: SL.Space.s2 }}>
        {quickAdds.map(quickCard)}
      </div>
    </VStack>
  );

  // MARK: - The week

  /** The days the page shows, oldest first. The first page is the last seven days with today on the right; each page before it is the seven days before that. */
  const weekDays = (h: NutritionHistory): { days: WeekDay[]; past: NutritionHistory; earlier: NutritionHistory } => {
    const skip = weekPage === 0 ? 0 : 6 + (weekPage - 1) * 7;
    const count = weekPage === 0 ? 6 : 7;
    const past = NutritionHistory.window(h, { skipping: skip, count });
    const earlier = NutritionHistory.window(h, { skipping: skip + count, count: 7 });
    const days: WeekDay[] = [...past.days].reverse().map((d) => ({
      key: NutritionHistory_Day.id(d), date: d.date, summary: d.summary, fit: NutritionHistory_Day.kcalFit(d),
    }));
    if (weekPage === 0) {
      days.push({
        key: undefined,
        date: now,
        summary: day,
        fit: NutritionHistory.fit({ calories: day.calories, target: day.targets?.calories, isLogged: day.entries.length > 0, judgesCompleteness: false }),
      });
    }
    return { days, past, earlier };
  };

  /** Opens a day in the card on top, and goes up to it. */
  const pickDay = (key: string | undefined) => {
    setDiaryDay(key);
    scrollRef.current?.scrollTo({ top: 0, behavior: reduceMotion ? "auto" : "smooth" });
  };

  /** A day opened from History: on screen like one picked in the strip, with the strip turned to its week while it reaches that far. */
  const openDay = (key: string) => {
    const date = Schedule.date({ fromKey: key });
    if (!date) return;
    const back = daysBetween(date, now);
    pickDay(back <= 0 ? undefined : key);
    if (Math.trunc(back / 7) < weekPages) setWeekPage(Math.max(0, Math.trunc(back / 7)));
  };

  const pageButton = (glyph: "chevronLeft" | "chevronRight", label: string, enabled: boolean, action: () => void) => (
    <SLPress scale={0.9} aria-label={label} disabled={!enabled} onPress={action} style={{ flexShrink: 0 }}>
      <span style={{ width: SL.Space.hitMin, height: SL.Space.hitMin, display: "grid", placeItems: "center" }}>
        <span style={{ width: 34, height: 34, borderRadius: "50%", display: "grid", placeItems: "center", background: SL.Surface.raised }}>
          <SLGlyph name={glyph} size={13} fixed color={enabled ? SL.Ink.primary : colorOpacity(SL.Ink.tertiary, 0.5)} />
        </span>
      </span>
    </SLPress>
  );

  /** The average against the target, in words as well as colour. */
  const averagePill = (fit: NutritionHistory_KcalFit, average: number, target: number) => {
    const gap = whole(rounded(Math.abs(average - target)));
    const [text, ink, check] = fit.kind === "onGoal"
      ? ["On target", SL.Signal.action, true]
      : fit.kind === "over"
        ? [`${gap} over`, gapInk(fit.meaningful), false]
        : fit.kind === "short"
          ? [`${gap} under`, gapInk(fit.meaningful), false]
          : ["", SL.Ink.secondary, false];
    if (text === "") return null;
    return (
      <span
        style={{
          ...slFont(SL.TypeSize.micro, SL.Weight.semibold),
          ...slNumerals,
          color: ink,
          display: "inline-flex",
          alignItems: "center",
          gap: 3,
          paddingLeft: SL.Space.s2,
          paddingRight: SL.Space.s2,
          minHeight: 24,
          borderRadius: SL.Radius.pill,
          background: colorOpacity(ink, 0.14),
          whiteSpace: "nowrap",
          flexShrink: 0,
        }}
      >
        {check && <SLGlyph name="check" size={10} fixed />}
        {text}
      </span>
    );
  };

  /** "2,180 kcal a day" against the target, and what it was worked out from. */
  const weekSummary = (past: NutritionHistory) => {
    const complete = NutritionHistory.complete(past).length;
    const partial = NutritionHistory.partial(past).length;
    const target = past.calorieTarget;
    const average = NutritionHistory.averageCalories(past);
    const fit = NutritionHistory.averageFit(past);
    const basis = complete === 0
      ? partial > 0
        ? "A day counts once it reaches half your goal."
        : weekPage === 0 ? "Log a whole day to see your average." : "No food was logged these seven days."
      : `Average of ${complete} complete ${complete === 1 ? "day" : "days"}${weekPage === 0 ? " before today" : ""}${target !== undefined ? ` · target\u00a0${whole(target)}\u00a0kcal` : ""}`;
    return (
      <VStack alignment="leading" spacing={2} style={{ alignSelf: "stretch" }}>
        <HStack alignment="firstTextBaseline" spacing={SL.Space.s2} style={{ alignSelf: "stretch" }}>
          {average !== undefined ? (
            <span style={{ ...slNumerals, whiteSpace: "nowrap", minWidth: 0 }}>
              <span style={{ ...slFont(SL.TypeSize.title, SL.Weight.bold), color: SL.Ink.primary }}>{whole(rounded(average))}</span>
              <span style={{ ...slFont(SL.TypeSize.meta, SL.Weight.medium), color: SL.Ink.secondary }}> kcal a day</span>
            </span>
          ) : (
            <Text {...slBody(SL.Weight.semibold)} color={SL.Ink.primary}>
              {partial > 0
                ? `${partial} partly logged ${partial === 1 ? "day" : "days"}`
                : NutritionHistory.logged(past).length === 0 && weekPage > 0 ? "Nothing logged" : "No complete days yet"}
            </Text>
          )}
          <Spacer minLength={SL.Space.s2} />
          {fit !== undefined && average !== undefined && target !== undefined && averagePill(fit, average, target)}
        </HStack>
        <Text {...slMeta()} numerals color={SL.Ink.secondary}>
          {basis}
        </Text>
        {complete > 0 && partial > 0 && (
          <Text {...slMeta()} color={SL.Ink.tertiary}>
            {`${partial} partly logged ${partial === 1 ? "day" : "days"} left out`}
          </Text>
        )}
      </VStack>
    );
  };

  const barLook = (item: WeekDay): { fill: string; label: string } => {
    // Today is still being eaten: white like the bar on top, lime once it
    // reaches the goal.
    if (item.key === undefined) return { fill: item.fit.kind === "onGoal" ? SL.Signal.action : colorOpacity(SL.Ink.primary, 0.4), label: SL.Ink.primary };
    switch (item.fit.kind) {
      case "onGoal": return { fill: SL.Signal.action, label: SL.Ink.primary };
      case "over":
      case "short":
        return item.fit.meaningful
          ? { fill: SL.Signal.attention, label: SL.Signal.attention }
          : { fill: colorOpacity(SL.Ink.secondary, 0.55), label: SL.Ink.secondary };
      case "noGoal": return { fill: colorOpacity(SL.Ink.secondary, 0.55), label: SL.Ink.secondary };
      default: return { fill: "transparent", label: SL.Ink.tertiary };
    }
  };

  const spokenFit = (item: WeekDay): string => {
    const amount = whole(item.summary.calories);
    const goal = item.summary.targets?.calories;
    const gap = goal !== undefined ? whole(rounded(Math.abs(item.summary.calories - goal))) : "";
    if (item.key === undefined) return item.fit.kind === "empty" ? "Nothing logged yet" : `${amount} kcal so far`;
    switch (item.fit.kind) {
      case "empty": return "Nothing logged";
      case "partial": return `${amount} kcal, partly logged, left out of the average`;
      case "noGoal": return `${amount} kcal`;
      case "onGoal": return `${amount} kcal, on your goal`;
      case "over": return `${amount} kcal, ${gap} over your goal`;
      case "short": return `${amount} kcal, ${gap} short of your goal`;
    }
  };

  const weekColumn = (item: WeekDay, peak: number) => {
    const isSelected = diaryDay === item.key;
    const amount = item.summary.calories;
    const height = Math.max(4, chartHeight * Math.min(1, amount / peak));
    const look = barLook(item);
    return (
      <SLPress
        key={item.key ?? "today"}
        scale={0.94}
        aria-label={`${item.key === undefined ? "Today" : formatEnUS(item.date, "EEEE, d MMMM")}, ${spokenFit(item)}`}
        aria-pressed={isSelected}
        onPress={() => pickDay(item.key)}
        style={{ flex: "1 1 0", minWidth: 0, display: "flex" }}
      >
        <VStack
          spacing={SL.Space.s1}
          style={{
            flex: "1 1 auto",
            minWidth: 0,
            paddingTop: SL.Space.s1,
            paddingBottom: SL.Space.s1,
            borderRadius: SL.Radius.md,
            background: isSelected ? SL.Surface.raised2 : "transparent",
            transition: `background-color ${SL.Motion.base}s ease-out`,
          }}
        >
          <span aria-hidden style={{ ...slFixed(10, SL.Weight.semibold), ...slNumerals, color: look.label, height: chartLabel, lineHeight: `${chartLabel}px`, whiteSpace: "nowrap", maxWidth: "100%", overflow: "hidden" }}>
            {item.fit.kind === "empty" ? "–" : whole(amount)}
          </span>
          <div aria-hidden style={{ height: chartHeight, alignSelf: "stretch", display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
            {item.fit.kind === "empty" ? (
              <span style={{ width: 10, height: 2, borderRadius: 1, background: colorOpacity(SL.Ink.tertiary, 0.6) }} />
            ) : item.fit.kind === "partial" ? (
              <span style={{ width: 20, height, boxSizing: "border-box", borderRadius: 5, border: `1.5px dashed ${colorOpacity(SL.Ink.secondary, 0.7)}` }} />
            ) : (
              <span style={{ width: 20, height, borderRadius: 5, background: look.fill, transition: reduceMotion ? "none" : `height ${spring(0.5, 0.85)}` }} />
            )}
          </div>
          <VStack spacing={0} aria-hidden>
            <span style={{ ...slFont(SL.TypeSize.micro, isSelected ? SL.Weight.semibold : SL.Weight.medium), color: isSelected ? SL.Ink.primary : SL.Ink.secondary, whiteSpace: "nowrap" }}>
              {item.key === undefined ? "Today" : formatEnUS(item.date, "EEE")}
            </span>
            <span style={{ ...slFont(SL.TypeSize.micro, SL.Weight.regular), ...slNumerals, color: isSelected ? SL.Ink.primary : SL.Ink.tertiary, whiteSpace: "nowrap" }}>
              {formatEnUS(item.date, "d")}
            </span>
          </VStack>
        </VStack>
      </SLPress>
    );
  };

  /**
   * A bar a day against a dashed target line: lime on the goal, plain for a
   * normal swing either way, amber only past a tenth of the goal. An outline
   * is a partly logged day, a dash a day with nothing, the soft bar today so
   * far. Each opens its day in the card on top.
   */
  const weekChart = (days: WeekDay[], target: number | undefined) => {
    const goal = target ?? 0;
    const peak = Math.max(goal * 1.25, ...days.map((d) => d.summary.calories), 1);
    const lineY = SL.Space.s1 + chartLabel + SL.Space.s1 + chartHeight * (1 - goal / peak);
    return (
      <div style={{ position: "relative", alignSelf: "stretch", display: "flex", alignItems: "flex-end", gap: 2 }}>
        {days.map((d) => weekColumn(d, peak))}
        {goal > 0 && (
          <div aria-hidden style={{ position: "absolute", left: 0, right: 0, top: lineY, borderTop: `1px dashed ${colorOpacity(SL.Ink.secondary, 0.6)}`, pointerEvents: "none" }} />
        )}
      </div>
    );
  };

  // MARK: - The week's macros

  /** "Against the 7 days before: +120 kcal a day" */
  const changeLine = (change: number): string => {
    const text = MacroWeek.changeText(change, { unit: "kcal" });
    return text === "Same" ? "Against the 7 days before: the same kcal a day" : `Against the 7 days before: ${text} a day`;
  };

  const spokenMacro = (row: MacroWeek_Row): string => {
    const average = whole(rounded(row.average));
    let words = row.target > 0
      ? `${Macro.label(row.macro)}, ${average} of ${whole(row.target)} grams a day`
      : `${Macro.label(row.macro)}, ${average} grams a day`;
    const gap = whole(rounded(Math.abs(row.average - row.target)));
    if (row.fit?.kind === "onTarget") words += ", on target";
    else if (row.fit?.kind === "over") words += `, ${gap} over target`;
    else if (row.fit?.kind === "under") words += `, ${gap} under target`;
    if (row.change !== undefined) {
      const grams = Math.trunc(Math.abs(rounded(row.change)));
      words += grams === 0 ? ", the same as the 7 days before" : `, ${grams} ${row.change > 0 ? "more" : "less"} than the 7 days before`;
    }
    return words;
  };

  const weekMacroColumn = (row: MacroWeek_Row) => {
    const fill = row.fit?.kind === "onTarget"
      ? SL.Signal.action
      : row.fit?.kind === "over" && row.fit.meaningful ? SL.Signal.attention : SL.Ink.primary;
    return (
      <VStack key={row.macro} alignment="leading" spacing={4} role="group" aria-label={spokenMacro(row)} style={{ flex: "1 1 0", minWidth: 0 }}>
        <Text {...slMeta()} color={SL.Ink.secondary} lineLimit={1}>
          {Macro.label(row.macro)}
        </Text>
        <HStack alignment="firstTextBaseline" spacing={2} style={{ ...slNumerals, whiteSpace: "nowrap", maxWidth: "100%" }}>
          <Text size={SL.TypeSize.lead} weight={SL.Weight.semibold} color={SL.Ink.primary} numerals lineLimit={1} minimumScaleFactor={0.7}>
            {whole(rounded(row.average))}
          </Text>
          <Text {...slMeta()} color={SL.Ink.secondary} numerals lineLimit={1} minimumScaleFactor={0.7} style={{ whiteSpace: "pre" }}>
            {row.target > 0 ? `/${whole(row.target)} g` : "g"}
          </Text>
        </HStack>
        {row.target > 0 && <SLBar fraction={Math.min(1, row.average / row.target)} height={4} fill={fill} style={{ marginTop: 2, alignSelf: "stretch" }} />}
        {row.change !== undefined && (
          <Text size={SL.TypeSize.micro} weight={SL.Weight.semibold} numerals color={SL.Ink.secondary} lineLimit={1}>
            {MacroWeek.changeText(row.change, { unit: "g" })}
          </Text>
        )}
      </VStack>
    );
  };

  /**
   * Protein, carbs and fat over the same complete days as the average above:
   * grams a day against the targets, in the hero's three columns, each with
   * how it moved on the seven days before. Lime once an average is on target,
   * as on the hero; amber only more than a fifth over.
   */
  const weekMacros = (week: MacroWeek) => (
    <VStack alignment="leading" spacing={SL.Space.s3} style={{ alignSelf: "stretch" }}>
      <SLHairline />
      <HStack alignment="top" spacing={SL.Space.s4} style={{ alignSelf: "stretch" }}>
        {week.rows.map(weekMacroColumn)}
      </HStack>
      {week.calorieChange !== undefined && (
        <Text {...slMeta()} numerals color={SL.Ink.tertiary}>
          {changeLine(week.calorieChange)}
        </Text>
      )}
    </VStack>
  );

  /**
   * The last seven days, rolling — not the calendar week. What leads is the
   * average of the complete days against the target; under it a bar for each
   * day against a dashed target line. Today is still being eaten and partly
   * logged days would drag the average down, so neither is counted, and the
   * card says so.
   */
  const weekSection = (() => {
    const page = weekDays(history);
    const title = (() => {
      if (weekPage === 0) return "Last 7 days";
      const first = page.days[0]?.date;
      const last = page.days[page.days.length - 1]?.date;
      if (first === undefined || last === undefined) return "Earlier";
      const sameMonth = first.getMonth() === last.getMonth() && first.getFullYear() === last.getFullYear();
      return sameMonth ? `${formatEnUS(first, "d")}–${formatEnUS(last, "d MMM")}` : `${formatEnUS(first, "d MMM")} – ${formatEnUS(last, "d MMM")}`;
    })();
    return (
      <VStack alignment="leading" spacing={SL.Space.s2} style={{ alignSelf: "stretch" }}>
        <HStack spacing={SL.Space.s1} style={{ alignSelf: "stretch", paddingLeft: SL.Space.s1, minHeight: SL.Space.hitMin }}>
          <Text as="h3" {...slLead()} numerals color={SL.Ink.primary}>
            {title}
          </Text>
          <Spacer minLength={SL.Space.s2} />
          {pageButton("chevronLeft", "Earlier days", weekPage < weekPages - 1, () => setWeekPage((p) => Math.min(weekPages - 1, p + 1)))}
          {pageButton("chevronRight", "Later days", weekPage > 0, () => setWeekPage((p) => Math.max(0, p - 1)))}
        </HStack>
        <VStack alignment="leading" spacing={SL.Space.s4} style={{ alignSelf: "stretch", padding: SL.Space.s4, ...slListCard({ radius: SL.Radius.xl }) }}>
          {weekSummary(page.past)}
          {weekChart(page.days, history.calorieTarget)}
          {(() => {
            const macros = MacroWeek.make({ week: page.past, before: page.earlier, targets: app.targets });
            return macros !== undefined ? weekMacros(macros) : null;
          })()}
        </VStack>
      </VStack>
    );
  })();

  // MARK: - The month

  const autoMonthPage = (() => {
    if (now.getDate() > lastMonthDays) return 0;
    const key = Schedule.dateKey(addMonths(now, -1)).slice(0, 7);
    return app.nutritionEntries.some((e) => e.date.startsWith(key)) ? 1 : 0;
  })();

  /** Months back to the first with food logged, a year at most. */
  const monthsWithFood = (() => {
    let oldest: string | undefined;
    for (const entry of app.nutritionEntries) if (oldest === undefined || entry.date < oldest) oldest = entry.date;
    if (oldest === undefined) return 0;
    const year = Number(oldest.slice(0, 4));
    const month = Number(oldest.slice(5, 7));
    if (!Number.isFinite(year) || !Number.isFinite(month)) return 0;
    const back = (now.getFullYear() - year) * 12 + now.getMonth() + 1 - month;
    return Math.min(monthPages, Math.max(0, back));
  })();

  /** "December so far", "November", "November 2025" */
  const monthTitle = (report: MonthReport): string => {
    const name = formatEnUS(report.month, report.month.getFullYear() === now.getFullYear() ? "MMMM" : "MMMM yyyy");
    return report.isOngoing ? `${name} so far` : name;
  };

  /** The first thing to look at, or what the verdict rests on. */
  const monthLine = (report: MonthReport): string => {
    const points = MonthReport.points(report);
    const first = points[0];
    if (first === undefined) return MonthReport.detail(report);
    const more = points.length - 1;
    return more > 0 ? `${MonthReport_Point.text(first, { display })} · ${more} more` : MonthReport_Point.text(first, { display });
  };

  /** "2,215 kcal · 156 g protein · 228 g carbs · 73 g fat", as four columns. */
  const monthFigures = (averages: MacroAverages) => {
    const figures = [
      { value: whole(rounded(averages.calories)), label: "kcal" },
      { value: `${whole(rounded(averages.protein))} g`, label: "protein" },
      { value: `${whole(rounded(averages.carbs))} g`, label: "carbs" },
      { value: `${whole(rounded(averages.fat))} g`, label: "fat" },
    ];
    return (
      <HStack alignment="top" spacing={SL.Space.s3} role="group" aria-label={"A day on average: " + figures.map((f) => `${f.value} ${f.label}`).join(", ")} style={{ alignSelf: "stretch" }}>
        {figures.map((figure) => (
          <VStack key={figure.label} alignment="leading" spacing={1} aria-hidden style={{ flex: "1 1 0", minWidth: 0 }}>
            <Text size={SL.TypeSize.body} weight={SL.Weight.semibold} numerals color={SL.Ink.primary} lineLimit={1} minimumScaleFactor={0.8}>
              {figure.value}
            </Text>
            <Text {...slMeta()} color={SL.Ink.secondary} lineLimit={1}>
              {figure.label}
            </Text>
          </VStack>
        ))}
      </HStack>
    );
  };

  const monthCard = (report: MonthReport) => {
    const isWell = report.verdict.kind === "doingWell";
    const name = formatEnUS(report.month, "MMMM");
    const logged = MonthReport.logged(report);
    return (
      <VStack alignment="leading" spacing={SL.Space.s3} style={{ alignSelf: "stretch", padding: SL.Space.s4, textAlign: "left", ...slListCard({ radius: SL.Radius.xl }) }}>
        {logged === 0 ? (
          <Text {...slBody()} color={SL.Ink.secondary}>
            {report.isOngoing ? `Nothing logged in ${name} yet.` : `Nothing was logged in ${name}.`}
          </Text>
        ) : (
          <>
            <VStack alignment="leading" spacing={4} style={{ alignSelf: "stretch" }}>
              <HStack alignment="firstTextBaseline" spacing={SL.Space.s2}>
                {isWell && <SLGlyph name="check" size={13} fixed color={SL.Signal.action} />}
                <Text size={SL.TypeSize.lead} weight={SL.Weight.semibold} color={isWell ? SL.Signal.action : SL.Ink.primary}>
                  {MonthReport.headline(report)}
                </Text>
              </HStack>
              <Text {...slMeta()} numerals color={SL.Ink.secondary}>
                {monthLine(report)}
              </Text>
            </VStack>
            {report.averages !== undefined && monthFigures(report.averages)}
            {report.weight !== undefined && (
              <Text {...slMeta()} numerals color={SL.Ink.secondary}>
                {`Weight ${MonthReport.weightSpan(report.weight, { display })}`}
              </Text>
            )}
            <SLHairline />
            <HStack spacing={SL.Space.s2} style={{ alignSelf: "stretch" }}>
              <SFSymbol name="doc.text" size={14} weight={600} color={SL.Ink.secondary} />
              <Text {...slBody(SL.Weight.semibold)} color={SL.Ink.primary}>
                Summary and advice for your dietitian
              </Text>
              <Spacer minLength={SL.Space.s2} />
              <SLGlyph name="chevronRight" size={12} fixed color={SL.Ink.tertiary} />
            </HStack>
          </>
        )}
      </VStack>
    );
  };

  /**
   * A month at a glance, under the week: the verdict, kcal and the three
   * macros a day, and the weight, with the arrows to earlier months. The card
   * opens the whole summary, with the advice and the way to share it.
   */
  const monthSection = (() => {
    const page = monthPage ?? autoMonthPage;
    const report = MonthReportExt.make(app, addMonths(now, -page));
    const earliest = Math.max(monthsWithFood, page);
    return (
      <VStack alignment="leading" spacing={SL.Space.s2} style={{ alignSelf: "stretch" }}>
        <HStack spacing={SL.Space.s1} style={{ alignSelf: "stretch", paddingLeft: SL.Space.s1, minHeight: SL.Space.hitMin }}>
          <Text as="h3" {...slLead()} numerals color={SL.Ink.primary}>
            {monthTitle(report)}
          </Text>
          <Spacer minLength={SL.Space.s2} />
          {pageButton("chevronLeft", "Earlier month", page < earliest, () => setMonthPage(page + 1))}
          {pageButton("chevronRight", "Later month", page > 0, () => setMonthPage(page - 1))}
        </HStack>
        {MonthReport.logged(report) === 0 ? (
          monthCard(report)
        ) : (
          <SLPress
            scale={0.98}
            aria-label={`${monthTitle(report)}: ${MonthReport.headline(report)}. Opens the summary, with advice and the way to share it with your dietitian`}
            onPress={() => setSheet({ kind: "monthReport", value: report.month })}
            style={{ alignSelf: "stretch", display: "flex" }}
          >
            {monthCard(report)}
          </SLPress>
        )}
      </VStack>
    );
  })();

  // MARK: - The meals

  /** Opens Add food on this meal of the day on screen — at any hour, on any day. No meal closes. */
  const openAdd = (meal: Meal) => {
    setNow(new Date());
    setSheet({ kind: "add", value: meal });
  };

  /** "100 g · 46 g protein" — the detail under an item's name. */
  const detail = (entry: NutritionEntry): string =>
    [NutritionEntry.portion(entry), `${whole(entry.protein)} g protein`].filter((s): s is string => s !== undefined).join(" · ");

  const spoken = (entry: NutritionEntry, section: MealSection): string =>
    [
      entry.loggedAt ? `logged at ${clock(entry.loggedAt)}` : undefined,
      section.title,
      entry.name,
      NutritionEntry.portion(entry),
      kcal(entry.calories),
      `${whole(entry.protein)} grams of protein`,
    ]
      .filter((s): s is string => s !== undefined)
      .join(", ");

  /** One logged item: when, what it was and which meal, and what it cost. */
  const row = (entry: NutritionEntry, section: MealSection) => (
    <FoodRow
      key={entry.id}
      isSwiped={swiped === entry.id}
      reduceMotion={reduceMotion}
      label={spoken(entry, section)}
      onTap={() => setSheet(swiped === entry.id ? undefined : { kind: "edit", value: entry })}
      onSwipe={(dx) => setSwiped(dx < -24 ? entry.id : undefined)}
      onDelete={() => del(entry)}
      onHold={() => setMenuEntry(entry)}
    >
      <SLAdaptiveRow
        leading={
          <Text {...slBody(SL.Weight.semibold)} numerals color={SL.Ink.secondary} lineLimit={1} minimumScaleFactor={0.8} style={{ width: timeWidth, flexShrink: 0 }}>
            {entry.loggedAt ? clock(entry.loggedAt) : ""}
          </Text>
        }
        main={
          <VStack alignment="leading" spacing={3}>
            <Text {...slLead()} color={SL.Ink.primary} lineLimit={2} style={slLineHeight(1.3, { size: SL.TypeSize.lead })}>
              {entry.name}
            </Text>
            <Text {...slBody()} numerals color={SL.Ink.secondary} lineLimit={2}>
              {slUnbroken(detail(entry))}
            </Text>
          </VStack>
        }
        trailing={
          <span style={{ ...slNumerals, whiteSpace: "nowrap", flexShrink: 0 }}>
            <span style={{ ...slFont(SL.TypeSize.lead, SL.Weight.semibold), color: SL.Ink.primary }}>{whole(entry.calories)}</span>
            <span style={{ ...slFont(SL.TypeSize.meta, SL.Weight.regular), color: SL.Ink.secondary }}> kcal</span>
          </span>
        }
      />
    </FoodRow>
  );

  /** Opens a meal to its items, or folds it back to its one line. */
  const toggle = (meal: Meal) => {
    setSwiped(undefined);
    setOpenMeals((open) => {
      const next = new Set(open);
      if (next.has(meal)) next.delete(meal);
      else next.add(meal);
      return next;
    });
  };

  /** The meal's heading: its icon, name and how many foods, then what it came to. The names are one tap away, whole, rather than cut off here. */
  const mealHeading = (section: MealSection, isOpen: boolean) => {
    const empty = MealSection.isEmpty(section);
    const protein = section.entries.reduce((total, e) => total + e.protein, 0);
    const count = section.entries.length;
    return (
      <HStack spacing={SL.Space.s3} style={{ paddingTop: SL.Space.s2, paddingBottom: SL.Space.s2, minHeight: 56, flex: "1 1 auto", minWidth: 0, textAlign: "left" }}>
        <span aria-hidden style={{ width: 22, flexShrink: 0, display: "grid", placeItems: "center" }}>
          <SFSymbol name={mealSymbol(section.meal)} size={15} weight={600} color={empty ? SL.Ink.tertiary : SL.Ink.secondary} />
        </span>
        <VStack alignment="leading" spacing={1} style={{ flex: "1 1 auto", minWidth: 0 }}>
          <HStack alignment="firstTextBaseline" spacing={SL.Space.s2} style={{ maxWidth: "100%" }}>
            <Text {...slBody(SL.Weight.semibold)} color={SL.Ink.primary}>
              {section.title}
            </Text>
            {count > 0 && (
              <Text {...slMeta()} color={SL.Ink.tertiary} lineLimit={1}>
                {`${count} ${count === 1 ? "food" : "foods"}`}
              </Text>
            )}
          </HStack>
          <Text {...slMeta()} numerals color={SL.Ink.secondary} lineLimit={1} minimumScaleFactor={0.85} style={{ maxWidth: "100%" }}>
            {empty ? "Nothing logged" : `${kcal(section.calories)} · ${whole(protein)} g protein`}
          </Text>
        </VStack>
        {!empty && (
          <span
            aria-hidden
            style={{
              width: 24,
              height: 24,
              borderRadius: "50%",
              display: "grid",
              placeItems: "center",
              flexShrink: 0,
              background: isOpen ? SL.Surface.raised2 : "transparent",
              transform: `rotate(${isOpen ? 180 : 0}deg)`,
              transition: reduceMotion ? "none" : `transform ${SL.Motion.base}s ease-out, background-color ${SL.Motion.base}s ease-out`,
            }}
          >
            <SFSymbol name="chevron.down" size={12} weight={600} color={isOpen ? SL.Ink.primary : SL.Ink.tertiary} />
          </span>
        )}
      </HStack>
    );
  };

  /** What the same meal held the day before, when today's is still empty: the way to eat the same breakfast again in one tap. */
  const yesterdays = (meal: Meal): NutritionEntry[] => {
    const before = history.days[0];
    if (!isToday || before === undefined) return [];
    return NutritionDay.sections(before.summary).find((s) => s.meal === meal)?.entries ?? [];
  };

  const repeatYesterday = (section: MealSection, entries: NutritionEntry[]) => {
    const moment = new Date();
    setNow(moment);
    const stamp = Math.trunc(moment.getTime());
    const again = entries.map((entry, index) =>
      FoodMemory.repeated(entry, { on: moment, meal: section.meal, id: `food-${stamp}-${index}`, loggedAt: moment }),
    );
    addAll(again, section.title);
  };

  const repeatRow = (section: MealSection, entries: NutritionEntry[]) => {
    const total = entries.reduce((sum, e) => sum + e.calories, 0);
    return (
      <SLPress
        scale={0.98}
        aria-label={`Log the same ${section.title.toLowerCase()} as yesterday: ${entries.map((e) => e.name).join(", ")}, ${kcal(total)}`}
        onPress={() => repeatYesterday(section, entries)}
        style={{ display: "flex", alignSelf: "stretch", marginBottom: SL.Space.s1 }}
      >
        <HStack
          spacing={SL.Space.s2}
          style={{
            flex: "1 1 auto",
            minWidth: 0,
            minHeight: SL.Space.hitMin,
            paddingLeft: SL.Space.s4 + 22 + SL.Space.s3,
            paddingRight: SL.Space.s4,
            color: SL.Ink.primary,
          }}
        >
          <SFSymbol name="arrow.counterclockwise" size={12} weight={700} color={SL.Ink.secondary} />
          <Text {...slMeta(SL.Weight.semibold)} color={SL.Ink.primary} lineLimit={1} style={{ flexShrink: 0 }}>
            Same as yesterday
          </Text>
          <Spacer minLength={SL.Space.s2} />
          <Text {...slMeta()} numerals color={SL.Ink.secondary} lineLimit={1} minimumScaleFactor={0.85}>
            {kcal(total)}
          </Text>
        </HStack>
      </SLPress>
    );
  };

  /** A meal, folded to one line until it is tapped open, with its own ⊕; open, its items under it, each one tap from being changed. */
  const mealBlock = (section: MealSection) => {
    const empty = MealSection.isEmpty(section);
    const isOpen = openMeals.has(section.meal);
    const count = section.entries.length;
    const before = empty ? yesterdays(section.meal) : [];
    return (
      <VStack spacing={0} style={{ alignSelf: "stretch", alignItems: "stretch" }}>
        <HStack spacing={SL.Space.s2} style={{ paddingLeft: SL.Space.s4, paddingRight: SL.Space.s2 }}>
          {empty ? (
            <div style={{ flex: "1 1 auto", minWidth: 0, display: "flex" }}>{mealHeading(section, false)}</div>
          ) : (
            <SLPress
              scale={0.98}
              aria-label={`${section.title}, ${kcal(section.calories)}, ${count} ${count === 1 ? "food" : "foods"}. ${isOpen ? "Hides" : "Shows"} its items`}
              aria-expanded={isOpen}
              onPress={() => toggle(section.meal)}
              style={{ flex: "1 1 auto", minWidth: 0, display: "flex" }}
            >
              {mealHeading(section, isOpen)}
            </SLPress>
          )}
          <SLPress scale={0.88} bounces aria-label={`Add to ${section.title.toLowerCase()}`} onPress={() => openAdd(section.meal)} style={{ flexShrink: 0 }}>
            <span style={{ width: SL.Space.hitMin, height: SL.Space.hitMin, display: "grid", placeItems: "center" }}>
              {/* Plain: Log food is the one lime button on this screen. */}
              <span style={{ width: 34, height: 34, borderRadius: "50%", display: "grid", placeItems: "center", background: SL.Surface.raised2 }}>
                <SLGlyph name="plus" size={14} fixed color={SL.Ink.primary} />
              </span>
            </span>
          </SLPress>
        </HStack>
        {before.length > 0 && repeatRow(section, before)}
        {isOpen &&
          section.entries.map((entry) => (
            <div key={entry.id} style={{ position: "relative" }}>
              {row(entry, section)}
              <SLHairline style={{ position: "absolute", top: 0, left: SL.Space.s4, right: 0 }} />
            </div>
          ))}
      </VStack>
    );
  };

  /** The day's four meals, folded: what each came to, with its own ⊕. A tap opens a meal to its items. */
  const mealsSection = (() => {
    return (
      <VStack alignment="leading" spacing={SL.Space.s2} style={{ alignSelf: "stretch" }}>
        {/* Every earlier day, with the hour of each food, one tap away from the meals it is a history of. */}
        <div style={{ display: "flex", alignItems: "center", alignSelf: "stretch", gap: SL.Space.s2, paddingLeft: SL.Space.s1, paddingRight: SL.Space.s1, marginTop: -SL.Space.s2, marginBottom: -SL.Space.s2 }}>
          <Text as="h3" {...slLead()} color={SL.Ink.primary} style={{ flex: "1 1 auto" }}>
            Meals
          </Text>
          <button
            type="button"
            className="sl-pressable"
            onClick={() => setSheet({ kind: "history" })}
            title="Every day you logged, with the time of each food"
            style={{ display: "flex", alignItems: "center", gap: 6, minHeight: SL.Space.hitMin, color: SL.Ink.secondary, background: "transparent", flexShrink: 0, marginLeft: "auto" }}
          >
            <SLGlyph name="clock" size={13} />
            <Text {...slMeta(SL.Weight.semibold)} color={SL.Ink.secondary}>
              History
            </Text>
            <SLGlyph name="chevronRight" size={11} />
          </button>
        </div>
        <VStack spacing={0} style={{ alignSelf: "stretch", alignItems: "stretch", ...slListCard({ radius: SL.Radius.xl }) }}>
          {NutritionDay.sections(shown).map((section, index) => (
            <div key={MealSection.id(section)} style={{ display: "flex", flexDirection: "column", alignItems: "stretch" }}>
              {index > 0 && <SLHairline />}
              {mealBlock(section)}
            </div>
          ))}
        </VStack>
      </VStack>
    );
  })();

  // MARK: - Sheets

  const close = () => setSheet(undefined);
  const presented = sheet ?? lastSheet.current;
  const sheetContent = (() => {
    if (!presented) return null;
    switch (presented.kind) {
      case "add":
        return (
          <AddFoodSheet
            key={sheetID(presented)}
            date={addDate}
            meal={presented.value}
            caloriesLeft={NutritionDay.hasTarget(shown) ? NutritionDay.remaining(shown) : undefined}
            onLog={(entry) => {
              close();
              add(entry);
            }}
            onLogAll={(entries) => {
              close();
              addAll(entries);
            }}
            onClose={close}
          />
        );
      case "edit": {
        const entry = presented.value;
        return (
          <FoodEntrySheet
            key={sheetID(presented)}
            entry={entry}
            onSave={(changed) => {
              close();
              save(changed, entry);
            }}
            onDelete={(removed) => {
              close();
              del(removed);
            }}
            onRelog={(again) => {
              close();
              const moment = new Date();
              setNow(moment);
              add(FoodMemory.repeated(again, { on: moment, meal: Meal.likely({ at: moment }) }));
            }}
          />
        );
      }
      case "recipe": {
        const recipe = presented.value;
        return (
          <RecipeSheet
            key={sheetID(presented)}
            recipe={recipe}
            display={display}
            meal={presented.meal}
            servings={presented.servings}
            caloriesLeft={NutritionDay.hasTarget(shown) ? NutritionDay.remaining(shown) : undefined}
            onLog={(meal, servings) => {
              close();
              const moment = new Date();
              setNow(moment);
              add(Recipe.entry(recipe, { id: foodID(moment), date: moment, meal, servings }));
            }}
            onSave={() => app.saveMeal(savedMealFromRecipe(recipe))}
            onClose={close}
          />
        );
      }
      case "plan":
        return <NutritionPlanSheet key="plan" onClose={close} />;
      case "monthReport":
        return <MonthReportSheet key={sheetID(presented)} month={presented.value} onClose={close} />;
      case "history":
        return (
          <FoodHistorySheet
            key="history"
            onOpen={(key) => {
              close();
              openDay(key);
            }}
            onClose={close}
          />
        );
      case "targets":
        return (
          <TargetsSheet
            key="targets"
            targets={app.targets}
            onSave={(changes) => {
              close();
              void app.record(changes);
            }}
            onClose={close}
          />
        );
    }
  })();

  // The held row's menu.
  const menuActions = (() => {
    const entry = menuEntry;
    if (!entry) return [];
    const favorite = app.isFavorite(entry);
    const actions = [{ title: favorite ? "Remove from favorites" : "Add to favorites", action: () => app.toggleFavorite(entry) }];
    // Logged under the wrong meal: it moves as it is, nothing typed again.
    const current = NutritionDay.sections(shown).find((section) => section.entries.some((e) => e.id === entry.id))?.meal;
    for (const [meal, title] of MealSection.headings) {
      if (meal !== current) actions.push({ title: `Move to ${title.toLowerCase()}`, action: () => move(entry, meal) });
    }
    if (entry.date !== Schedule.dateKey(new Date())) {
      actions.push({
        title: "Log again today",
        action: () => {
          const moment = new Date();
          setNow(moment);
          add(FoodMemory.repeated(entry, { on: moment, meal: Meal.likely({ at: moment }) }));
        },
      });
    }
    return [...actions, { title: "Cancel", role: "cancel" as const }];
  })();

  return (
    <SLTabHeaderPinned header={header}>
      <ScrollView innerRef={scrollRef} style={{ flex: "1 1 0" }}>
        {/* 24 between sections, 8 from a section's head to its card. */}
        <VStack
          alignment="leading"
          spacing={SL.Space.s6}
          style={{ paddingLeft: SL.Space.gutterSession, paddingRight: SL.Space.gutterSession, paddingTop: SL.Metric.tabContentTop, paddingBottom: SL.Space.s6 }}
        >
          {/* Status, then the way to log, then what the day was made of, shortcuts, the week, and last the coaching. */}
          {hero}
          {mealNudge}
          {mealsSection}
          {remindersOffer}
          {mealIdeasSection}
          {ideasSection}
          {weekSection}
          {monthSection}
          {planCard}
        </VStack>
      </ScrollView>
      {/* The undo sits above the tab bar, where a deleted row can be put back without anything being covered. */}
      <div
        role="status"
        aria-live="polite"
        style={{
          flexShrink: 0,
          display: "flex",
          flexDirection: "column",
          paddingLeft: SL.Space.gutterSession,
          paddingRight: SL.Space.gutterSession,
          paddingBottom: toast ? SL.Space.s2 : 0,
          opacity: toast ? 1 : 0,
          transition: `opacity ${SLMotion.duration(SL.Motion.base, { reduceMotion })}s ease-out`,
        }}
      >
        {toast && <SLUndoToast key={toast.id} message={toast.message} onUndo={toast.undo} onDismiss={() => setToast(undefined)} />}
      </div>

      <Sheet isPresented={sheet !== undefined} onDismiss={close}>
        {sheetContent}
      </Sheet>

      <ConfirmationDialog isPresented={menuEntry !== undefined} onDismiss={() => setMenuEntry(undefined)} actions={menuActions} />
    </SLTabHeaderPinned>
  );
}

/** A small tinted label: "On target". */
function flagChip(text: string, ink: string) {
  return (
    <span
      key={text}
      style={{
        ...slFont(SL.TypeSize.micro, SL.Weight.semibold),
        color: ink,
        paddingLeft: SL.Space.s2,
        paddingRight: SL.Space.s2,
        paddingTop: 4,
        paddingBottom: 4,
        borderRadius: SL.Radius.pill,
        background: colorOpacity(ink, 0.14),
        whiteSpace: "nowrap",
        flexShrink: 0,
        lineHeight: 1.25,
      }}
    >
      {text}
    </span>
  );
}

/** Each meal's mark in the list. */
function mealSymbol(meal: Meal): string {
  switch (meal) {
    case Meal.ontbijt:
      return "sunrise.fill";
    case Meal.lunch:
      return "sun.max.fill";
    case Meal.avondeten:
      return "moon.fill";
    default:
      return "carrot.fill";
  }
}

/**
 * A logged row: a plain row rather than a button, so a sideways drag across
 * it offers the delete instead of opening the item. Holding it opens its menu.
 */
function FoodRow({
  isSwiped,
  reduceMotion,
  label,
  onTap,
  onSwipe,
  onDelete,
  onHold,
  children,
}: {
  isSwiped: boolean;
  reduceMotion: boolean;
  label: string;
  onTap: () => void;
  onSwipe: (dx: number) => void;
  onDelete: () => void;
  onHold: () => void;
  children: ReactNode;
}) {
  const start = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const hold = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const held = useRef(false);
  const cancelHold = () => {
    if (hold.current) clearTimeout(hold.current);
    hold.current = undefined;
  };
  return (
    <div style={{ position: "relative", display: "flex", justifyContent: "flex-end", alignItems: "stretch", overflow: "hidden" }}>
      <button
        type="button"
        className="sl-pressable"
        aria-hidden={!isSwiped}
        tabIndex={isSwiped ? 0 : -1}
        onClick={onDelete}
        style={{
          position: "absolute",
          top: 0,
          bottom: 0,
          right: 0,
          ...slFont(SL.TypeSize.body, SL.Weight.semibold),
          color: SL.Signal.loss,
          paddingLeft: SL.Space.s4,
          paddingRight: SL.Space.s4,
          background: "transparent",
          opacity: isSwiped ? 1 : 0,
          transition: `opacity ${SLMotion.duration(SL.Motion.fast, { reduceMotion })}s ease-out`,
        }}
      >
        Delete
      </button>
      <div
        role="button"
        tabIndex={0}
        aria-label={`${label}. Double-tap to change the amount, meal or delete`}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onTap();
          } else if (e.key === "Delete" || e.key === "Backspace") {
            onDelete();
          }
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          cancelHold();
          held.current = true;
          onHold();
        }}
        onPointerDown={(e) => {
          start.current = { x: e.clientX, y: e.clientY, moved: false };
          held.current = false;
          cancelHold();
          hold.current = setTimeout(() => {
            held.current = true;
            onHold();
          }, 500);
        }}
        onPointerMove={(e) => {
          const s = start.current;
          if (!s) return;
          if (Math.hypot(e.clientX - s.x, e.clientY - s.y) > 10) cancelHold();
        }}
        onPointerUp={(e) => {
          cancelHold();
          const s = start.current;
          start.current = null;
          if (!s || held.current) return;
          const dx = e.clientX - s.x;
          const dy = e.clientY - s.y;
          if (Math.hypot(dx, dy) >= 16) {
            s.moved = true;
            if (Math.abs(dx) > Math.abs(dy)) onSwipe(dx);
            return;
          }
          onTap();
        }}
        onPointerCancel={() => {
          cancelHold();
          start.current = null;
        }}
        style={{
          position: "relative",
          width: "100%",
          minHeight: 72,
          paddingLeft: SL.Space.s4,
          paddingRight: SL.Space.s4,
          paddingTop: SL.Space.s3,
          paddingBottom: SL.Space.s3,
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          background: SL.Surface.raised,
          transform: `translateX(${isSwiped ? -swipeReveal : 0}px)`,
          transition: `transform ${SLMotion.duration(SL.Motion.fast, { reduceMotion })}s ease-out`,
          touchAction: "pan-y",
          cursor: "pointer",
          WebkitUserSelect: "none",
          userSelect: "none",
          WebkitTouchCallout: "none",
        }}
      >
        {children}
      </div>
    </div>
  );
}

