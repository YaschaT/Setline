// FoodEntrySheet.swift — one logged item, every part of it changeable: what it
// is called, how much of it, what that is worth, which meal and which day —
// and a second opinion from Tally on the numbers, the check people otherwise
// paste into a chatbot.
//
// The amount leads: stepping it or typing it rescales the numbers under it.
// Typing a number instead writes it over, and the amount then scales from
// there. Only this entry is written, and only when Save is tapped; its id and
// the hour it was logged at are kept unless it moves to another day.
import { useRef, useState, type CSSProperties } from "react";
import { SL, slFont, slNumerals } from "../../design/tokens";
import { HStack, Menu, Pressable, ScrollView, Spacer, Text, VStack } from "../../design/swiftui";
import { SFSymbol } from "../../design/SFSymbol";
import { SLOutlineButton, SLPrimaryButton, colorOpacity } from "../../design/SetlineTokens";
import { Presentation, selectAllOnFocus } from "../../design/support";
import { SLSound } from "../../design/SLSound";
import { SLGlyph } from "../../design/components/SLGlyph";
import { slBody, slMeta } from "../../design/components/SLText";
import { SLPress } from "../../design/components/SLPress";
import { useApp } from "../../data/AppState";
import { NumberDisplay, NumberInput } from "../../core/Engine/NumberDisplay";
import { Schedule } from "../../core/Engine/Schedule";
import { FoodCheck, type FoodCheck_Verdict } from "../../core/Nutrition/FoodCheck";
import { Meal, MealSection, NutritionEntry } from "../../core/Nutrition/NutritionDay";
import { addDays, formatEnUS, startOfDay } from "../../core/Support/calendar";
import { formatF, trimmingWhitespaces } from "../../core/Support/nutrition";
import { deepEqual, rounded } from "../../core/Support/swift";
import { MealSegment, bareInput } from "./AddFoodSheet";

type Field = "name" | "amount" | "calories" | "protein" | "carbs" | "fat";

/** `FoodEntrySheet.Check` — where the second opinion stands. */
type Check =
  | { kind: "idle" }
  | { kind: "asking" }
  | { kind: "verdict"; value: FoodCheck_Verdict }
  | { kind: "applied" }
  | { kind: "failed"; value: string };

/**
 * Where the day reads this entry: its own meal, or Snacks for pre-workout and
 * for a name this app does not know — the same reading `NutritionDay` groups by.
 */
function heading(entry: NutritionEntry): Meal {
  const stored = Meal.fromRawValue(entry.meal);
  if (stored === undefined) return Meal.snack;
  return MealSection.headings.some((h) => h[0] === stored) ? stored : Meal.snack;
}

/** "120", "12.5" — a number as it is typed back. */
function plain(value: number): string {
  return value === rounded(value) ? String(Math.trunc(value)) : formatF(value, 1);
}

const value = (text: string) => NumberInput.value(text);

/** Calories as typed, or from the macros when the field is left empty. */
function energyOf(calories: string, protein: string, carbs: string, fat: string): number {
  const typed = value(calories);
  return typed > 0 || trimmingWhitespaces(calories) === "0"
    ? typed
    : NutritionEntry.calories({ protein: value(protein), carbs: value(carbs), fat: value(fat) });
}

