// NutritionHomeView.swift — Redesign 1c · Voeding.
//
// A strip of days on top — every day opens and can be added to. Under it the
// day against its goal ("1,240 / 3,100 kcal", the bar, what is left), its
// macros, and the one action. Then the day's four meals, open, each with its
// own ⊕ and its items under it: tapping a row opens the item to change any of
// it; a swipe offers to take it off the day. No meal closes.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { SL, slFont, slNumerals } from "../../design/tokens";
import {
  ConfirmationDialog, HStack, Pressable, ScrollView, Sheet, Spacer, Text, VStack, useAppStorage, useScenePhase,
} from "../../design/swiftui";
import { SFSymbol } from "../../design/SFSymbol";
import { SLPrimaryButton, SLMotion, colorOpacity, spring } from "../../design/SetlineTokens";
import { useReduceMotion } from "../../design/support";
import { slFixed, slLineHeight } from "../../design/SLDynamicType";
import { SLSound } from "../../design/SLSound";
import { SLFoodPhoto } from "../../design/components/SLFoodPhoto";
import { SLGlyph } from "../../design/components/SLGlyph";
import { SLHairline, slBody, slLead, slMeta } from "../../design/components/SLText";
import {
  SLAdaptiveRow, SLBar, SLDateText, SLHeaderButton, SLOverline, SLSectionHead, SLTabHeader, SLTabHeaderPinned, slUnbroken,
} from "../../design/components/SLPieces";
import { SLPress } from "../../design/components/SLPress";
import { SLUndoToast } from "../../design/components/SLUndoToast";
import { useApp } from "../../data/AppState";
import { NumberDisplay } from "../../core/Engine/NumberDisplay";
import { Schedule } from "../../core/Engine/Schedule";
import { FoodIdea, FoodIdeas } from "../../core/Nutrition/FoodIdeas";
import { FavoriteFood } from "../../core/Nutrition/FoodLookup";
import { FoodMemory } from "../../core/Nutrition/FoodMemory";
import { Macro, Meal, MealSection, NutritionDay, NutritionEntry } from "../../core/Nutrition/NutritionDay";
import { NutritionHistory, NutritionHistory_Day } from "../../core/Nutrition/NutritionHistory";
import { GoalCheck, MealWindow } from "../../core/Progress/WeightGoal";
import { BodyProgress } from "../../core/Progress/BodyProgress";
import { formatEnUS, startOfDay } from "../../core/Support/calendar";
import { deepEqual, rounded, uuid } from "../../core/Support/swift";
import { GoalCheckCard, GoalPreference, NutritionReminders } from "../Progress/GoalViews";
import { TargetsSheet } from "../Account/TargetsSheet";
import { AddFoodSheet } from "./AddFoodSheet";
import { FoodEntrySheet } from "./FoodEntrySheet";
import { BodyProfilePreference, NutritionPlan, NutritionPlanCard, NutritionPlanSheet } from "./PlanViews";

/** `NutritionHomeView.Sheet` — one sheet at a time. */
export type NutritionHomeView_Sheet =
  | { kind: "add"; value: Meal }
  | { kind: "edit"; value: NutritionEntry }
  | { kind: "targets" }
  | { kind: "plan" };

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
  }
};

interface Toast {
  id: string;
  message: string;
  undo?: () => void;
}

/** A day's kcal as the strip says it: the number, its colour, in words, and the gauge under it. */
interface DayKcal {
  text: string;
  ink: string;
  spoken: string;
  /** How full the gauge under the number is, 0…1. */
  fill?: number;
  /** Its colour; undefined leaves the gauge out. */
  gauge?: string;
}

/**
 * Where the day on screen stands against its kcal goal. Within 100 kcal of it,
 * either way, is on it — the strip and the week count read it the same way.
 * Today is still being eaten, so it is never short.
 */
type KcalFit = "noGoal" | "open" | "reached" | "over" | "short";

const swipeReveal = 112;
/** 48 in the design; it has to grow with the text or "12:45" is cut. */
const timeWidth = 48;

/** "12:45" — the hour it was logged, as the clock had it. */
function clock(date: Date): string {
  return formatEnUS(date, "HH:mm");
}

const foodID = (moment: Date) => `food-${Math.trunc(moment.getTime())}`;

