// FoodHistorySheet.swift — everything that was logged, a month at a time.
//
// On top, the month as a calendar: a day with food on it is filled, with a
// dot for how it landed against the kcal goal — lime on it, white a normal
// swing either way, amber further off, a ring when it was only partly
// logged. Under it every logged day of that month, newest first: what it
// came to, from what hour to what hour, and each food at the time it was
// logged. A day in the calendar scrolls to it; "Edit this day" shows it on
// the Nutrition screen, where it can be added to and changed.
import { useState, type CSSProperties, type ReactNode } from "react";
import { SL, slFont, slNumerals } from "../../design/tokens";
import { HStack, Spacer, Text, VStack } from "../../design/swiftui";
import { colorOpacity } from "../../design/SetlineTokens";
import { useReduceMotion } from "../../design/support";
import { SLGlyph } from "../../design/components/SLGlyph";
import { SLPress } from "../../design/components/SLPress";
import { SLSheet } from "../../design/components/SLSheet";
import { SLHairline, slBody, slLead, slMeta } from "../../design/components/SLText";
import { slUnbroken } from "../../design/components/SLPieces";
import { useApp } from "../../data/AppState";
import { NumberDisplay } from "../../core/Engine/NumberDisplay";
import { Schedule } from "../../core/Engine/Schedule";
import { MealSection, NutritionDay, NutritionEntry } from "../../core/Nutrition/NutritionDay";
import { NutritionHistory, NutritionHistory_KcalFit } from "../../core/Nutrition/NutritionHistory";
import { addDays, addMonths, formatEnUS, isSameDay, mondayIndex } from "../../core/Support/calendar";
import { rounded } from "../../core/Support/swift";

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
/** "21:40" in the time column. */
const timeWidth = 42;
const anchor = (key: string) => `food-history-${key}`;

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

  const markInk = (day: LoggedDay): string => {
    if (day.fit.kind === "onGoal") return SL.Signal.action;
    if (day.isToday && day.fit.kind === "short") return SL.Ink.secondary;
    if (NutritionHistory_KcalFit.isMeaningful(day.fit)) return SL.Signal.attention;
    if (day.fit.kind === "noGoal") return SL.Ink.secondary;
    return colorOpacity(SL.Ink.primary, 0.75);
  };

  /** The dot under a day: how it landed, at a glance. */
  const mark = (day: LoggedDay | undefined) => {
    const base: CSSProperties = { width: 6, height: 6, borderRadius: "50%", boxSizing: "border-box" };
    if (!day) return <span aria-hidden style={base} />;
    if (day.fit.kind === "partial") return <span aria-hidden style={{ ...base, border: `1.2px solid ${SL.Ink.secondary}` }} />;
    return <span aria-hidden style={{ ...base, background: markInk(day) }} />;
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

  const fitChip = (day: LoggedDay) => {
    const c = chip(day);
    if (!c) return null;
    return (
      <span
        style={{
          ...slFont(SL.TypeSize.micro, SL.Weight.semibold),
          ...slNumerals,
          color: c.ink,
          display: "inline-flex",
          alignItems: "center",
          gap: 3,
          paddingLeft: SL.Space.s2,
          paddingRight: SL.Space.s2,
          minHeight: 24,
          borderRadius: SL.Radius.pill,
          background: colorOpacity(c.ink, 0.14),
          whiteSpace: "nowrap",
          flexShrink: 0,
        }}
      >
        {c.check && <SLGlyph name="check" size={10} fixed />}
        {c.text}
      </span>
    );
  };

  const cellLabel = (date: Date, day: LoggedDay | undefined, isToday: boolean) => {
    const name = isToday ? "Today" : formatEnUS(date, "EEEE d MMMM");
    if (!day) return `${name}, nothing logged`;
    const c = chip(day);
    return `${name}, ${kcal(rounded(day.summary.calories))}${c ? `, ${c.text}` : ""}`;
  };

  /** Scrolls the list to a day. */
  const show = (key: string) => {
    document.getElementById(anchor(key))?.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
  };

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

  /** "12 days logged · 5 on target", and the month's average of whole days. */
  const monthSummary = (() => {
    const complete = days.filter((d) => !d.isToday && d.fit.kind !== "partial");
    const onTarget = days.filter((d) => d.fit.kind === "onGoal").length;
    const average = complete.length === 0 ? undefined : complete.reduce((t, d) => t + d.summary.calories, 0) / complete.length;
    let headline = `${days.length} ${days.length === 1 ? "day" : "days"} logged`;
    if (hasGoal && days.length > 0) headline += ` · ${onTarget} on target`;
    return (
      <VStack alignment="leading" spacing={2} style={{ paddingTop: SL.Space.s1 }}>
        <Text {...slBody(SL.Weight.semibold)} numerals color={SL.Ink.primary}>
          {headline}
        </Text>
        {average !== undefined && (
          <Text {...slMeta()} numerals color={SL.Ink.secondary}>
            {`${whole(rounded(average))} kcal a day on average, over ${complete.length} whole ${complete.length === 1 ? "day" : "days"}`}
          </Text>
        )}
      </VStack>
    );
  })();

  const legend = (() => {
    const items: [string, string, boolean][] = [
      ["On target", SL.Signal.action, false],
      ["A bit off", colorOpacity(SL.Ink.primary, 0.75), false],
      ["Further off", SL.Signal.attention, false],
      ["Partly logged", SL.Ink.secondary, true],
    ];
    return (
      <div aria-hidden style={{ display: "flex", flexWrap: "wrap", columnGap: SL.Space.s3, rowGap: SL.Space.s1 }}>
        {items.map(([label, ink, ring]) => (
          <span key={label} style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
            <span style={{ width: 6, height: 6, borderRadius: "50%", boxSizing: "border-box", ...(ring ? { border: `1.2px solid ${ink}` } : { background: ink }) }} />
            <span style={{ ...slFont(SL.TypeSize.micro, SL.Weight.medium), color: SL.Ink.secondary, whiteSpace: "nowrap" }}>{label}</span>
          </span>
        ))}
      </div>
    );
  })();

  const step = (months: number) => setMonth((m) => firstOfMonth(addMonths(m, months)));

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
      {monthSummary}
      {hasGoal && legend}
    </VStack>
  );

  const emptyMonth = (
    <div style={{ padding: SL.Space.s4, ...well }}>
      <Text {...slBody()} color={SL.Ink.secondary}>
        {month.getTime() === thisMonth.getTime() ? "Nothing logged this month yet." : `Nothing was logged in ${formatEnUS(month, "MMMM")}.`}
      </Text>
    </div>
  );

  // MARK: - A day

  /** The day against its goal: white until it is reached, lime on it, amber only once it is well past. */
  const kcalBar = (day: LoggedDay) => {
    const share = target > 0 ? Math.min(1, day.summary.calories / target) : 0;
    const fit = day.fit;
    const ink =
      fit.kind === "onGoal" ? SL.Signal.action
      : fit.kind === "over" && fit.meaningful ? SL.Signal.attention
      : fit.kind === "partial" ? SL.Ink.secondary
      : SL.Ink.primary;
    return (
      <div aria-hidden style={{ position: "relative", height: 4, borderRadius: 2, background: SL.Surface.raised2, alignSelf: "stretch", overflow: "hidden" }}>
        <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: `max(4px, ${share * 100}%)`, borderRadius: 2, background: ink }} />
      </div>
    );
  };

  const grams = (v: number) => `${whole(rounded(v))} g`;

  const dayHead = (day: LoggedDay) => {
    const summary = day.summary;
    const count = summary.entries.length;
    const meta = [timeSpan(summary.entries), `${count} ${count === 1 ? "food" : "foods"}`].filter((s): s is string => s !== undefined).join(" · ");
    return (
      <VStack alignment="leading" spacing={SL.Space.s2} style={{ alignSelf: "stretch", alignItems: "stretch", padding: `${SL.Space.s4}px ${SL.Space.s4}px ${SL.Space.s3}px` }}>
        <div style={{ display: "flex", alignItems: "baseline", flexWrap: "wrap", columnGap: SL.Space.s2 }}>
          <Text as="h3" {...slLead()} color={SL.Ink.primary} style={{ flex: "1 1 auto" }}>
            {dayTitle(day.date)}
          </Text>
          <span style={{ ...slNumerals, whiteSpace: "nowrap" }}>
            <span style={{ ...slFont(SL.TypeSize.lead, SL.Weight.bold), color: SL.Ink.primary }}>{whole(rounded(summary.calories))}</span>
            <span style={{ ...slFont(SL.TypeSize.meta, SL.Weight.medium), color: SL.Ink.secondary }}> kcal</span>
          </span>
        </div>
        <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: SL.Space.s2 }}>
          <Text {...slMeta()} numerals color={SL.Ink.secondary} style={{ flex: "1 1 auto" }}>
            {meta}
          </Text>
          {fitChip(day)}
        </div>
        {hasGoal && kcalBar(day)}
        <Text {...slMeta()} numerals color={SL.Ink.secondary}>
          {`${grams(summary.protein)} protein · ${grams(summary.carbs)} carbs · ${grams(summary.fat)} fat`}
        </Text>
      </VStack>
    );
  };

  /** One food: when, what and how much, and what it came to. */
  const item = (entry: NutritionEntry, timed: boolean, showsTime: boolean) => {
    const at = time(entry);
    const detail = [NutritionEntry.portion(entry), `${whole(rounded(entry.protein))} g protein`].filter((s): s is string => s !== undefined).join(" · ");
    const label = [at ? `At ${at}` : undefined, entry.name, NutritionEntry.portion(entry), kcal(rounded(entry.calories))]
      .filter((s): s is string => s !== undefined)
      .join(", ");
    return (
      <div key={entry.id} role="listitem" aria-label={label} style={{ display: "flex", alignItems: "center", gap: SL.Space.s3, paddingTop: 6, paddingBottom: 6 }}>
        {timed && (
          <span aria-hidden style={{ ...slFont(SL.TypeSize.meta, SL.Weight.semibold), ...slNumerals, color: at ? SL.Ink.secondary : SL.Ink.tertiary, width: timeWidth, flexShrink: 0, whiteSpace: "nowrap" }}>
            {showsTime ? at ?? "–" : ""}
          </span>
        )}
        <div aria-hidden style={{ flex: "1 1 0", minWidth: 0, display: "flex", flexDirection: "column", gap: 1 }}>
          <Text {...slBody()} color={SL.Ink.primary} lineLimit={2}>
            {entry.name}
          </Text>
          <Text {...slMeta()} numerals color={SL.Ink.secondary}>
            {slUnbroken(detail)}
          </Text>
        </div>
        <span aria-hidden style={{ ...slFont(SL.TypeSize.body, SL.Weight.semibold), ...slNumerals, color: SL.Ink.primary, whiteSpace: "nowrap", flexShrink: 0 }}>
          {whole(rounded(entry.calories))}
        </span>
      </div>
    );
  };

  const mealBlock = (section: MealSection, timed: boolean) => (
    <div key={MealSection.id(section)} style={{ display: "flex", flexDirection: "column", alignItems: "stretch" }}>
      <SLHairline />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "stretch", padding: `0 ${SL.Space.s4}px ${SL.Space.s2}px` }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: SL.Space.s2, paddingTop: SL.Space.s3, paddingBottom: SL.Space.s1 }}>
          <Text size={SL.TypeSize.micro} weight={SL.Weight.semibold} tracking={SL.TypeSize.micro * 0.06} color={SL.Ink.secondary} style={{ flex: "1 1 auto" }}>
            {section.title.toUpperCase()}
          </Text>
          <Text size={SL.TypeSize.micro} weight={SL.Weight.semibold} numerals color={SL.Ink.tertiary}>
            {kcal(rounded(section.calories))}
          </Text>
        </div>
        {/* A time is written once for foods logged together, as a chat writes it once for messages sent together. */}
        <div role="list" style={{ display: "flex", flexDirection: "column", alignItems: "stretch" }}>
          {section.entries.map((entry, index) => {
            const repeats = index > 0 && time(section.entries[index - 1]) === time(entry);
            return item(entry, timed, !repeats);
          })}
        </div>
      </div>
    </div>
  );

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

  const dayCard = (day: LoggedDay): ReactNode => {
    const sections = NutritionDay.sections(day.summary).filter((s) => !MealSection.isEmpty(s));
    const timed = day.summary.entries.some((e) => time(e) !== undefined);
    return (
      <section
        key={day.key}
        id={anchor(day.key)}
        aria-label={dayTitle(day.date)}
        style={{ display: "flex", flexDirection: "column", alignItems: "stretch", scrollMarginTop: SL.Space.s2, ...well }}
      >
        {dayHead(day)}
        {sections.map((section) => mealBlock(section, timed))}
        <SLHairline />
        {editButton(day)}
      </section>
    );
  };

  return (
    <SLSheet title="History" subtitle={subtitle} onClose={onClose}>
      <VStack alignment="leading" spacing={SL.Space.s5} style={{ alignSelf: "stretch", alignItems: "stretch", paddingTop: SL.Space.s2 }}>
        {monthCard}
        {days.length === 0 ? (
          emptyMonth
        ) : (
          <VStack alignment="leading" spacing={SL.Space.s4} style={{ alignSelf: "stretch", alignItems: "stretch" }}>
            {days.map(dayCard)}
          </VStack>
        )}
      </VStack>
    </SLSheet>
  );
}