export function FoodEntrySheet({
  entry,
  onSave,
  onDelete,
  onRelog,
}: {
  entry: NutritionEntry;
  onSave: (entry: NutritionEntry) => void;
  onDelete: (entry: NutritionEntry) => void;
  /** Logs the same item again, today. Offered on an item from another day. */
  onRelog?: (entry: NutritionEntry) => void;
}) {
  const app = useApp();
  const display = app.display;
  const whole = (v: number) => NumberDisplay.whole(display, v);

  const [name, setName] = useState(entry.name);
  const [amount, setAmountState] = useState<number>(entry.amount ?? 0);
  const [amountText, setAmountText] = useState(entry.amount === undefined ? "" : plain(entry.amount));
  /** The item at `base.amount`, the numbers the amount scales from. */
  const [base, setBase] = useState<NutritionEntry>(entry);
  const [calories, setCalories] = useState(plain(entry.calories));
  const [protein, setProtein] = useState(plain(entry.protein));
  const [carbs, setCarbs] = useState(plain(entry.carbs));
  const [fat, setFat] = useState(plain(entry.fat));
  const [meal, setMeal] = useState<Meal>(() => heading(entry));
  const [dayKey, setDayKey] = useState(entry.date);
  const [dayDate, setDayDate] = useState<Date | undefined>(undefined);
  /** Whether anything has been changed yet: touched, not merely different. */
  const [touched, setTouched] = useState(false);
  const [check, setCheck] = useState<Check>({ kind: "idle" });
  const [focused, setFocused] = useState<Field | undefined>(undefined);
  const amountRef = useRef<HTMLInputElement>(null);

  const energy = energyOf(calories, protein, carbs, fat);

  /** What is on screen, as it would be saved. */
  const edited: NutritionEntry = (() => {
    const trimmed = trimmingWhitespaces(name);
    let result = NutritionEntry.with(entry, {
      name: trimmed.length === 0 ? entry.name : trimmed,
      calories: energy,
      protein: value(protein),
      carbs: value(carbs),
      fat: value(fat),
      amount: entry.amount === undefined || amount <= 0 ? undefined : amount,
    });
    result = NutritionEntry.filed(result, { under: meal });
    if (dayDate !== undefined && dayKey !== entry.date) result = NutritionEntry.moved(result, { to: dayDate });
    return result;
  })();

  // MARK: - Chrome

  const grip = (
    <div aria-hidden style={{ alignSelf: "stretch", display: "flex", justifyContent: "center", paddingBottom: 18, flexShrink: 0 }}>
      <div style={{ width: 36, height: 5, borderRadius: SL.Radius.pill, background: SL.Surface.hairlineStrong }} />
    </div>
  );

  const eyebrow = (text: string, style?: CSSProperties) => (
    <Text size={SL.TypeSize.micro} weight={SL.Weight.medium} tracking={SL.TypeSize.micro * 0.06} color={SL.Ink.tertiary} style={style}>
      {text}
    </Text>
  );

  /** Kept as a favorite: one tap to log it again from Add food or the quick adds. */
  const isFavorite = app.isFavorite(entry);
  const favoriteButton = (
    <SLPress
      scale={0.9}
      bounces
      aria-label={isFavorite ? "Remove from favorites" : "Add to favorites"}
      onPress={() => {
        app.toggleFavorite(entry);
        if (!isFavorite) SLSound.play("pop");
      }}
      style={{ borderRadius: "50%", flexShrink: 0 }}
    >
      <div style={{ width: SL.Space.hitMin, height: SL.Space.hitMin, borderRadius: "50%", background: SL.Surface.raised2, display: "grid", placeItems: "center" }}>
        <SFSymbol name={isFavorite ? "star.fill" : "star"} size={18} weight={600} color={isFavorite ? SL.Signal.action : SL.Ink.secondary} />
      </div>
    </SLPress>
  );

  /** The hour is said only when the entry carries one; it is never derived from the meal it is filed under. */
  const standing = (() => {
    const title = MealSection.title({ of: Meal.fromRawValue(entry.meal) ?? Meal.snack });
    if (!entry.loggedAt) return title;
    return `${title} · logged ${NumberDisplay.clock(display, entry.loggedAt)}`;
  })();

  /** The name, typed over in place, and where it sits in the day. */
  const head = (
    <VStack alignment="leading" spacing={0} style={{ alignSelf: "stretch" }}>
      <HStack alignment="top" spacing={SL.Space.s3} style={{ alignSelf: "stretch" }}>
        <input
          className="sl-stepper-field"
          aria-label="Name"
          placeholder="Name"
          value={name}
          autoCapitalize="sentences"
          enterKeyHint="done"
          onFocus={() => setFocused("name")}
          onBlur={() => setFocused((f) => (f === "name" ? undefined : f))}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
          }}
          onChange={(e) => {
            setName(e.target.value);
            setTouched(true);
          }}
          style={{ ...bareInput, ...slFont(26, SL.Weight.semibold), color: SL.Ink.primary, flex: "1 1 0", minHeight: SL.Space.hitMin }}
        />
        {favoriteButton}
      </HStack>
      <HStack spacing={6} style={{ paddingTop: SL.Space.s1 }}>
        <Text {...slBody()} numerals color={SL.Ink.secondary}>
          {standing}
        </Text>
        {focused !== "name" && <SFSymbol name="pencil" size={11} weight={600} color={SL.Ink.tertiary} />}
      </HStack>
    </VStack>
  );

  // MARK: - How much of it

  const step = NutritionEntry.step(entry);
  const stepLabel = trimmingWhitespaces(`${NumberDisplay.number(display, step)} ${entry.unit ?? ""}`).toUpperCase();

  /** A new amount: the numbers follow it from the base. */
  const setAmount = (next: number, typed: boolean) => {
    setAmountState(next);
    if (!typed) setAmountText(plain(next));
    const scaled = NutritionEntry.scaled(base, { to: next });
    setCalories(plain(scaled.calories));
    setProtein(plain(scaled.protein));
    setCarbs(plain(scaled.carbs));
    setFat(plain(scaled.fat));
    setTouched(true);
  };

  /** The step never takes the amount to nothing: an item that is not eaten is deleted, which is its own action below. */
  const canChange = (delta: number) => amount + delta >= step;
  const change = (delta: number) => {
    if (!canChange(delta)) return;
    amountRef.current?.blur();
    setAmount(rounded((amount + delta) * 10) / 10, false);
  };

  /** A number typed over: from now on the amount scales from what is on screen. */
  const rebase = (next: { calories: string; protein: string; carbs: string; fat: string }) => {
    setBase(
      NutritionEntry.with(entry, {
        calories: energyOf(next.calories, next.protein, next.carbs, next.fat),
        protein: value(next.protein),
        carbs: value(next.carbs),
        fat: value(next.fat),
        amount: entry.amount === undefined || amount <= 0 ? undefined : amount,
      }),
    );
    setTouched(true);
  };

  const stepButton = (symbol: string, delta: number, label: string) => (
    <Pressable
      onPress={() => change(delta)}
      disabled={!canChange(delta)}
      aria-label={label}
      style={{ background: "transparent", minWidth: SL.Space.hitMin, minHeight: SL.Space.hitMin, display: "grid", placeItems: "center", flexShrink: 0 }}
    >
      <SFSymbol name={symbol} size={SL.TypeSize.title} weight={500} color={canChange(delta) ? SL.Ink.primary : SL.Ink.tertiary} />
    </Pressable>
  );

  /** The stepper, with the amount typed straight in the middle of it. The label says what one tap is worth. */
  const quantity = (
    <VStack alignment="leading" spacing={0} style={{ alignSelf: "stretch", paddingTop: SL.Space.s5 }}>
      {eyebrow(`AMOUNT · PER ${stepLabel}`)}
      <HStack
        spacing={0}
        style={{
          alignSelf: "stretch",
          paddingLeft: 6,
          paddingRight: 6,
          minHeight: 56,
          marginTop: SL.Space.s2,
          borderRadius: SL.Radius.lg,
          background: SL.Surface.raised2,
          boxShadow: `inset 0 0 0 ${SL.Metric.border}px ${focused === "amount" ? SL.Signal.action : "transparent"}`,
        }}
      >
        {stepButton("minus", -step, "Less")}
        <Spacer minLength={0} />
        <div onClick={() => amountRef.current?.focus()} style={{ display: "flex", alignItems: "baseline", gap: 6, cursor: "text" }}>
          <input
            ref={amountRef}
            className="sl-stepper-field"
            aria-label="Amount"
            inputMode="decimal"
            value={amountText}
            size={Math.max(1, amountText.length)}
            onFocus={(e) => {
              setFocused("amount");
              selectAllOnFocus(e);
            }}
            onBlur={() => setFocused((f) => (f === "amount" ? undefined : f))}
            onChange={(e) => {
              const filtered = NumberInput.numericOnly(e.target.value);
              setAmountText(filtered);
              const typed = value(filtered);
              if (typed > 0) setAmount(typed, true);
            }}
            style={{ ...bareInput, ...slFont(28, SL.Weight.semibold), ...slNumerals, color: SL.Ink.primary, textAlign: "right", width: `${Math.max(1, amountText.length) + 0.5}ch` }}
          />
          <Text size={SL.TypeSize.lead} weight={SL.Weight.medium} color={SL.Ink.secondary}>
            {entry.unit ?? ""}
          </Text>
        </div>
        <Spacer minLength={0} />
        {stepButton("plus", step, "More")}
      </HStack>
    </VStack>
  );

  // MARK: - What that comes to

  const fields: Record<"calories" | "protein" | "carbs" | "fat", [string, (v: string) => void]> = {
    calories: [calories, setCalories],
    protein: [protein, setProtein],
    carbs: [carbs, setCarbs],
    fat: [fat, setFat],
  };

  const numberField = (title: string, which: "calories" | "protein" | "carbs" | "fat") => {
    const [text, set] = fields[which];
    return (
      <label
        key={which}
        style={{
          flex: "1 1 0",
          minWidth: 0,
          display: "flex",
          flexDirection: "column",
          gap: 2,
          paddingLeft: 10,
          paddingRight: 10,
          paddingTop: 8,
          paddingBottom: 8,
          borderRadius: SL.Radius.md,
          background: SL.Surface.raised2,
          boxShadow: `inset 0 0 0 ${SL.Metric.border}px ${focused === which ? SL.Signal.action : "transparent"}`,
          cursor: "text",
        }}
      >
        <Text size={SL.TypeSize.micro} weight={SL.Weight.regular} color={SL.Ink.tertiary} lineLimit={1} minimumScaleFactor={0.7} style={{ maxWidth: "100%" }}>
          {title}
        </Text>
        <input
          className="sl-stepper-field"
          aria-label={title}
          inputMode="decimal"
          value={text}
          placeholder={which === "calories" ? plain(energy) : "0"}
          onFocus={(e) => {
            setFocused(which);
            selectAllOnFocus(e);
          }}
          onBlur={() => setFocused((f) => (f === which ? undefined : f))}
          onChange={(e) => {
            const filtered = NumberInput.numericOnly(e.target.value);
            set(filtered);
            rebase({ calories, protein, carbs, fat, [which]: filtered });
          }}
          style={{ ...bareInput, ...slFont(SL.TypeSize.lead, SL.Weight.semibold), ...slNumerals, color: SL.Ink.primary, width: "100%" }}
        />
      </label>
    );
  };

  /** The four numbers, each a field: the amount fills them in, and any of them can be written over. */
  const numbers = (
    <VStack alignment="leading" spacing={SL.Space.s2} style={{ alignSelf: "stretch", alignItems: "stretch", paddingTop: entry.amount !== undefined ? SL.Space.s4 : SL.Space.s5 }}>
      {eyebrow(entry.amount !== undefined ? "FOR THIS AMOUNT" : "VALUES")}
      <HStack alignment="top" spacing={SL.Space.s2} style={{ alignSelf: "stretch" }}>
        {numberField("kcal", "calories")}
        {numberField("Protein g", "protein")}
        {numberField("Carbs g", "carbs")}
        {numberField("Fat g", "fat")}
      </HStack>
    </VStack>
  );

  // MARK: - A second opinion

  const askTally = async () => {
    setCheck({ kind: "asking" });
    const asked = edited;
    const outcome = await app.scanMeal(FoodCheck.request(asked));
    if (outcome.kind === "answer") {
      const verdict = FoodCheck.verdict(asked, outcome.value);
      setCheck(verdict ? { kind: "verdict", value: verdict } : { kind: "failed", value: "Tally couldn't put numbers on this one. Try a more specific name." });
    } else {
      setCheck({ kind: "failed", value: outcome.value });
    }
  };

  const compare = (title: string, mine: number, tally: number) => (
    <VStack key={title} alignment="leading" spacing={1} role="group" aria-label={`${title}, Tally ${whole(tally)}, yours ${whole(mine)}`} style={{ flex: "1 1 0", minWidth: 0, ...slNumerals }}>
      <Text size={SL.TypeSize.micro} weight={SL.Weight.regular} color={SL.Ink.tertiary}>
        {title}
      </Text>
      <Text {...slBody(SL.Weight.semibold)} numerals color={SL.Ink.primary}>
        {whole(tally)}
      </Text>
      <Text size={SL.TypeSize.micro} weight={SL.Weight.regular} numerals color={SL.Ink.secondary}>
        {`yours ${whole(mine)}`}
      </Text>
    </VStack>
  );

  const verdictView = (verdict: FoodCheck_Verdict) => {
    const shown = edited;
    const headline =
      verdict.kind === "close"
        ? "Looks right"
        : verdict.kind === "higher"
          ? `Tally thinks it's more: ${whole(verdict.calories)} kcal`
          : `Tally thinks it's less: ${whole(verdict.calories)} kcal`;
    return (
      <VStack alignment="leading" spacing={SL.Space.s3} style={{ alignSelf: "stretch", alignItems: "stretch" }}>
        <HStack alignment="top" spacing={SL.Space.s3}>
          <SFSymbol
            name={verdict.kind === "close" ? "checkmark.circle.fill" : "sparkles"}
            size={18}
            weight={600}
            color={verdict.kind === "close" ? SL.Signal.action : SL.Signal.attention}
            style={{ flexShrink: 0, marginTop: 1 }}
          />
          <VStack alignment="leading" spacing={2} style={{ flex: "1 1 0", minWidth: 0 }}>
            <Text {...slBody(SL.Weight.semibold)} numerals color={SL.Ink.primary}>
              {headline}
            </Text>
            {verdict.say.length > 0 && (
              <Text {...slMeta()} color={SL.Ink.secondary}>
                {verdict.say}
              </Text>
            )}
          </VStack>
        </HStack>
        <HStack spacing={0} alignment="top">
          {compare("kcal", shown.calories, verdict.calories)}
          {compare("Protein", shown.protein, verdict.protein)}
          {compare("Carbs", shown.carbs, verdict.carbs)}
          {compare("Fat", shown.fat, verdict.fat)}
        </HStack>
        {verdict.kind !== "close" && (
          <HStack spacing={SL.Space.s2}>
            <SLPress
              scale={0.95}
              onPress={() => {
                const applied = FoodCheck.applied(verdict, edited);
                const next = { calories: plain(applied.calories), protein: plain(applied.protein), carbs: plain(applied.carbs), fat: plain(applied.fat) };
                setCalories(next.calories);
                setProtein(next.protein);
                setCarbs(next.carbs);
                setFat(next.fat);
                rebase(next);
                setCheck({ kind: "applied" });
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
                  minHeight: 38,
                  borderRadius: SL.Radius.pill,
                  background: SL.Signal.action,
                }}
              >
                Use Tally's numbers
              </span>
            </SLPress>
            <Pressable
              onPress={() => setCheck({ kind: "idle" })}
              style={{ ...slFont(SL.TypeSize.body, SL.Weight.medium), color: SL.Ink.secondary, minHeight: 38, background: "transparent" }}
            >
              Keep mine
            </Pressable>
          </HStack>
        )}
        <Text size={SL.TypeSize.micro} weight={SL.Weight.regular} color={SL.Ink.tertiary}>
          An AI estimate — a label or a scale beats it.
        </Text>
      </VStack>
    );
  };

  /** Tally reads the item as written and says what it would log for it. */
  const tallyCheck = (() => {
    let content;
    switch (check.kind) {
      case "idle":
      case "applied": {
        const applied = check.kind === "applied";
        content = (
          <Pressable
            onPress={() => void askTally()}
            style={{ display: "flex", alignItems: "center", gap: SL.Space.s3, width: "100%", background: "transparent", textAlign: "left" }}
          >
            <span style={{ width: 32, height: 32, borderRadius: "50%", background: SL.Signal.action, display: "grid", placeItems: "center", flexShrink: 0 }}>
              <SFSymbol name="sparkles" size={15} weight={600} color={SL.Signal.onAction} />
            </span>
            <VStack alignment="leading" spacing={1} style={{ flex: "1 1 0", minWidth: 0 }}>
              <Text {...slBody(SL.Weight.semibold)} color={SL.Ink.primary}>
                {applied ? "Tally's numbers are in" : "Check with Tally"}
              </Text>
              <Text {...slMeta()} color={SL.Ink.secondary}>
                {applied ? "Save to keep them, or check again." : "AI double-checks these numbers"}
              </Text>
            </VStack>
            <SLGlyph name="chevronRight" size={13} color={SL.Ink.tertiary} />
          </Pressable>
        );
        break;
      }
      case "asking":
        // The design system's loading state: a quiet line, never a spinner.
        content = (
          <HStack spacing={SL.Space.s3} role="status" style={{ minHeight: 32 }}>
            <SFSymbol name="sparkles" size={15} weight={600} color={SL.Signal.action} />
            <Text {...slBody()} color={SL.Ink.secondary}>
              Tally is checking…
            </Text>
          </HStack>
        );
        break;
      case "failed":
        content = (
          <HStack alignment="top" spacing={SL.Space.s3}>
            <SFSymbol name="exclamationmark.circle.fill" size={16} weight={600} color={SL.Signal.attention} style={{ flexShrink: 0, marginTop: 1 }} />
            <VStack alignment="leading" spacing={SL.Space.s1} style={{ flex: "1 1 0", minWidth: 0 }}>
              <Text {...slMeta()} color={SL.Ink.primary}>
                {check.value}
              </Text>
              <Pressable
                onPress={() => void askTally()}
                style={{ ...slFont(SL.TypeSize.meta, SL.Weight.semibold), color: SL.Signal.action, background: "transparent", minHeight: 32 }}
              >
                Try again
              </Pressable>
            </VStack>
          </HStack>
        );
        break;
      case "verdict":
        content = verdictView(check.value);
        break;
    }
    return (
      <div
        aria-live="polite"
        style={{
          alignSelf: "stretch",
          display: "flex",
          flexDirection: "column",
          marginTop: SL.Space.s4,
          padding: SL.Space.s3,
          borderRadius: SL.Radius.lg,
          background: SL.Surface.raised2,
          boxShadow: `inset 0 0 0 ${SL.Metric.border}px ${colorOpacity(SL.Signal.action, 0.3)}`,
        }}
      >
        {content}
      </div>
    );
  })();

  // MARK: - Which day

  /** The last two weeks, today first. An item moved to another day goes there with its meal's usual time. */
  const dayOptions = (() => {
    const today = startOfDay(new Date());
    return Array.from({ length: 14 }, (_, back) => {
      const date = addDays(today, -back);
      const label = back === 0 ? "Today" : back === 1 ? "Yesterday" : formatEnUS(date, "EEEE d MMM");
      return { key: Schedule.dateKey(date), date, label };
    });
  })();
  const currentDay = dayOptions.find((o) => o.key === dayKey)?.label ?? dayKey;

  const dayRow = (
    <HStack style={{ alignSelf: "stretch", paddingTop: SL.Space.s4 }}>
      {eyebrow("DAY")}
      <Spacer />
      <Menu
        aria-label={`Day, ${currentDay}`}
        entries={dayOptions.map((option) => ({
          kind: "button" as const,
          title: option.label,
          checked: option.key === dayKey,
          action: () => {
            setDayKey(option.key);
            setDayDate(option.date);
            setTouched(true);
          },
        }))}
        label={
          <HStack
            spacing={6}
            style={{
              ...slFont(SL.TypeSize.body, SL.Weight.semibold),
              color: SL.Ink.primary,
              paddingLeft: SL.Space.s3,
              paddingRight: SL.Space.s3,
              minHeight: 40,
              borderRadius: SL.Radius.pill,
              background: SL.Surface.raised2,
            }}
          >
            <SFSymbol name="calendar" size={13} weight={600} />
            <span>{currentDay}</span>
            <SLGlyph name="chevronDown" size={11} />
          </HStack>
        }
      />
    </HStack>
  );

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "stretch",
        flex: "1 1 0",
        minHeight: 0,
        height: "100%",
        paddingLeft: SL.Space.gutterSession,
        paddingRight: SL.Space.gutterSession,
        paddingTop: 10,
        paddingBottom: `calc(34px + env(safe-area-inset-bottom))`,
        background: SL.Surface.raised,
      }}
    >
      <Presentation detents={[{ fraction: 0.94 }]} dragIndicator="hidden" background={SL.Surface.raised} />
      {grip}

      {/* The item scrolls and the actions stay put. */}
      <ScrollView style={{ flex: "1 1 0" }}>
        <VStack alignment="leading" spacing={0} style={{ paddingBottom: SL.Space.s4, alignItems: "stretch" }}>
          {head}
          {entry.amount !== undefined && quantity}
          {numbers}
          {tallyCheck}

          {eyebrow("MEAL", { paddingTop: SL.Space.s6, paddingBottom: SL.Space.s2 })}
          <MealSegment
            selection={{
              value: meal,
              set: (next) => {
                if (next !== meal) setTouched(true);
                setMeal(next);
              },
            }}
          />

          {dayRow}
        </VStack>
      </ScrollView>

      {onRelog && entry.date !== Schedule.dateKey(new Date()) && (
        <div style={{ display: "flex", flexDirection: "column", paddingBottom: SL.Space.s2, flexShrink: 0 }}>
          <SLOutlineButton onPress={() => onRelog(edited)}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
              <SFSymbol name="arrow.uturn.forward" size={SL.TypeSize.body} />
              Log again today
            </span>
          </SLOutlineButton>
        </div>
      )}

      <div style={{ display: "flex", flexDirection: "column", flexShrink: 0 }}>
        <SLPrimaryButton disabled={!touched || deepEqual(edited, entry) || energy <= 0} onPress={() => onSave(edited)}>
          Save
        </SLPrimaryButton>
      </div>

      <Pressable
        onPress={() => onDelete(entry)}
        style={{ background: "transparent", minHeight: SL.Space.hitMin, width: "100%", display: "grid", placeItems: "center", flexShrink: 0 }}
      >
        <Text {...slBody(SL.Weight.medium)} color={SL.Ink.secondary}>
          Delete
        </Text>
      </Pressable>
    </div>
  );
}