/** How far back the strip reaches: five weeks. */
const daysBack = 35;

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

  const day: NutritionDay = app.nutrition({ on: now });
  const sections = NutritionDay.sections(day);
  /** What the hour suggests. The sheet opens there, one tap from any other meal. */
  const likely: Meal = Meal.likely({ at: now });

  /** Five weeks back, for the strip. */
  const history: NutritionHistory = app.nutritionHistory({ days: daysBack, before: now });
  const isToday = diaryDay === undefined;
  /** The picked earlier day, when one is picked. */
  const shownPast: NutritionHistory_Day | undefined =
    diaryDay === undefined ? undefined : history.days.find((d) => NutritionHistory_Day.id(d) === diaryDay);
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
    show(`${entry.name} added to ${mealName(entry).toLowerCase()}`, () => {
      void app.removeFood({ id: entry.id });
    });
  };

  /** A meal scan's items, in one go, with one undo for all of them. */
  const addAll = (given: NutritionEntry[]) => {
    const entries = given.map(stamped);
    if (entries.length === 0) return;
    void (async () => {
      for (const entry of entries) await app.log({ food: entry });
    })();
    SLSound.play("pop");
    show(entries.length === 1 ? `${entries[0].name} added` : `${entries.length} items added`, () => {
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

  const kcalFit: KcalFit = (() => {
    const target = shown.targets?.calories;
    if (!NutritionDay.hasTarget(shown) || target === undefined) return "noGoal";
    const gap = shown.calories - target;
    if (gap > NutritionHistory.calorieBand) return "over";
    if (gap >= -NutritionHistory.calorieBand) return "reached";
    return isToday ? "open" : "short";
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
  const mealNudge = (() => {
    if (!isToday) return null;
    const missing = MealWindow.missing({ entries: app.nutritionEntries, now });
    if (missing) {
      return (
        <HStack
          spacing={SL.Space.s3}
          style={{
            alignSelf: "stretch",
            padding: SL.Space.s3,
            background: SL.Surface.raised,
            borderRadius: SL.Radius.lg,
            boxShadow: `inset 0 0 0 1px ${colorOpacity(SL.Signal.attention, 0.35)}`,
          }}
        >
          <div style={{ width: 36, height: 36, flexShrink: 0, borderRadius: "50%", background: colorOpacity(SL.Signal.attention, 0.14), display: "grid", placeItems: "center" }}>
            <SFSymbol name="bell.badge.fill" size={16} weight={600} color={SL.Signal.attention} />
          </div>
          <VStack alignment="leading" spacing={1} style={{ flex: "0 1 auto" }}>
            <Text {...slBody(SL.Weight.semibold)} color={SL.Ink.primary}>
              {`${missing.label} isn't logged yet`}
            </Text>
            <Text {...slMeta()} color={SL.Ink.secondary}>
              Log it now, or any time later — no meal closes.
            </Text>
          </VStack>
          <Spacer minLength={SL.Space.s2} />
          <SLPress
            scale={0.94}
            aria-label={`Log ${missing.label.toLowerCase()}`}
            onPress={() => {
              setNow(new Date());
              setSheet({ kind: "add", value: missing.meal });
            }}
            style={{ flexShrink: 0 }}
          >
            <span
              style={{
                ...slFont(SL.TypeSize.body, SL.Weight.semibold),
                color: SL.Signal.onAction,
                display: "flex",
                alignItems: "center",
                paddingLeft: SL.Space.s4,
                paddingRight: SL.Space.s4,
                minHeight: 36,
                borderRadius: SL.Radius.pill,
                background: SL.Signal.action,
              }}
            >
              Log
            </span>
          </SLPress>
        </HStack>
      );
    }
    if (!mealReminders && !remindersOffered) {
      return (
        <HStack alignment="top" spacing={SL.Space.s3} style={{ alignSelf: "stretch", padding: SL.Space.s3, background: SL.Surface.raised, borderRadius: SL.Radius.lg }}>
          <div style={{ width: 36, height: 36, flexShrink: 0, borderRadius: "50%", background: SL.Signal.actionTint, display: "grid", placeItems: "center" }}>
            <SFSymbol name="bell.fill" size={15} weight={600} color={SL.Signal.action} />
          </div>
          <VStack alignment="leading" spacing={SL.Space.s2} style={{ flex: "0 1 auto" }}>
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
              <SLPress
                scale={0.94}
                onPress={() => {
                  void (async () => {
                    if (await NutritionReminders.requestPermission()) {
                      setMealReminders(true);
                      setRemindersOffered(true);
                      await NutritionReminders.update(app);
                    } else {
                      setRemindersDenied(true);
                    }
                  })();
                }}
              >
                <span
                  style={{
                    ...slFont(SL.TypeSize.body, SL.Weight.semibold),
                    color: SL.Signal.onAction,
                    display: "flex",
                    alignItems: "center",
                    paddingLeft: SL.Space.s4,
                    paddingRight: SL.Space.s4,
                    minHeight: 36,
                    borderRadius: SL.Radius.pill,
                    background: SL.Signal.action,
                  }}
                >
                  {remindersDenied ? "Try again" : "Turn on"}
                </span>
              </SLPress>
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

  /** Protein against its target, as a ring where Training keeps Tally. Full, it turns into a check. */
  const ringRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (proteinPops === 0 || !ringRef.current?.animate) return;
    ringRef.current.animate(
      [{ transform: "scale(1)" }, { transform: "scale(1.18)", offset: 0.31 }, { transform: "scale(1)" }],
      { duration: 580, easing: "cubic-bezier(.3,1.4,.5,1)" },
    );
  }, [proteinPops]);

  const proteinRing = (() => {
    const fraction = Math.min(1, proteinEaten / Math.max(proteinTarget, 1));
    const percent = rounded(fraction * 100);
    const r = 30;
    const length = 2 * Math.PI * r;
    return (
      <div
        ref={ringRef}
        role="img"
        aria-label={proteinMet ? "Protein goal hit" : `${percent} percent of your protein`}
        style={{ position: "relative", width: 60, height: 60, flexShrink: 0, display: "grid", placeItems: "center" }}
      >
        <svg aria-hidden width={60} height={60} viewBox="0 0 60 60" style={{ position: "absolute", inset: 0, overflow: "visible" }}>
          <circle cx={30} cy={30} r={r} fill="none" stroke={colorOpacity(SL.Signal.action, 0.14)} strokeWidth={6} />
          <circle
            cx={30}
            cy={30}
            r={r}
            fill="none"
            stroke={SL.Signal.action}
            strokeWidth={6}
            strokeLinecap="round"
            strokeDasharray={`${length * fraction} ${length}`}
            transform="rotate(-90 30 30)"
            style={{ transition: reduceMotion ? "none" : `stroke-dasharray ${spring(0.8, 0.8)} 0.2s` }}
            opacity={fraction > 0 ? 1 : 0}
          />
        </svg>
        {proteinMet ? (
          <SLGlyph name="check" size={20} fixed color={SL.Signal.action} style={{ position: "relative" }} />
        ) : (
          <VStack spacing={0} style={{ position: "relative" }}>
            <span style={{ ...slFixed(14, SL.Weight.bold), ...slNumerals, color: SL.Ink.primary, lineHeight: 1.2 }}>{`${percent}%`}</span>
            <span style={{ ...slFixed(9, SL.Weight.medium), color: SL.Ink.secondary, lineHeight: 1.2 }}>protein</span>
          </VStack>
        )}
      </div>
    );
  })();

  /** "1,860 kcal left" today; on a day that ended, how it ended: on the goal, over it or short of it. */
  const leftLine = (() => {
    const remaining = NutritionDay.remaining(shown);
    switch (kcalFit) {
      case "noGoal": return "Set a daily goal";
      case "over": return `${whole(over)} kcal over`;
      case "short": return `${whole(remaining)} kcal short`;
      case "open": return `${whole(remaining)} kcal left`;
      case "reached":
        // Within 100 of the goal; the big number above says by how much.
        return isToday && remaining > 0 ? `${whole(remaining)} kcal left` : "Goal reached";
    }
  })();

  /** Lime while the goal is in reach or reached, amber over it, plain when a day ended short of it. */
  const leftInk = kcalFit === "over" ? SL.Signal.attention : kcalFit === "short" || kcalFit === "noGoal" ? SL.Ink.secondary : SL.Signal.action;

  const proteinLine = (() => {
    if (proteinTarget <= 0) return undefined;
    if (proteinMet) return "Protein goal hit";
    const left = whole(Math.max(0, proteinTarget - proteinEaten));
    return isToday ? `${left} g protein to go` : `${left} g protein short`;
  })();

  /**
   * Today: the meal the clock suggests. Another day: its first empty meal,
   * since that is most likely what was forgotten.
   */
  const heroMeal: Meal = isToday
    ? likely === Meal.preWorkout
      ? Meal.snack
      : likely
    : (NutritionDay.sections(shown).find((s) => MealSection.isEmpty(s))?.meal ?? Meal.snack);

  const heroAction = (() => {
    if (!isToday) return `Add to ${formatEnUS(selectedDate, "EEEE")}`;
    // "Log lunch" until lunch has something in it; then what the tap does is add to it.
    const section = sections.find((s) => s.meal === heroMeal);
    return section !== undefined && !MealSection.isEmpty(section) ? `Add to ${Meal.spoken(heroMeal)}` : `Log ${Meal.spoken(heroMeal)}`;
  })();

  /** Which day the card is about, and the way back to today from another. */
  const heroEyebrow = (
    <HStack spacing={SL.Space.s2} style={{ alignSelf: "stretch", minHeight: 32 }}>
      <Text size={SL.TypeSize.micro} weight={SL.Weight.semibold} tracking={SL.TypeSize.micro * 0.08} color={SL.Ink.secondary} lineLimit={1}>
        {isToday ? "TODAY" : formatEnUS(selectedDate, "EEEE d MMM").toUpperCase()}
      </Text>
      {shownPast !== undefined && NutritionHistory_Day.onTarget(shownPast) && flagChip("On target", SL.Signal.recovery)}
      <Spacer minLength={0} />
      {!isToday && (
        <Pressable
          onPress={() => setDiaryDay(undefined)}
          style={{
            ...slFont(SL.TypeSize.meta, SL.Weight.semibold),
            color: SL.Signal.action,
            minHeight: 32,
            display: "inline-flex",
            alignItems: "center",
            gap: 2,
            background: "transparent",
            flexShrink: 0,
          }}
        >
          Back to today
          <SLGlyph name="chevronRight" size={11} fixed />
        </Pressable>
      )}
    </HStack>
  );

  /** The macros as Training's stat row: a number over a word, a thin bar under each against its target, hairlines between. */
  const macroRow = (
    <HStack alignment="top" spacing={0} style={{ alignSelf: "stretch" }}>
      {Macro.allCases.map((macro, index) => {
        const total = NutritionDay.total(shown, { of: macro });
        const target = NutritionDay.target(shown, { for: macro });
        const isOver = target > 0 && total > target;
        return (
          <HStack
            key={macro}
            spacing={0}
            role="group"
            aria-label={
              target > 0
                ? `${Macro.label(macro)}, ${whole(total)} of ${whole(target)} grams`
                : `${Macro.label(macro)}, ${whole(total)} grams`
            }
            style={{ flex: "1 1 0", minWidth: 0 }}
          >
            {index > 0 && <div aria-hidden style={{ width: SL.Metric.border, height: 46, background: SL.Surface.hairline, marginRight: SL.Space.s4, flexShrink: 0 }} />}
            <VStack alignment="leading" spacing={4} style={{ flex: "1 1 0", minWidth: 0 }}>
              <HStack alignment="firstTextBaseline" spacing={1} style={{ ...slNumerals, whiteSpace: "nowrap", maxWidth: "100%" }}>
                <Text size={SL.TypeSize.title} weight={SL.Weight.semibold} color={isOver ? SL.Signal.attention : SL.Ink.primary} numerals lineLimit={1} minimumScaleFactor={0.75}>
                  {whole(total)}
                </Text>
                <Text {...slMeta()} color={SL.Ink.secondary} numerals lineLimit={1} minimumScaleFactor={0.75} style={{ whiteSpace: "pre" }}>
                  {target > 0 ? `/${whole(target)} g` : " g"}
                </Text>
              </HStack>
              <Text {...slMeta()} color={SL.Ink.secondary}>
                {Macro.label(macro).toLowerCase()}
              </Text>
              {target > 0 && (
                <SLBar
                  fraction={NutritionDay.fraction(shown, { of: macro })}
                  height={4}
                  fill={isOver ? SL.Signal.attention : colorOpacity(SL.Signal.action, [1, 0.6, 0.4][Math.min(index, 2)])}
                  style={{ marginRight: SL.Space.s3 }}
                />
              )}
            </VStack>
          </HStack>
        );
      })}
    </HStack>
  );

  /**
   * The day against its goal, as people read a fuel gauge: what was eaten
   * over the goal ("1,240 / 3,100 kcal"), the bar between them, and what is
   * left under it. Protein is the goal the day is won by — the ring beside
   * the number fills toward it, and meeting it lights the card.
   */
  const hero = (() => {
    const target = shown.targets?.calories ?? 0;
    const eaten = shown.calories;
    const isOver = kcalFit === "over";
    const hasTarget = NutritionDay.hasTarget(shown);
    return (
      <VStack
        alignment="leading"
        spacing={0}
        style={{
          alignSelf: "stretch",
          padding: SL.Space.s5,
          borderRadius: 28,
          overflow: "hidden",
          background: `radial-gradient(circle ${proteinMet ? 380 : 280}px at 100% 0%, ${colorOpacity(SL.Signal.action, proteinMet ? 0.24 : 0.1)}, rgba(0,0,0,0)), ${SL.Surface.raised}`,
          boxShadow: [
            `inset 0 0 0 ${SL.Metric.border}px ${proteinMet ? colorOpacity(SL.Signal.action, 0.45) : colorOpacity(SL.Surface.hairlineStrong, 0.6)}`,
            proteinMet ? `0 0 24px ${colorOpacity(SL.Signal.action, 0.14)}` : "0 0 24px rgba(0,0,0,0)",
          ].join(", "),
          transition: reduceMotion ? "none" : "box-shadow 0.4s ease-in-out, background 0.4s ease-in-out",
        }}
      >
        {heroEyebrow}

        <HStack spacing={SL.Space.s3} style={{ alignSelf: "stretch", paddingTop: SL.Space.s1 }}>
          <Pressable
            onPress={() => setSheet({ kind: "targets" })}
            aria-label={`${hasTarget ? `${whole(eaten)} of ${kcal(target)} eaten` : `${kcal(eaten)} eaten`}. ${leftLine}. Opens your daily targets`}
            style={{ flex: "1 1 0", minWidth: 0, display: "flex", alignItems: "baseline", gap: 6, background: "transparent", textAlign: "left" }}
          >
            <Text
              size={52}
              weight={SL.Weight.bold}
              tracking={-1.5}
              numerals
              color={isOver ? SL.Signal.attention : SL.Ink.primary}
              lineLimit={1}
              minimumScaleFactor={0.6}
              style={{ flexShrink: 1, lineHeight: 1.15 }}
            >
              {whole(eaten)}
            </Text>
            <Text {...slLead(SL.Weight.medium)} numerals color={SL.Ink.secondary} lineLimit={1} minimumScaleFactor={0.7} style={{ flexShrink: 1 }}>
              {hasTarget ? `/ ${whole(target)} kcal` : "kcal eaten"}
            </Text>
            <Spacer minLength={0} />
          </Pressable>
          {proteinTarget > 0 && proteinRing}
        </HStack>

        {hasTarget && (
          <SLBar
            fraction={NutritionDay.consumed(shown)}
            height={8}
            fill={isOver ? SL.Signal.attention : kcalFit === "short" ? SL.Ink.secondary : SL.Signal.action}
            style={{ marginTop: SL.Space.s3, alignSelf: "stretch" }}
          />
        )}

        <HStack spacing={SL.Space.s2} style={{ alignSelf: "stretch", marginTop: SL.Space.s2 }}>
          <Text
            {...slBody(SL.Weight.semibold)}
            numerals
            color={leftInk}
            lineLimit={1}
            minimumScaleFactor={0.8}
          >
            {leftLine}
          </Text>
          <Spacer minLength={SL.Space.s2} />
          {proteinLine !== undefined && (
            <HStack spacing={4} style={{ color: proteinMet ? SL.Signal.action : SL.Ink.secondary, flexShrink: 0 }}>
              {proteinMet && <SLGlyph name="check" size={12} />}
              <Text {...slMeta(SL.Weight.semibold)} numerals lineLimit={1} color={proteinMet ? SL.Signal.action : SL.Ink.secondary}>
                {proteinLine}
              </Text>
            </HStack>
          )}
        </HStack>

        <div
          aria-hidden
          style={{
            height: SL.Metric.border,
            background: proteinMet ? colorOpacity(SL.Signal.action, 0.18) : SL.Surface.hairline,
            marginLeft: -SL.Space.s5,
            marginRight: -SL.Space.s5,
            marginTop: SL.Space.s5,
            marginBottom: SL.Space.s5,
            alignSelf: "stretch",
          }}
        />

        {macroRow}

        <div style={{ alignSelf: "stretch", display: "flex", flexDirection: "column", marginTop: SL.Space.s5 }}>
          <SLPrimaryButton
            aria-label={`${heroAction}. Opens on ${Meal.spoken(heroMeal)}`}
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

  /** A quick add in one line: a small photo, the name and what it brings, and the add. */
  const quickPill = (id: string, name: string, detail: string, art: ReactNode, entry: (moment: Date) => NutritionEntry) => {
    const justAdded = addedIdea === id;
    return (
      <SLPress
        key={id}
        aria-label={`${name}, ${detail}. Adds it to ${Meal.spoken(likely)}${isToday ? "" : " on this day"}`}
        onPress={() => {
          const moment = new Date();
          setNow(moment);
          add(entry(moment));
          setAddedIdea(id);
          setTimeout(() => {
            if (addedRef.current === id) setAddedIdea(undefined);
          }, 1400);
        }}
        style={{ textAlign: "left" }}
      >
        <HStack
          spacing={SL.Space.s3}
          style={{
            width: 250,
            height: 56,
            paddingLeft: 10,
            paddingRight: SL.Space.s2,
            background: SL.Surface.raised,
            borderRadius: SL.Radius.lg,
            boxShadow: `inset 0 0 0 ${SL.Metric.border}px ${justAdded ? colorOpacity(SL.Signal.action, 0.5) : SL.Surface.hairline}`,
            transition: reduceMotion ? "none" : `box-shadow ${spring(0.3, 0.7)}`,
          }}
        >
          {art}
          <VStack alignment="leading" spacing={1} style={{ flex: "0 1 auto", minWidth: 0 }}>
            <Text {...slBody(SL.Weight.semibold)} color={SL.Ink.primary} lineLimit={1} style={{ maxWidth: "100%" }}>
              {name}
            </Text>
            <Text size={SL.TypeSize.micro} weight={SL.Weight.regular} numerals color={SL.Ink.secondary} lineLimit={1} style={{ maxWidth: "100%" }}>
              {detail}
            </Text>
          </VStack>
          <Spacer minLength={SL.Space.s1} />
          <div
            style={{
              width: 28,
              height: 28,
              flexShrink: 0,
              borderRadius: "50%",
              display: "grid",
              placeItems: "center",
              background: justAdded ? SL.Signal.action : SL.Surface.raised2,
              transition: reduceMotion ? "none" : `background-color ${spring(0.3, 0.7)}`,
            }}
          >
            <SLGlyph name={justAdded ? "check" : "plus"} size={12} fixed color={justAdded ? SL.Signal.onAction : SL.Signal.action} />
          </div>
        </HStack>
      </SLPress>
    );
  };

  /**
   * Everyday foods with their photo, one tap to log at the meal the clock
   * suggests. Protein-dense ones lead while protein is what is missing.
   */
  const ideasSection = (() => {
    const proteinLeft = Math.max(0, proteinTarget - proteinEaten);
    const ideas = FoodIdeas.ordered({ proteinLeft });
    const favorites = app.foodFavorites;
    return (
      <VStack alignment="leading" spacing={SL.Space.s2} style={{ alignSelf: "stretch" }}>
        <SLSectionHead title="Quick adds" meta={favorites.length > 0 ? "favorites first" : proteinLeft > 0 ? "high protein first" : undefined} />
        {/* Two short rows rather than one row of tall cards: a quick add is one tap, and should look like one. */}
        <ScrollView axis="horizontal" style={{ marginLeft: -SL.Space.gutterSession, marginRight: -SL.Space.gutterSession, alignSelf: "stretch" }}>
          <div
            style={{
              display: "grid",
              gridAutoFlow: "column",
              gridTemplateRows: "56px 56px",
              gridAutoColumns: 250,
              columnGap: SL.Space.s2,
              rowGap: SL.Space.s2,
              paddingLeft: SL.Space.gutterSession,
              paddingRight: SL.Space.gutterSession,
              width: "max-content",
            }}
          >
            {favorites.map((favorite) =>
              quickPill(
                `fav-${FavoriteFood.id(favorite)}`,
                favorite.name,
                `${whole(favorite.protein)} g protein · ${whole(favorite.calories)}`,
                <div style={{ width: 36, height: 36, flexShrink: 0, borderRadius: "50%", background: SL.Signal.actionTint, display: "grid", placeItems: "center" }}>
                  <SFSymbol name="star.fill" size={13} weight={600} color={SL.Signal.action} />
                </div>,
                (moment) => FavoriteFood.entry(favorite, { id: foodID(moment), on: isToday ? moment : selectedDate, meal: Meal.likely({ at: moment }) }),
              ),
            )}
            {ideas.map((idea) =>
              quickPill(
                idea.id,
                idea.name,
                `${whole(FoodIdea.protein(idea))} g protein · ${whole(FoodIdea.calories(idea))}`,
                <div style={{ position: "relative", width: 36, height: 36, flexShrink: 0, borderRadius: "50%", overflow: "hidden" }}>
                  <SLFoodPhoto source={{ kind: "asset", value: idea.imageName }} cornerRadius={18} style={{ width: 36, height: 36, filter: "saturate(0.7)" }} />
                  <div style={{ position: "absolute", inset: 0, borderRadius: "50%", boxShadow: `inset 0 0 0 1px ${SL.Surface.hairlineStrong}` }} />
                </div>,
                (moment) => FoodIdea.entry(idea, { id: foodID(moment), date: isToday ? moment : selectedDate, meal: Meal.likely({ at: moment }) }),
              ),
            )}
          </div>
        </ScrollView>
      </VStack>
    );
  })();

  // MARK: - The days

  const stripRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    // reader.scrollTo("today", anchor: .trailing)
    const el = stripRef.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, []);
  // Back to today scrolls the strip back to it.
  useEffect(() => {
    const el = stripRef.current;
    if (diaryDay !== undefined || !el) return;
    el.scrollTo({ left: el.scrollWidth, behavior: reduceMotion ? "auto" : "smooth" });
  }, [diaryDay]); // eslint-disable-line react-hooks/exhaustive-deps

  /**
   * What a day came to: its kcal under the date, and under that a small gauge,
   * the hero's bar in miniature. Full and lime when the day landed within 100
   * kcal of the goal, full and amber when it went more than 100 over,
   * part-filled and grey when it fell more than 100 short — how far it got.
   * Lime is kept for the days that made it, so a good week reads as a row of
   * lime and a bad day stands out of it. Today is still being eaten, so its
   * gauge only fills, in white. A dash when nothing was logged.
   */
  const dayKcal = (summary: NutritionDay, flags: readonly string[], isToday: boolean): DayKcal => {
    if (summary.entries.length === 0) return { text: "–", ink: SL.Ink.tertiary, spoken: "Nothing logged" };
    const text = whole(summary.calories);
    const target = summary.targets?.calories;
    if (!NutritionDay.hasTarget(summary) || target === undefined || !(target > 0)) return { text, ink: SL.Ink.secondary, spoken: `${text} kcal` };
    const reached = Math.min(1, summary.calories / target);
    if (isToday) return { text, ink: SL.Ink.primary, spoken: `${text} kcal so far`, fill: reached, gauge: colorOpacity(SL.Ink.primary, 0.75) };
    const gap = whole(Math.round(Math.abs(summary.calories - target)));
    if (flags.includes("overCalories")) return { text, ink: SL.Signal.attention, spoken: `${text} kcal, ${gap} over your goal`, fill: 1, gauge: SL.Signal.attention };
    if (flags.includes("underCalories")) return { text, ink: SL.Ink.secondary, spoken: `${text} kcal, ${gap} short of your goal`, fill: reached, gauge: SL.Ink.secondary };
    return { text, ink: SL.Ink.primary, spoken: `${text} kcal, on your goal`, fill: 1, gauge: SL.Signal.action };
  };

  /** The day's gauge: a short track and how far the day filled it. */
  const dayGauge = (mark: DayKcal) => {
    const width = 26;
    const fill = mark.fill ?? 0;
    return (
      <span aria-hidden style={{ position: "relative", display: "block", width, height: 3, marginTop: 2, borderRadius: SL.Radius.pill, background: mark.gauge === undefined ? "transparent" : "rgba(255,255,255,0.08)", flexShrink: 0 }}>
        {mark.gauge !== undefined && fill > 0 && (
          <span style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: Math.max(3, width * fill), borderRadius: SL.Radius.pill, background: mark.gauge }} />
        )}
      </span>
    );
  };

  const dayChip = (date: Date, key: string | undefined, mark: DayKcal, logged: boolean) => {
    const isSelected = diaryDay === key;
    return (
      <SLPress
        key={key ?? "today"}
        scale={0.94}
        aria-label={`${key === undefined ? "Today" : formatEnUS(date, "EEEE, MMMM d")}, ${mark.spoken}`}
        aria-pressed={isSelected}
        onPress={() => setDiaryDay(key)}
        style={{ flexShrink: 0 }}
      >
        <VStack
          spacing={3}
          style={{
            width: key === undefined ? 52 : 46,
            height: 76,
            paddingLeft: 2,
            paddingRight: 2,
            justifyContent: "center",
            borderRadius: SL.Radius.md,
            background: isSelected ? SL.Surface.raised2 : "transparent",
            boxShadow: `inset 0 0 0 1px ${isSelected ? SL.Surface.hairlineStrong : "transparent"}`,
            transition: `background-color ${SL.Motion.base}s ease-out, box-shadow ${SL.Motion.base}s ease-out`,
          }}
        >
          <Text size={SL.TypeSize.micro} weight={SL.Weight.medium} color={isSelected ? SL.Ink.primary : SL.Ink.secondary} lineLimit={1}>
            {key === undefined ? "Today" : formatEnUS(date, "EEE")}
          </Text>
          <Text size={SL.TypeSize.lead} weight={SL.Weight.semibold} numerals color={isSelected || logged ? SL.Ink.primary : SL.Ink.secondary}>
            {formatEnUS(date, "d")}
          </Text>
          <span aria-hidden style={{ ...slFixed(11, SL.Weight.semibold), ...slNumerals, color: mark.ink, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "clip", maxWidth: "100%" }}>
            {mark.text}
          </span>
          {dayGauge(mark)}
        </VStack>
      </SLPress>
    );
  };

  /**
   * Five weeks and today, today on the right: the weekday, the date, and what
   * the day came to. Every day opens, and every day can be added to and
   * corrected.
   */
  const dayStrip = (() => {
    const past = [...history.days].reverse();
    // It runs to the card's edges, so the days scroll under them.
    const inset = SL.Space.s5;
    return (
      <ScrollView
        axis="horizontal"
        innerRef={stripRef}
        style={{ marginLeft: -inset, marginRight: -inset, alignSelf: "stretch" }}
      >
        <HStack spacing={SL.Space.s1} style={{ paddingLeft: inset, paddingRight: inset, width: "max-content" }}>
          {past.map((d) =>
            dayChip(d.date, NutritionHistory_Day.id(d), dayKcal(d.summary, d.flags, false), NutritionHistory_Day.isLogged(d)),
          )}
          {dayChip(now, undefined, dayKcal(day, [], true), day.entries.length > 0)}
        </HStack>
      </ScrollView>
    );
  })();

  /**
   * "This week · 2 of 3 on target": the days of this week before today,
   * Monday first like Training's week. Today is still being eaten, so it is
   * not counted yet. Without targets it counts the days logged instead.
   */
  const weekOverline = (() => {
    const today = startOfDay(now);
    const keys = new Set(Schedule.mondayFirstWeek({ containing: now }).filter((d) => d < today).map((d) => Schedule.dateKey(d)));
    const past = history.days.filter((d) => keys.has(NutritionHistory_Day.id(d)));
    // On target is the kcal goal, as the strip's numbers show it and the
    // fortnight line counts it.
    const onKcalGoal = (d: (typeof past)[number]) =>
      NutritionHistory_Day.isLogged(d) && NutritionDay.hasTarget(d.summary)
      && !d.flags.includes("overCalories") && !d.flags.includes("underCalories");
    const counted = app.targets === undefined
      ? past.filter(NutritionHistory_Day.isLogged).length
      : past.filter(onKcalGoal).length;
    const text = past.length === 0 ? "This week"
      : app.targets === undefined ? `This week · ${counted} of ${past.length} logged`
      : `This week · ${counted} of ${past.length} on target`;
    return <SLOverline text={text} color={past.length > 0 && counted === past.length ? SL.Signal.action : SL.Ink.secondary} />;
  })();

  /** The week under the day, as Training has it: how this week went so far, then five weeks of days to open, today on the right. */
  const daysCard = (
    <div style={{ position: "relative", alignSelf: "stretch", borderRadius: SL.Radius.xl, background: SL.Surface.raised }}>
      <div style={{ borderRadius: SL.Radius.xl, overflow: "hidden" }}>
        <VStack alignment="leading" spacing={SL.Space.s3} style={{ paddingLeft: SL.Space.s5, paddingRight: SL.Space.s5, paddingTop: SL.Space.s4, paddingBottom: SL.Space.s3 }}>
          {weekOverline}
          {dayStrip}
        </VStack>
      </div>
      <div aria-hidden style={{ position: "absolute", inset: 0, borderRadius: SL.Radius.xl, border: `${SL.Metric.border}px solid ${SL.Surface.hairline}`, pointerEvents: "none" }} />
    </div>
  );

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

  /** The meal's heading: its icon, name and totals, and while it is folded a line of what was in it. */
  const mealHeading = (section: MealSection, isOpen: boolean) => {
    const empty = MealSection.isEmpty(section);
    const protein = section.entries.reduce((total, e) => total + e.protein, 0);
    return (
      <HStack spacing={SL.Space.s3} style={{ paddingTop: SL.Space.s2, paddingBottom: SL.Space.s2, minHeight: 60, flex: "1 1 auto", minWidth: 0, textAlign: "left" }}>
        <div
          aria-hidden
          style={{
            width: 34,
            height: 34,
            flexShrink: 0,
            borderRadius: "50%",
            display: "grid",
            placeItems: "center",
            background: empty ? SL.Surface.raised2 : SL.Signal.actionTint,
          }}
        >
          <SFSymbol name={mealSymbol(section.meal)} size={14} weight={600} color={empty ? SL.Ink.tertiary : SL.Signal.action} />
        </div>
        <VStack alignment="leading" spacing={1} style={{ flex: "1 1 auto", minWidth: 0 }}>
          <Text {...slBody(SL.Weight.semibold)} color={SL.Ink.primary}>
            {section.title}
          </Text>
          <Text {...slMeta()} numerals color={SL.Ink.secondary} lineLimit={1} style={{ maxWidth: "100%" }}>
            {empty ? "Nothing logged" : `${kcal(section.calories)} · ${whole(protein)} g protein`}
          </Text>
          {!empty && !isOpen && (
            <Text {...slMeta()} color={SL.Ink.tertiary} lineLimit={1} style={{ maxWidth: "100%" }}>
              {section.entries.map((e) => e.name).join(", ")}
            </Text>
          )}
        </VStack>
        {!empty && (
          <span
            aria-hidden
            style={{
              display: "grid",
              placeItems: "center",
              flexShrink: 0,
              transform: `rotate(${isOpen ? 180 : 0}deg)`,
              transition: reduceMotion ? "none" : `transform ${SL.Motion.base}s ease-out`,
            }}
          >
            <SFSymbol name="chevron.down" size={12} weight={600} color={SL.Ink.tertiary} />
          </span>
        )}
      </HStack>
    );
  };

  /** A meal, folded to one line until it is tapped open, with its own ⊕; open, its items under it, each one tap from being changed. */
  const mealBlock = (section: MealSection) => {
    const empty = MealSection.isEmpty(section);
    const isOpen = openMeals.has(section.meal);
    const count = section.entries.length;
    return (
      <VStack spacing={0} style={{ alignSelf: "stretch", alignItems: "stretch" }}>
        <HStack spacing={SL.Space.s2} style={{ paddingLeft: SL.Space.s4, paddingRight: SL.Space.s2 }}>
          {empty ? (
            <div style={{ flex: "1 1 auto", minWidth: 0, display: "flex" }}>{mealHeading(section, false)}</div>
          ) : (
            <SLPress
              scale={0.98}
              aria-label={`${section.title}, ${kcal(section.calories)}, ${count} ${count === 1 ? "item" : "items"}`}
              aria-expanded={isOpen}
              onPress={() => toggle(section.meal)}
              style={{ flex: "1 1 auto", minWidth: 0, display: "flex" }}
            >
              {mealHeading(section, isOpen)}
            </SLPress>
          )}
          <SLPress scale={0.88} bounces aria-label={`Add to ${section.title.toLowerCase()}`} onPress={() => openAdd(section.meal)} style={{ flexShrink: 0 }}>
            <span style={{ width: SL.Space.hitMin, height: SL.Space.hitMin, display: "grid", placeItems: "center" }}>
              <span style={{ width: 34, height: 34, borderRadius: "50%", display: "grid", placeItems: "center", background: SL.Signal.actionTint }}>
                <SLGlyph name="plus" size={14} fixed color={SL.Signal.action} />
              </span>
            </span>
          </SLPress>
        </HStack>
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

  /** "Last 14 days · avg 2,350 kcal · on target 4/6 · protein 3/6" */
  const stretchLine = (() => {
    const fortnight = app.nutritionHistory({ before: now });
    const logged = NutritionHistory.logged(fortnight).length;
    const parts = ["Last 14 days"];
    const average = NutritionHistory.averageCalories(fortnight);
    if (average !== undefined) parts.push(`avg ${whole(average)} kcal`);
    if (fortnight.calorieTarget !== undefined && logged > 0) {
      parts.push(`on target ${NutritionHistory.daysOnCalories(fortnight)}/${logged}`);
      parts.push(`protein ${NutritionHistory.daysProteinHit(fortnight)}/${logged}`);
    }
    return (
      <HStack spacing={SL.Space.s2} style={{ paddingLeft: SL.Space.s1, paddingRight: SL.Space.s1, paddingTop: SL.Space.s1, alignSelf: "stretch" }}>
        <SFSymbol name="chart.bar.fill" size={12} weight={600} color={SL.Ink.tertiary} />
        <Text {...slMeta()} numerals color={SL.Ink.secondary}>
          {parts.join(" · ")}
        </Text>
      </HStack>
    );
  })();

  /** The day's four meals, folded: what each came to and what was in it, with its own ⊕. A tap opens a meal to its items. */
  const mealsSection = (() => {
    const count = shown.entries.length;
    return (
      <VStack alignment="leading" spacing={SL.Space.s2} style={{ alignSelf: "stretch" }}>
        <SLSectionHead title="Meals" meta={count === 0 ? undefined : `${count} ${count === 1 ? "item" : "items"}`} />
        <VStack
          spacing={0}
          style={{ alignSelf: "stretch", alignItems: "stretch", background: SL.Surface.raised, border: `1px solid ${SL.Surface.hairline}`, borderRadius: SL.Radius.lg, overflow: "hidden" }}
        >
          {NutritionDay.sections(shown).map((section, index) => (
            <div key={MealSection.id(section)} style={{ display: "flex", flexDirection: "column", alignItems: "stretch" }}>
              {index > 0 && <SLHairline />}
              {mealBlock(section)}
            </div>
          ))}
        </VStack>
        {NutritionHistory.logged(history).length > 0 && stretchLine}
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
      case "plan":
        return <NutritionPlanSheet key="plan" onClose={close} />;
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
      <ScrollView style={{ flex: "1 1 0" }}>
        {/* 24 between sections, 8 from a section's head to its card. */}
        <VStack
          alignment="leading"
          spacing={SL.Space.s6}
          style={{ paddingLeft: SL.Space.gutterSession, paddingRight: SL.Space.gutterSession, paddingTop: SL.Metric.tabContentTop, paddingBottom: SL.Space.s6 }}
        >
          {/* The day, then the week it sits in, then what it was made of and ideas for what is still missing — Training's order: today's card first, the week's card under it. */}
          {hero}
          {daysCard}
          {mealNudge}
          {mealsSection}
          {ideasSection}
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

