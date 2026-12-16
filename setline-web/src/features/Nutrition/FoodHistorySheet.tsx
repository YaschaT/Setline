// FoodHistorySheet.swift — everything that was logged, a month at a time.
//
// On top, the month as a calendar: a day with food on it is filled, and a
// dot marks only what stands out — lime on target, amber well off, a ring
// when it was only partly logged. Under it the month in three numbers, then
// every logged day, newest first, folded to one line: what it came to and
// how it landed. A day opens to its foods, each at the time it was logged;
// a day in the calendar opens it and scrolls to it. "Edit this day" shows
// it on the Nutrition screen, where it can be added to and changed. The
// first visit opens with how to read it, in the account's own numbers; the
// legend brings that back.
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { SL, slFont, slNumerals } from "../../design/tokens";
import { HStack, Sheet, Spacer, Text, VStack, useAppStorage } from "../../design/swiftui";
import { colorOpacity } from "../../design/SetlineTokens";
import { useReduceMotion } from "../../design/support";
import { SFSymbol } from "../../design/SFSymbol";
import { SLGlyph } from "../../design/components/SLGlyph";
import { SLPress } from "../../design/components/SLPress";
import { SLSheet } from "../../design/components/SLSheet";
import { SLHairline, slBody, slLead, slMeta } from "../../design/components/SLText";
import { slUnbroken } from "../../design/components/SLPieces";
import { useApp } from "../../data/AppState";
import { NumberDisplay } from "../../core/Engine/NumberDisplay";
import { Schedule } from "../../core/Engine/Schedule";
import { Meal, MealSection, NutritionDay, NutritionEntry } from "../../core/Nutrition/NutritionDay";
import { NutritionHistory, NutritionHistory_KcalFit } from "../../core/Nutrition/NutritionHistory";
import { addDays, addMonths, formatEnUS, isSameDay, mondayIndex } from "../../core/Support/calendar";
import { rounded } from "../../core/Support/swift";
import { MonthReportSheet } from "./MonthReportSheet";

/** A day of the month with food on it. */
interface LoggedDay {
  key: string;
  date: Date;
  summary: NutritionDay;
  fit: NutritionHistory_KcalFit;
  /** Still being eaten: never called short or partly logged. */
  isToday: boolean;
}

interface Chip {
  text: string;
  ink: string;
  check: boolean;
}

const firstOfMonth = (date: Date) => new Date(date.getFullYear(), date.getMonth(), 1);
const daysIn = (month: Date) => new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
const weekdays = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];
/** The meal icons' column, as on the Meals card; foods sit under the meal's name. */
const mealIconWidth = 22;
const anchor = (key: string) => `food-history-${key}`;
const introAnchor = "food-history-intro";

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

/** A calendar dot: filled, or a ring for a partly logged day. */
const dot = (ink: string, ring: boolean) => (
  <span aria-hidden style={{ width: 6, height: 6, borderRadius: "50%", boxSizing: "border-box", flexShrink: 0, ...(ring ? { border: `1.2px solid ${ink}` } : { background: ink }) }} />
);

/** A well on the sheet: the ground inside the hairline, as Add food's earlier days are drawn. */
const well: CSSProperties = {
  background: SL.Surface.ground,
  borderRadius: SL.Radius.lg,
  boxShadow: `inset 0 0 0 ${SL.Metric.border}px ${SL.Surface.hairline}`,
};

/** "Today", "Yesterday", "Tuesday 1 Dec", with the year once it is not this one. */
function dayTitle(day: Date): string {
  const now = new Date();
  if (isSameDay(day, now)) return "Today";
  if (isSameDay(day, addDays(now, -1))) return "Yesterday";
  return day.getFullYear() === now.getFullYear() ? formatEnUS(day, "EEEE d MMM") : formatEnUS(day, "EEE d MMM yyyy");
}

export function FoodHistorySheet({ onOpen, onClose }: {
  /** Shows a day, by its date key, on the Nutrition screen. */
  onOpen: (key: string) => void;
  onClose: () => void;
}) {
  const app = useApp();
  const reduceMotion = useReduceMotion();
  const display = app.display;
  const whole = (v: number) => NumberDisplay.whole(display, v);
  const kcal = (v: number) => NumberDisplay.kcal(display, v);
  /** The month on show, as its first day. */
  const [month, setMonth] = useState(() => firstOfMonth(new Date()));
  /** The days opened to their foods, by date key. */
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set());
  /** A day picked in the calendar, to scroll to once it is open; a new object each pick, so picking it again scrolls again. */
  const [scrollTo, setScrollTo] = useState<{ key: string } | undefined>(undefined);
  /** Whether "How to read your history" has been put away. */
  const [introSeen, setIntroSeen] = useAppStorage<boolean>("setline.history.introSeen", false);
  /** The month whose summary for a dietitian is open. */
  const [report, setReport] = useState<Date | undefined>(undefined);
  /** The summary on screen, kept through its exit so it does not empty as it slides away. */
  const [lastReport, setLastReport] = useState<Date | undefined>(undefined);

  const target = app.targets?.calories ?? 0;
  const hasGoal = target > 0;
  const todayKey = Schedule.dateKey(new Date());

  const byDay = new Map<string, NutritionEntry[]>();
  for (const entry of app.nutritionEntries) {
    const list = byDay.get(entry.date);
    if (list) list.push(entry);
    else byDay.set(entry.date, [entry]);
  }
  const loggedKeys = [...byDay.keys()].filter((key) => key <= todayKey).sort();

  /** The month's days with food on them, newest first. */
  const days: LoggedDay[] = [];
  for (let number = daysIn(month); number >= 1; number--) {
    const date = new Date(month.getFullYear(), month.getMonth(), number);
    const key = Schedule.dateKey(date);
    const entries = byDay.get(key);
    if (key > todayKey || !entries || entries.length === 0) continue;
    const summary = NutritionDay.make({ dateKey: key, entries, targets: app.targets });
    const isToday = key === todayKey;
    const fit = NutritionHistory.fit({ calories: summary.calories, target: app.targets?.calories, judgesCompleteness: !isToday });
    days.push({ key, date, summary, fit, isToday });
  }
  const byKey = new Map(days.map((day) => [day.key, day]));

  /** "38 days logged since 12 Oct" */
  const subtitle = (() => {
    const first = loggedKeys.length > 0 ? Schedule.date({ fromKey: loggedKeys[0] }) : undefined;
    if (!first) return "Nothing logged yet";
    const since = first.getFullYear() === new Date().getFullYear() ? formatEnUS(first, "d MMM") : formatEnUS(first, "d MMM yyyy");
    return `${loggedKeys.length} ${loggedKeys.length === 1 ? "day" : "days"} logged since ${since}`;
  })();

  // MARK: - Hours

  /**
   * The hour a food was logged, as long as it was logged on its own day:
   * something added to yesterday this morning has no hour of its own.
   */
  const time = (entry: NutritionEntry): string | undefined =>
    entry.loggedAt && Schedule.dateKey(entry.loggedAt) === entry.date ? NumberDisplay.clock(display, entry.loggedAt) : undefined;

  /** "8:12 – 21:40", from the first food of the day to the last. */
  const timeSpan = (entries: NutritionEntry[]): string | undefined => {
    const moments = entries
      .filter((e) => e.loggedAt && Schedule.dateKey(e.loggedAt) === e.date)
      .map((e) => (e.loggedAt as Date).getTime());
    if (moments.length === 0) return undefined;
    const from = NumberDisplay.clock(display, new Date(Math.min(...moments)));
    const to = NumberDisplay.clock(display, new Date(Math.max(...moments)));
    return from === to ? `at ${from}` : `${from} – ${to}`;
  };

  // MARK: - The month

  const thisMonth = firstOfMonth(new Date());
  const earliestDate = loggedKeys.length > 0 ? Schedule.date({ fromKey: loggedKeys[0] }) : undefined;
  const earliest = earliestDate ? firstOfMonth(earliestDate) : thisMonth;

  const pageButton = (glyph: "chevronLeft" | "chevronRight", label: string, enabled: boolean, action: () => void) => (
    <SLPress scale={0.9} aria-label={label} disabled={!enabled} onPress={action} style={{ flexShrink: 0 }}>
      <span style={{ width: SL.Space.hitMin, height: SL.Space.hitMin, display: "grid", placeItems: "center" }}>
        <span style={{ width: 34, height: 34, borderRadius: "50%", display: "grid", placeItems: "center", background: SL.Surface.raised2 }}>
          <SLGlyph name={glyph} size={13} fixed color={enabled ? SL.Ink.primary : colorOpacity(SL.Ink.tertiary, 0.5)} />
        </span>
      </span>
    </SLPress>
  );

  const markInk = (day: LoggedDay): string | undefined => {
    if (day.fit.kind === "onGoal") return SL.Signal.action;
    if (day.isToday && day.fit.kind === "short") return undefined;
    return NutritionHistory_KcalFit.isMeaningful(day.fit) ? SL.Signal.attention : undefined;
  };

  /** The dot under a day, only where it stands out: on target, well off, or partly logged. A day a little either side keeps just its fill. */
  const mark = (day: LoggedDay | undefined) => {
    if (!day) return <span aria-hidden style={{ width: 6, height: 6 }} />;
    if (day.fit.kind === "partial") return dot(SL.Ink.secondary, true);
    const ink = markInk(day);
    return ink ? dot(ink, false) : <span aria-hidden style={{ width: 6, height: 6 }} />;
  };

  const chip = (day: LoggedDay): Chip | undefined => {
    if (!hasGoal) return undefined;
    const gap = whole(rounded(Math.abs(day.summary.calories - target)));
    const fit = day.fit;
    switch (fit.kind) {
      case "onGoal":
        return { text: "On target", ink: SL.Signal.action, check: true };
      case "over":
        return { text: `${gap} over`, ink: fit.meaningful ? SL.Signal.attention : SL.Ink.secondary, check: false };
      case "short":
        if (day.isToday) return { text: `${gap} to go`, ink: SL.Ink.secondary, check: false };
        return { text: `${gap} under`, ink: fit.meaningful ? SL.Signal.attention : SL.Ink.secondary, check: false };
      case "partial":
        return { text: "Partly logged", ink: SL.Ink.secondary, check: false };
      default:
        return undefined;
    }
  };

  const cellLabel = (date: Date, day: LoggedDay | undefined, isToday: boolean) => {
    const name = isToday ? "Today" : formatEnUS(date, "EEEE d MMMM");
    if (!day) return `${name}, nothing logged`;
    const c = chip(day);
    return `${name}, ${kcal(rounded(day.summary.calories))}${c ? `, ${c.text}` : ""}`;
  };

  /** Opens a day and scrolls the list to it. */
  const show = (key: string) => {
    setOpen((was) => new Set(was).add(key));
    setScrollTo({ key });
  };
  useEffect(() => {
    if (scrollTo === undefined) return;
    document.getElementById(scrollTo.key === introAnchor ? introAnchor : anchor(scrollTo.key))?.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
  }, [scrollTo, reduceMotion]);

  const toggle = (key: string) =>
    setOpen((was) => {
      const next = new Set(was);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const dayCell = (number: number) => {
    const date = new Date(month.getFullYear(), month.getMonth(), number);
    const key = Schedule.dateKey(date);
    const day = byKey.get(key);
    const isToday = key === todayKey;
    const isFuture = key > todayKey;
    const ink = day ? SL.Ink.primary : isFuture ? colorOpacity(SL.Ink.tertiary, 0.45) : SL.Ink.tertiary;
    return (
      <SLPress key={key} scale={0.92} disabled={!day} aria-label={cellLabel(date, day, isToday)} onPress={() => show(key)} style={{ flex: "1 1 0", minWidth: 0 }}>
        <span
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            gap: 3,
            minHeight: 44,
            borderRadius: 10,
            background: day ? SL.Surface.raised2 : "transparent",
            boxShadow: isToday ? `inset 0 0 0 1.5px ${colorOpacity(SL.Ink.primary, 0.7)}` : undefined,
          }}
        >
          <span style={{ ...slFont(SL.TypeSize.meta, day ? SL.Weight.semibold : SL.Weight.regular), ...slNumerals, color: ink, lineHeight: 1 }}>{number}</span>
          {mark(day)}
        </span>
      </SLPress>
    );
  };

  const monthGrid = (() => {
    const count = daysIn(month);
    const lead = mondayIndex(month);
    const slots: (number | undefined)[] = [...Array.from({ length: lead }, () => undefined), ...Array.from({ length: count }, (_, i) => i + 1)];
    while (slots.length % 7 !== 0) slots.push(undefined);
    const weeks: (number | undefined)[][] = [];
    for (let i = 0; i < slots.length; i += 7) weeks.push(slots.slice(i, i + 7));
    return (
      <VStack spacing={4} style={{ alignSelf: "stretch", alignItems: "stretch" }}>
        {weeks.map((week, row) => (
          <HStack key={row} spacing={4} style={{ alignSelf: "stretch" }}>
            {week.map((number, column) =>
              number === undefined ? <span key={`blank-${column}`} style={{ flex: "1 1 0", minHeight: 44 }} /> : dayCell(number),
            )}
          </HStack>
        ))}
      </VStack>
    );
  })();

  /** The month in three numbers: days logged, days on target, and the average of its whole days. */
  const monthSummary = (() => {
    const complete = days.filter((d) => !d.isToday && d.fit.kind !== "partial");
    const onTarget = days.filter((d) => d.fit.kind === "onGoal").length;
    const average = complete.length === 0 ? undefined : complete.reduce((t, d) => t + d.summary.calories, 0) / complete.length;
    const stats: [string, string][] = [[`${days.length}`, days.length === 1 ? "day logged" : "days logged"]];
    if (hasGoal) stats.push([`${onTarget}`, "on target"]);
    if (average !== undefined) stats.push([whole(rounded(average)), "kcal a day"]);
    let spoken = `${days.length} ${days.length === 1 ? "day" : "days"} logged`;
    if (hasGoal) spoken += `, ${onTarget} on target`;
    if (average !== undefined) {
      spoken += `, ${kcal(rounded(average))} a day on average over ${complete.length} whole ${complete.length === 1 ? "day" : "days"}`;
    }
    return (
      <div role="group" aria-label={spoken} style={{ display: "flex", alignItems: "flex-start", gap: SL.Space.s3, alignSelf: "stretch" }}>
        {stats.map(([value, label]) => (
          <div key={label} aria-hidden style={{ flex: "1 1 0", minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
            <span style={{ ...slFont(SL.TypeSize.lead, SL.Weight.bold), ...slNumerals, color: SL.Ink.primary }}>{value}</span>
            <Text {...slMeta()} color={SL.Ink.secondary}>
              {label}
            </Text>
          </div>
        ))}
      </div>
    );
  })();

  /** Only the marks there are: a day a little off has none. A tap brings back how to read them. */
  const legend = (() => {
    const items: [string, string, boolean][] = [
      ["On target", SL.Signal.action, false],
      ["Well off", SL.Signal.attention, false],
      ["Partly logged", SL.Ink.secondary, true],
    ];
    return (
      <SLPress
        aria-label="What the marks mean. Shows how to read your history"
        onPress={() => {
          setIntroSeen(false);
          setScrollTo({ key: introAnchor });
        }}
        style={{ display: "flex", width: "100%", textAlign: "left" }}
      >
        <span style={{ flex: "1 1 auto", minWidth: 0, minHeight: SL.Space.hitMin, display: "flex", alignItems: "center", gap: SL.Space.s4 }}>
          <span aria-hidden style={{ flex: "1 1 auto", minWidth: 0, display: "flex", flexWrap: "wrap", columnGap: SL.Space.s4, rowGap: SL.Space.s1 }}>
            {items.map(([label, ink, ring]) => (
              <span key={label} style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                {dot(ink, ring)}
                <span style={{ ...slFont(SL.TypeSize.micro, SL.Weight.medium), color: SL.Ink.secondary, whiteSpace: "nowrap" }}>{label}</span>
              </span>
            ))}
          </span>
          <SFSymbol name="info.circle" size={13} weight={600} color={SL.Ink.tertiary} />
        </span>
      </SLPress>
    );
  })();

  /** How to read the page, the first time: each mark in the account's own numbers, and where the foods are. */
  const intro = (() => {
    const band = kcal(NutritionHistory.calorieBand);
    const far = kcal(rounded(Math.max(NutritionHistory.calorieBand, target * NutritionHistory.meaningfulShare)));
    const half = kcal(rounded(target * NutritionHistory.completeShare));
    const rows: [ReactNode, string, string][] = hasGoal
      ? [
          [dot(SL.Signal.action, false), "On target", `within ${band} of your ${kcal(target)}`],
          // A filled day with no dot, as the calendar draws it.
          [<span aria-hidden style={{ width: 10, height: 10, borderRadius: 2, background: SL.Surface.raised2 }} />, "No dot", "a little over or under"],
          [dot(SL.Signal.attention, false), "Well off", `more than ${far} over or under`],
          [dot(SL.Ink.secondary, true), "Partly logged", `under ${half}, so it's left out of your average`],
        ]
      : [];
    return (
      <section
        id={introAnchor}
        aria-label="How to read your history"
        style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: SL.Space.s3, padding: SL.Space.s4, scrollMarginTop: SL.Space.s2, ...well }}
      >
        <Text as="h3" {...slBody(SL.Weight.semibold)} color={SL.Ink.primary}>
          How to read your history
        </Text>
        <Text {...slMeta()} color={SL.Ink.secondary}>
          {hasGoal
            ? "Every day you log is in the calendar and the list. Each one shows how it landed against your target:"
            : "Every day you log is in the calendar and the list. Set a calorie target in Plan, and each day shows how it landed."}
        </Text>
        {rows.length > 0 && (
          <div role="list" style={{ display: "flex", flexDirection: "column", gap: SL.Space.s2 }}>
            {rows.map(([swatch, title, detail]) => (
              <div key={title} role="listitem" style={{ display: "flex", alignItems: "baseline", gap: SL.Space.s2 }}>
                {/* Centred on the words' lower case, not sat on their line. */}
                <span aria-hidden style={{ width: 12, flexShrink: 0, display: "inline-flex", justifyContent: "center", alignSelf: "flex-start", height: "1lh", alignItems: "center", ...slFont(SL.TypeSize.meta) }}>
                  {swatch}
                </span>
                <span style={{ ...slFont(SL.TypeSize.meta), ...slNumerals, color: SL.Ink.secondary }}>
                  <span style={{ fontWeight: SL.Weight.semibold, color: SL.Ink.primary }}>{title}</span>
                  {` · ${detail}`}
                </span>
              </div>
            ))}
          </div>
        )}
        <Text {...slMeta()} color={SL.Ink.secondary}>
          Tap a day to see what you ate and when, split into the same four meals as on Nutrition: breakfast, lunch, dinner and snacks.
        </Text>
        <SLPress scale={0.96} onPress={() => setIntroSeen(true)}>
          <span
            style={{
              ...slFont(SL.TypeSize.body, SL.Weight.semibold),
              color: SL.Ink.primary,
              background: SL.Surface.raised2,
              borderRadius: 999,
              minHeight: SL.Space.hitMin,
              padding: `0 ${SL.Space.s4}px`,
              display: "inline-flex",
              alignItems: "center",
            }}
          >
            Got it
          </span>
        </SLPress>
      </section>
    );
  })();

  const step = (months: number) => setMonth((m) => firstOfMonth(addMonths(m, months)));

  /** The month to take to a dietitian: its averages, its weeks and a verdict, ready to share. The month running so far, too. */
  const reportLink = (() => {
    const current = month.getTime() === thisMonth.getTime();
    return (
      <SLPress
        scale={0.98}
        aria-label={`Summary for your dietitian. ${current ? "This month so far: averages, weight and advice" : "Averages, weight and advice for next month"}`}
        onPress={() => {
          setReport(month);
          setLastReport(month);
        }}
        style={{ alignSelf: "stretch", display: "flex" }}
      >
        <HStack spacing={SL.Space.s3} style={{ flex: "1 1 auto", minWidth: 0, padding: SL.Space.s3, borderRadius: SL.Radius.md, background: SL.Surface.raised2, textAlign: "left" }}>
          <span aria-hidden style={{ width: 22, flexShrink: 0, display: "grid", placeItems: "center" }}>
            <SFSymbol name="doc.text" size={15} weight={600} color={SL.Ink.secondary} />
          </span>
          <VStack alignment="leading" spacing={1} style={{ flex: "1 1 0", minWidth: 0 }}>
            <Text {...slBody(SL.Weight.semibold)} color={SL.Ink.primary}>
              Summary for your dietitian
            </Text>
            <Text {...slMeta()} color={SL.Ink.secondary}>
              {current ? "This month so far: averages, weight and advice" : "Averages, weight and advice for next month"}
            </Text>
          </VStack>
          <SLGlyph name="chevronRight" size={11} color={SL.Ink.tertiary} />
        </HStack>
      </SLPress>
    );
  })();

  const monthCard = (
    <VStack alignment="leading" spacing={SL.Space.s3} style={{ alignSelf: "stretch", alignItems: "stretch", padding: `${SL.Space.s2}px ${SL.Space.s4}px ${SL.Space.s4}px`, ...well }}>
      <HStack spacing={SL.Space.s1} style={{ minHeight: SL.Space.hitMin, flexWrap: "wrap" }}>
        <Text as="h3" {...slLead()} color={SL.Ink.primary}>
          {formatEnUS(month, "MMMM yyyy")}
        </Text>
        <Spacer minLength={SL.Space.s2} />
        <HStack spacing={0}>
          {pageButton("chevronLeft", "Earlier month", month > earliest, () => step(-1))}
          {pageButton("chevronRight", "Later month", month < thisMonth, () => step(1))}
        </HStack>
      </HStack>
      <VStack spacing={SL.Space.s1} style={{ alignSelf: "stretch", alignItems: "stretch" }}>
        <div aria-hidden style={{ display: "flex", gap: 4, alignSelf: "stretch" }}>
          {weekdays.map((name) => (
            <span key={name} style={{ flex: "1 1 0", textAlign: "center", ...slFont(SL.TypeSize.micro, SL.Weight.semibold), color: SL.Ink.tertiary }}>
              {name}
            </span>
          ))}
        </div>
        {monthGrid}
      </VStack>
      {hasGoal && introSeen && legend}
      <SLHairline />
      {monthSummary}
      {days.length > 0 && reportLink}
    </VStack>
  );

  const emptyMonth = (
    <div style={{ padding: SL.Space.s4, ...well }}>
      <Text {...slBody()} color={SL.Ink.secondary}>
        {loggedKeys.length === 0
          ? "Your history fills in as you log food: every day, what you ate and when, and how it landed against your target."
          : month.getTime() === thisMonth.getTime()
            ? "Nothing logged this month yet."
            : `Nothing was logged in ${formatEnUS(month, "MMMM")}.`}
      </Text>
    </div>
  );

  // MARK: - A day

  const grams = (v: number) => `${whole(rounded(v))} g`;

  /** How a day landed, in words, in its colour: lime only on target. */
  const fitLabel = (c: Chip) => (
    <span style={{ ...slFont(SL.TypeSize.meta, SL.Weight.semibold), ...slNumerals, color: c.ink, display: "inline-flex", alignItems: "center", gap: 3, whiteSpace: "nowrap" }}>
      {c.check && <SLGlyph name="check" size={10} fixed />}
      {c.text}
    </span>
  );

  /** A day folded to one line: when, how many foods and how much protein; what it came to and how it landed. A tap opens its foods. */
  const dayRow = (day: LoggedDay) => {
    const summary = day.summary;
    const count = summary.entries.length;
    const isOpen = open.has(day.key);
    const meta = `${count} ${count === 1 ? "food" : "foods"} · ${grams(summary.protein)} protein`;
    const fit = chip(day);
    const label = [dayTitle(day.date), kcal(rounded(summary.calories)), fit?.text, meta].filter((s): s is string => s !== undefined).join(", ");
    return (
      <SLPress
        scale={0.98}
        aria-label={`${label}. ${isOpen ? "Hides" : "Shows"} its foods`}
        aria-expanded={isOpen}
        onPress={() => toggle(day.key)}
        style={{ display: "flex", width: "100%", textAlign: "left" }}
      >
        <HStack spacing={SL.Space.s3} style={{ flex: "1 1 auto", minWidth: 0, minHeight: 60, padding: `${SL.Space.s3}px ${SL.Space.s4}px` }}>
          <div aria-hidden style={{ flex: "1 1 auto", minWidth: 0, display: "flex", flexWrap: "wrap", alignItems: "flex-start", columnGap: SL.Space.s2, rowGap: 2 }}>
            <div style={{ flex: "1 1 auto", minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
              <Text {...slBody(SL.Weight.semibold)} color={SL.Ink.primary}>
                {dayTitle(day.date)}
              </Text>
              <Text {...slMeta()} numerals color={SL.Ink.secondary}>
                {meta}
              </Text>
            </div>
            <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 2, flexShrink: 0, marginLeft: "auto" }}>
              <span style={{ ...slFont(SL.TypeSize.body, SL.Weight.semibold), ...slNumerals, color: SL.Ink.primary, whiteSpace: "nowrap" }}>{kcal(rounded(summary.calories))}</span>
              {fit && fitLabel(fit)}
            </div>
          </div>
          <span
            aria-hidden
            style={{
              width: 24,
              height: 24,
              flexShrink: 0,
              borderRadius: "50%",
              display: "grid",
              placeItems: "center",
              background: isOpen ? SL.Surface.raised2 : "transparent",
              transform: `rotate(${isOpen ? 180 : 0}deg)`,
              transition: reduceMotion ? "none" : `transform ${SL.Motion.base}s ease-out`,
            }}
          >
            <SLGlyph name="chevronDown" size={12} color={isOpen ? SL.Ink.primary : SL.Ink.tertiary} />
          </span>
        </HStack>
      </SLPress>
    );
  };

  /** One food, under its meal's name: what and how much, when, and what it came to. */
  const item = (entry: NutritionEntry) => {
    const at = time(entry);
    const portion = NutritionEntry.portion(entry);
    const detail = [portion, at ? `at ${at}` : undefined].filter((s): s is string => s !== undefined).join(" · ");
    const label = [entry.name, portion, at ? `at ${at}` : undefined, kcal(rounded(entry.calories))]
      .filter((s): s is string => s !== undefined)
      .join(", ");
    return (
      <div
        key={entry.id}
        role="listitem"
        aria-label={label}
        style={{ display: "flex", alignItems: "baseline", gap: SL.Space.s3, paddingTop: 5, paddingBottom: 5, paddingLeft: mealIconWidth + SL.Space.s3 }}
      >
        <div aria-hidden style={{ flex: "1 1 0", minWidth: 0, display: "flex", flexDirection: "column", gap: 1 }}>
          <Text {...slBody()} color={SL.Ink.primary}>
            {entry.name}
          </Text>
          {detail !== "" && (
            <Text {...slMeta()} numerals color={SL.Ink.secondary}>
              {slUnbroken(detail)}
            </Text>
          )}
        </div>
        <span aria-hidden style={{ ...slFont(SL.TypeSize.meta), ...slNumerals, color: SL.Ink.secondary, whiteSpace: "nowrap", flexShrink: 0 }}>
          {whole(rounded(entry.calories))}
        </span>
      </div>
    );
  };

  /** A meal as the Meals card draws it: its icon, name and what it came to, then its foods under the name. One with nothing in it is a quiet line of its own. */
  const mealBlock = (section: MealSection) => {
    const empty = MealSection.isEmpty(section);
    return (
      <div style={{ display: "flex", flexDirection: "column", alignItems: "stretch", padding: `0 ${SL.Space.s4}px ${empty ? SL.Space.s1 : SL.Space.s2}px` }}>
        <div role="heading" aria-level={4} style={{ display: "flex", alignItems: "center", gap: SL.Space.s3, paddingTop: SL.Space.s3, paddingBottom: empty ? SL.Space.s2 : SL.Space.s1 }}>
          <span aria-hidden style={{ width: mealIconWidth, flexShrink: 0, display: "grid", placeItems: "center" }}>
            <SFSymbol name={mealSymbol(section.meal)} size={15} weight={600} color={empty ? SL.Ink.tertiary : SL.Ink.secondary} />
          </span>
          <Text {...slBody(SL.Weight.semibold)} color={empty ? SL.Ink.secondary : SL.Ink.primary} style={{ flex: "1 1 auto", minWidth: 0 }}>
            {section.title}
          </Text>
          {empty ? (
            <span style={{ ...slFont(SL.TypeSize.meta), color: SL.Ink.tertiary, whiteSpace: "nowrap", flexShrink: 0 }}>Nothing logged</span>
          ) : (
            <span style={{ ...slFont(SL.TypeSize.body, SL.Weight.semibold), ...slNumerals, color: SL.Ink.primary, whiteSpace: "nowrap", flexShrink: 0 }}>
              {kcal(rounded(section.calories))}
            </span>
          )}
        </div>
        {!empty && (
          <div role="list" style={{ display: "flex", flexDirection: "column", alignItems: "stretch" }}>
            {section.entries.map((entry) => item(entry))}
          </div>
        )}
      </div>
    );
  };

  const editButton = (day: LoggedDay) => (
    <button
      type="button"
      className="sl-pressable"
      onClick={() => onOpen(day.key)}
      title="Shows it on the Nutrition screen, to add or change food"
      style={{ display: "flex", alignItems: "center", gap: 6, minHeight: SL.Space.hitMin, padding: `0 ${SL.Space.s4}px`, color: SL.Ink.secondary, background: "transparent", width: "100%" }}
    >
      <Text {...slMeta(SL.Weight.semibold)} color={SL.Ink.secondary}>
        {day.isToday ? "Edit today" : "Edit this day"}
      </Text>
      <Spacer minLength={SL.Space.s2} />
      <SLGlyph name="chevronRight" size={11} />
    </button>
  );

  /** An open day: its other macros and its hours, its four meals with their foods, and the way to change it. All four, always, as on the Meals card, so a meal left out reads as not logged. */
  const dayDetail = (day: LoggedDay) => {
    const summary = day.summary;
    const sections = NutritionDay.sections(summary);
    // Protein is on the line above.
    const line = [`${grams(summary.carbs)} carbs · ${grams(summary.fat)} fat`, timeSpan(summary.entries)]
      .filter((s): s is string => s !== undefined)
      .join(" · ");
    return (
      <div style={{ display: "flex", flexDirection: "column", alignItems: "stretch" }}>
        <Text {...slMeta()} numerals color={SL.Ink.secondary} style={{ padding: `0 ${SL.Space.s4}px ${SL.Space.s1}px` }}>
          {line}
        </Text>
        {sections.map((section) => (
          <div key={MealSection.id(section)} style={{ display: "flex", flexDirection: "column", alignItems: "stretch" }}>
            <SLHairline style={{ marginLeft: SL.Space.s4, marginRight: SL.Space.s4 }} />
            {mealBlock(section)}
          </div>
        ))}
        <SLHairline style={{ marginLeft: SL.Space.s4, marginRight: SL.Space.s4 }} />
        {editButton(day)}
      </div>
    );
  };

  /** Every logged day of the month, one line each, in one well. */
  const dayList = (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "stretch", ...well }}>
      {days.map((day, index): ReactNode => (
        <section key={day.key} id={anchor(day.key)} aria-label={dayTitle(day.date)} style={{ display: "flex", flexDirection: "column", alignItems: "stretch", scrollMarginTop: SL.Space.s2 }}>
          {index > 0 && <SLHairline />}
          {dayRow(day)}
          {open.has(day.key) && dayDetail(day)}
        </section>
      ))}
    </div>
  );

  return (
    <SLSheet title="History" subtitle={subtitle} onClose={onClose}>
      <VStack alignment="leading" spacing={SL.Space.s5} style={{ alignSelf: "stretch", alignItems: "stretch", paddingTop: SL.Space.s2 }}>
        {!introSeen && loggedKeys.length > 0 && intro}
        {monthCard}
        {days.length === 0 ? emptyMonth : dayList}
      </VStack>
      <Sheet isPresented={report !== undefined} onDismiss={() => setReport(undefined)}>
        {lastReport !== undefined && <MonthReportSheet key={lastReport.getTime()} month={lastReport} onClose={() => setReport(undefined)} />}
      </Sheet>
    </SLSheet>
  );
}
