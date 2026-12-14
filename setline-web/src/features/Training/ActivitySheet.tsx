// ActivitySheet.swift — cardio, stretching or a warm-up: set it, run its
// timer, log it. One sheet and one decision at a time: what it is, the two or
// three settings it has, then the timer. Everything starts from what you did
// the last time, so a regular incline walk is one tap.
import { useEffect, useState, type CSSProperties } from "react";
import { SL, slFont } from "../../design/tokens";
import { Alert, ConfirmationDialog, HStack, Spacer, Text, Toggle, VStack } from "../../design/swiftui";
import { SLOutlineButton, SLPrimaryButton, SLQuietButton } from "../../design/SetlineTokens";
import { Presentation, PressButton } from "../../design/support";
import { SFSymbol } from "../../design/SFSymbol";
import { SLChip } from "../../design/components/SLChip";
import { SLOverline, SLSectionHead } from "../../design/components/SLPieces";
import { SLHairline, slBody, slLead, slMeta } from "../../design/components/SLText";
import { useApp } from "../../data/AppState";
import { Schedule } from "../../core/Engine/Schedule";
import { BodyProfile } from "../../core/Progress/EnergyCheck";
import {
  DayActivity, GeneralWarmup, HeartZone, Machine, RoutineClock,
  type DayActivity_Kind, type DayActivity_Machine, type DayActivity_Setting,
} from "../../core/Domain/DayActivity";
import type { WorkoutDay } from "../../core/Domain/Model";
import { ActivityPlan } from "../../core/Domain/ActivityPlan";
import { WeekPlan } from "../../core/Engine/WeekPlan";
import { BodyProfilePreference } from "../Nutrition/PlanViews";
import { bareInput } from "../Nutrition/AddFoodSheet";

export type ActivitySheet_Opening =
  | { kind: "new"; value: DayActivity_Kind }
  | { kind: "edit"; value: DayActivity }
  /** Today's planned one, started or logged from the card. */
  | { kind: "planned"; value: ActivityPlan }
  /** Cardio or stretching put on a date ahead; with a kind, the day is being made a cardio day or a stretching day. */
  | { kind: "plan"; date: Date; preset?: DayActivity_Kind; weekly?: boolean }
  | { kind: "editPlan"; value: ActivityPlan; date: Date }
  /** A day gone by: what was done on it, logged for that date. */
  | { kind: "logOn"; date: Date; preset: DayActivity_Kind };

export const ActivitySheet_openingID = (opening: ActivitySheet_Opening): string => {
  switch (opening.kind) {
    case "new":
      return `activity-${opening.value}`;
    case "edit":
      return `activity-${opening.value.id}`;
    case "planned":
      return `activity-planned-${opening.value.id}`;
    case "plan":
      return `activity-plan-${Schedule.dateKey(opening.date)}-${opening.preset ?? "any"}`;
    case "editPlan":
      return `activity-editplan-${opening.value.id}`;
    case "logOn":
      return `activity-log-${Schedule.dateKey(opening.date)}-${opening.preset}`;
  }
};

/** "Sunday 20 Dec" */
export const ActivitySheet_dayAndDate = (date: Date): string =>
  `${WeekPlan.fullWeekday(date)} ${date.getDate()} ${date.toLocaleDateString("en-US", { month: "short" })}`;

export const ActivitySheet_kindTitle = (kind: DayActivity_Kind): string =>
  kind === "cardio" ? "Cardio" : kind === "stretch" ? "Stretching" : "Warm-up";

const card: CSSProperties = {
  alignSelf: "stretch",
  display: "flex",
  flexDirection: "column",
  padding: `0 ${SL.Space.s4 + SL.Metric.border}px`,
  borderRadius: SL.Radius.lg,
  background: SL.Surface.raised,
  boxShadow: `inset 0 0 0 1px ${SL.Surface.hairline}`,
};

export function ActivitySheet({
  opening,
  workout,
  history,
  onClose,
  onRunning,
  onSaved,
}: {
  opening: ActivitySheet_Opening;
  /** Today's workout, which the warm-up is chosen for. */
  workout: WorkoutDay | undefined;
  history: DayActivity[];
  onClose: () => void;
  /** While the timer runs the sheet does not close on a stray tap. */
  onRunning?: (running: boolean) => void;
  /** Called once something is planned or logged, before the sheet closes. */
  onSaved?: () => void;
}) {
  const app = useApp();
  const editing = opening.kind === "edit" ? opening.value : undefined;
  const editingPlan = opening.kind === "editPlan" ? opening.value : undefined;
  const startedPlan = opening.kind === "planned" ? opening.value : undefined;
  const planDate = opening.kind === "plan" || opening.kind === "editPlan" ? opening.date : undefined;
  /** A day gone by, logged for its own date. */
  const logDate = opening.kind === "logOn" ? opening.date : undefined;
  /** Cardio or stretching chosen before the sheet opened: no picker then. */
  const presetKind = opening.kind === "plan" ? opening.preset : opening.kind === "logOn" ? opening.preset : undefined;
  const weekday = planDate ? WeekPlan.fullWeekday(planDate) : logDate ? WeekPlan.fullWeekday(logDate) : "";

  const [initial] = useState(() => {
    const fromPlan = editingPlan ?? startedPlan;
    const kind: DayActivity_Kind =
      opening.kind === "edit" ? opening.value.kind : opening.kind === "new" ? opening.value : fromPlan ? fromPlan.kind : (presetKind ?? "cardio");
    const base =
      opening.kind === "edit" ? opening.value : fromPlan ? ActivityPlan.activity(fromPlan, fromPlan.date) : DayActivity.lastKind(history, kind);
    const machine: DayActivity_Machine = base?.machine ?? DayActivity.lastKind(history, "cardio")?.machine ?? "inclineWalk";
    const defaults = Machine.defaults(machine);
    return {
      kind,
      machine,
      minutes: base?.minutes ?? (kind === "stretch" ? 15 : defaults.minutes),
      incline: base?.incline ?? defaults.incline ?? 12,
      speed: base?.speed ?? defaults.speed ?? 5,
      level: base?.level ?? defaults.level ?? 8,
      zone: base?.zone ?? (kind === "cardio" ? 2 : undefined),
      link: base?.link ?? DayActivity.lastKind(history, "stretch")?.link ?? "",
      weekly: editingPlan?.weekly ?? (opening.kind === "plan" ? (opening.weekly ?? true) : true),
    };
  });
  const [kind, setKind] = useState<DayActivity_Kind>(initial.kind);
  const [machine, setMachine] = useState<DayActivity_Machine>(initial.machine);
  const [minutes, setMinutes] = useState(initial.minutes);
  const [incline, setIncline] = useState(initial.incline);
  const [speed, setSpeed] = useState(initial.speed);
  const [level, setLevel] = useState(initial.level);
  const [zone, setZone] = useState<number | undefined>(initial.zone);
  const [link, setLink] = useState(initial.link);
  const [weekly, setWeekly] = useState(initial.weekly);
  const [confirmsRemovePlan, setConfirmsRemovePlan] = useState(false);

  const [startedAt, setStartedAt] = useState<number | undefined>(undefined);
  const [pausedAt, setPausedAt] = useState<number | undefined>(undefined);
  const [pausedFor, setPausedFor] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [confirmsDelete, setConfirmsDelete] = useState(false);

  const running = startedAt !== undefined;
  const warmup = GeneralWarmup.make(workout?.exercises.map((e) => e.exerciseID) ?? []);
  const steps = kind === "warmup" ? warmup.moves.map((m) => m.seconds) : [Math.max(1, minutes) * 60];
  const total = steps.reduce((sum, s) => sum + s, 0);

  // The clock ticks while the timer runs, and the screen is kept awake.
  useEffect(() => {
    onRunning?.(running);
    if (!running) return;
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    let lock: { release: () => Promise<void> } | undefined;
    const wake = (navigator as Navigator & { wakeLock?: { request: (type: "screen") => Promise<{ release: () => Promise<void> }> } }).wakeLock;
    wake?.request("screen").then((l) => (lock = l)).catch(() => undefined);
    return () => {
      window.clearInterval(timer);
      void lock?.release().catch(() => undefined);
      onRunning?.(false);
    };
  }, [running, onRunning]);

  const elapsedAt = (at: number) => (startedAt === undefined ? 0 : Math.max(0, ((pausedAt ?? at) - startedAt) / 1000 - pausedFor));
  const ran = elapsedAt(now);
  const position = running ? RoutineClock.position(steps, ran) : undefined;
  const done = running && position === undefined;

  // A buzz once when the time is up, where the device can.
  useEffect(() => {
    if (done) navigator.vibrate?.(200);
  }, [done]);

  const linkURL = (() => {
    const text = link.trim();
    if (text === "") return undefined;
    try {
      const url = new URL(text.includes("://") ? text : `https://${text}`);
      return url.hostname.includes(".") ? url.toString() : undefined;
    } catch {
      return undefined;
    }
  })();

  const age = (() => {
    const profile = BodyProfilePreference.profile;
    if (profile === undefined) return undefined;
    const value = BodyProfile.age(profile);
    return value >= 13 && value <= 100 ? value : undefined;
  })();

  // MARK: - Settings

  const choose = (option: DayActivity_Machine) => {
    setMachine(option);
    const last = DayActivity.lastMachine(app.dayActivities, option);
    const defaults = Machine.defaults(option);
    setMinutes(last?.minutes ?? defaults.minutes);
    const nextIncline = last?.incline ?? defaults.incline;
    if (nextIncline !== undefined) setIncline(nextIncline);
    const nextSpeed = last?.speed ?? defaults.speed;
    if (nextSpeed !== undefined) setSpeed(nextSpeed);
    const nextLevel = last?.level ?? defaults.level;
    if (nextLevel !== undefined) setLevel(nextLevel);
  };

  const pickKind = (option: DayActivity_Kind) => {
    if (option === kind) return;
    setKind(option);
    if (option === "stretch") setMinutes(DayActivity.lastKind(app.dayActivities, "stretch")?.minutes ?? 15);
    if (option === "cardio") {
      choose(machine);
      if (zone === undefined) setZone(2);
    }
  };

  const roundButton = (symbol: string, label: string, action: () => void) => (
    <PressButton
      onPress={action}
      aria-label={label}
      style={(pressed) => ({
        width: SL.Space.hitMin,
        height: SL.Space.hitMin,
        display: "grid",
        placeItems: "center",
        flexShrink: 0,
        transform: pressed ? "scale(0.9)" : undefined,
        transition: "transform 0.12s",
      })}
    >
      <span style={{ width: 36, height: 36, borderRadius: "50%", background: SL.Surface.raised2, display: "grid", placeItems: "center" }}>
        <SFSymbol name={symbol} size={14} weight={600} color={SL.Ink.primary} />
      </span>
    </PressButton>
  );

  /** Label on the left, − value + on the right: one line a setting. */
  const adjustRow = (label: string, value: string, minus: () => void, plus: () => void) => (
    <HStack spacing={SL.Space.s2} style={{ alignSelf: "stretch", minHeight: 56 }}>
      <Text {...slBody()} color={SL.Ink.secondary}>
        {label}
      </Text>
      <Spacer minLength={SL.Space.s2} />
      {roundButton("minus", `Less ${label.toLowerCase()}`, minus)}
      <Text size={SL.TypeSize.lead} weight={SL.Weight.semibold} numerals color={SL.Ink.primary} aria-label={`${label} ${value}`} style={{ minWidth: 84, textAlign: "center", whiteSpace: "nowrap" }}>
        {value}
      </Text>
      {roundButton("plus", `More ${label.toLowerCase()}`, plus)}
    </HStack>
  );

  const minutesRow = adjustRow(
    "Minutes",
    String(minutes),
    () => setMinutes((m) => Math.max(1, m - (m > 10 ? 5 : 1))),
    () => setMinutes((m) => Math.min(240, m + (m >= 10 ? 5 : 1))),
  );

  const settingRow = (setting: DayActivity_Setting) => {
    switch (setting) {
      case "incline":
        return adjustRow("Incline", `${DayActivity.number(incline)} %`, () => setIncline((v) => Math.max(0, v - 0.5)), () => setIncline((v) => Math.min(30, v + 0.5)));
      case "speed":
        return adjustRow(
          "Speed",
          `${DayActivity.number(speed)} km/h`,
          () => setSpeed((v) => Math.max(1, Math.round((v - 0.5) * 10) / 10)),
          () => setSpeed((v) => Math.min(25, Math.round((v + 0.5) * 10) / 10)),
        );
      case "level":
        return adjustRow("Level", String(level), () => setLevel((v) => Math.max(1, v - 1)), () => setLevel((v) => Math.min(30, v + 1)));
    }
  };

  /** "Easy: you can still talk in full sentences. About 112–131 bpm." */
  const zoneLine = (() => {
    if (zone === undefined) return "Not set. Tap a zone to keep it with the walk.";
    let line = HeartZone.feel(zone);
    if (age !== undefined) {
      const range = HeartZone.range(zone, age);
      line += ` About ${range.low}–${range.high} bpm.`;
    }
    return line;
  })();

  const zonePicker = (
    <VStack alignment="leading" spacing={SL.Space.s2} style={{ alignSelf: "stretch" }}>
      <SLOverline text="Heart-rate zone" style={{ paddingLeft: SL.Space.s1 }} />
      <HStack spacing={6} style={{ alignSelf: "stretch" }}>
        {HeartZone.zones.map((value) => {
          const chosen = zone === value;
          return (
            <PressButton
              key={value}
              onPress={() => setZone(chosen ? undefined : value)}
              aria-label={`Zone ${value}`}
              aria-pressed={chosen}
              style={{
                flex: "1 1 0",
                minHeight: SL.Space.hitMin,
                display: "grid",
                placeItems: "center",
                borderRadius: SL.Radius.md,
                background: chosen ? SL.Surface.raised2 : SL.Surface.raised,
                boxShadow: `inset 0 0 0 1px ${chosen ? SL.Surface.selection : SL.Surface.hairlineStrong}`,
                ...slFont(SL.TypeSize.lead, chosen ? SL.Weight.semibold : SL.Weight.medium),
                color: chosen ? SL.Ink.primary : SL.Ink.secondary,
              }}
            >
              {value}
            </PressButton>
          );
        })}
      </HStack>
      <Text {...slMeta()} numerals color={SL.Ink.secondary} style={{ paddingLeft: SL.Space.s1 }}>
        {zoneLine}
      </Text>
    </VStack>
  );

  const cardioSettings = (
    <VStack alignment="leading" spacing={SL.Space.s4} style={{ alignSelf: "stretch" }}>
      <div style={{ alignSelf: "stretch", display: "flex", gap: SL.Space.s2, overflowX: "auto", scrollbarWidth: "none", flexShrink: 0 }}>
        {Machine.all.map((option) => (
          <SLChip key={option} title={Machine.title(option)} look={machine === option ? "selected" : "unselected"} action={() => choose(option)} />
        ))}
      </div>
      <div style={card}>
        {minutesRow}
        {Machine.settings(machine).map((setting) => (
          <div key={setting} style={{ display: "flex", flexDirection: "column" }}>
            <SLHairline />
            {settingRow(setting)}
          </div>
        ))}
      </div>
      {zonePicker}
    </VStack>
  );

  const stretchSettings = (
    <VStack alignment="leading" spacing={SL.Space.s4} style={{ alignSelf: "stretch" }}>
      <div style={card}>{minutesRow}</div>
      <VStack alignment="leading" spacing={SL.Space.s2} style={{ alignSelf: "stretch" }}>
        <SLOverline text="Follow along · optional" style={{ paddingLeft: SL.Space.s1 }} />
        <HStack spacing={SL.Space.s2} style={{ alignSelf: "stretch" }}>
          <input
            className="sl-stepper-field"
            aria-label="Video link"
            placeholder="Paste a video link"
            value={link}
            inputMode="url"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            onChange={(e) => setLink(e.target.value)}
            style={{
              ...bareInput,
              ...slFont(SL.TypeSize.body, SL.Weight.regular),
              color: SL.Ink.primary,
              flex: "1 1 0",
              minHeight: 48,
              padding: `0 ${SL.Space.s4}px`,
              borderRadius: SL.Radius.md,
              background: SL.Surface.raised2,
            }}
          />
          {linkURL !== undefined && (
            <div style={{ flexShrink: 0 }}>
              <SLOutlineButton onPress={() => window.open(linkURL, "_blank", "noopener")} style={{ padding: `0 ${SL.Space.s4}px` }}>
                Open
              </SLOutlineButton>
            </div>
          )}
        </HStack>
      </VStack>
      <Text {...slMeta()} color={SL.Ink.tertiary} style={{ paddingLeft: SL.Space.s1 }}>
        Hold each stretch 30–60 seconds, breathing slowly. After training, or on a day off.
      </Text>
    </VStack>
  );

  const warmupMoves = (
    <VStack alignment="leading" spacing={SL.Space.s3} style={{ alignSelf: "stretch" }}>
      <SLSectionHead title={workout ? `For ${workout.short}` : "Full body"} meta={`about ${GeneralWarmup.minutes(warmup)} min`} />
      <div style={card}>
        {warmup.moves.map((move, index) => (
          <div key={move.id} style={{ display: "flex", flexDirection: "column" }}>
            {index > 0 && <SLHairline />}
            <HStack alignment="firstTextBaseline" spacing={SL.Space.s3} style={{ alignSelf: "stretch", padding: "14px 0" }}>
              <Text {...slBody(SL.Weight.medium)} color={SL.Ink.primary}>
                {move.name}
              </Text>
              {move.band && (
                <Text {...slMeta()} color={SL.Ink.tertiary}>
                  band
                </Text>
              )}
              <Spacer minLength={SL.Space.s2} />
              <Text {...slMeta()} color={SL.Ink.secondary} style={{ textAlign: "right" }}>
                {move.detail}
              </Text>
            </HStack>
          </div>
        ))}
      </div>
      <Text {...slMeta()} color={SL.Ink.tertiary} style={{ paddingLeft: SL.Space.s1 }}>
        {`Easy cardio warms you up; the moves wake up the joints ${workout ? "today loads" : "you'll use"}. Each lift still gets its own ramp-up sets.`}
      </Text>
    </VStack>
  );

  // MARK: - Logging

  const cardioSnapshot = (): DayActivity => {
    const settings = Machine.settings(machine);
    return DayActivity.make({
      date: Schedule.dateKey(new Date()),
      kind: "cardio",
      machine,
      minutes,
      incline: settings.includes("incline") ? incline : undefined,
      speed: settings.includes("speed") ? speed : undefined,
      level: settings.includes("level") ? level : undefined,
      zone,
    });
  };

  const log = () => {
    let minutesDone = kind === "warmup" ? Math.max(1, GeneralWarmup.minutes(warmup)) : minutes;
    if (running) minutesDone = Math.max(1, Math.round(Math.min(elapsedAt(Date.now()), total) / 60));
    const date = Schedule.dateKey(new Date());
    let activity: DayActivity =
      kind === "cardio"
        ? cardioSnapshot()
        : kind === "stretch"
          ? DayActivity.make({ date, kind: "stretch", minutes, link: linkURL })
          : DayActivity.make({ date, kind: "warmup", minutes: minutesDone, moves: warmup.moves.map((m) => m.name) });
    activity = { ...activity, minutes: minutesDone };
    if (startedPlan) activity = { ...activity, planID: startedPlan.id };
    if (logDate) {
      // Kept on its own day, at noon, so it sorts within that day.
      const noon = new Date(logDate.getFullYear(), logDate.getMonth(), logDate.getDate(), 12);
      activity = { ...activity, date: Schedule.dateKey(logDate), loggedAt: noon.getTime() / 1000 };
    }
    if (editing) {
      activity = { ...activity, id: editing.id, date: editing.date, loggedAt: editing.loggedAt };
      if (editing.kind === "warmup" && !running) activity = { ...activity, moves: editing.moves, minutes: editing.minutes };
    }
    app.saveActivity(activity);
    onSaved?.();
    onClose();
  };

  // MARK: - The timer

  const start = () => {
    setStartedAt(Date.now());
    setPausedAt(undefined);
    setPausedFor(0);
    setNow(Date.now());
  };

  const togglePause = () => {
    if (pausedAt !== undefined) {
      setPausedFor((p) => p + (Date.now() - pausedAt) / 1000);
      setPausedAt(undefined);
    } else {
      setPausedAt(Date.now());
    }
  };

  /** Jumps to the start of the next move. */
  const skip = (index: number) => {
    if (startedAt === undefined) return;
    const target = RoutineClock.start(index + 1, steps);
    const shift = target - elapsedAt(Date.now());
    setStartedAt(startedAt - shift * 1000);
  };

  const timerTitle = kind === "cardio" ? Machine.title(machine) : kind === "stretch" ? "Stretching" : workout ? `Warm-up for ${workout.short}` : "Warm-up";
  const currentMove = kind === "warmup" && position !== undefined ? warmup.moves[position.index] : undefined;
  const nextMove = kind === "warmup" && position !== undefined ? warmup.moves[position.index + 1] : undefined;

  const timer = (
    <VStack alignment="center" spacing={0} style={{ flex: "1 1 0", alignSelf: "stretch", minHeight: 0 }}>
      <VStack alignment="center" spacing={SL.Space.s3} style={{ alignSelf: "stretch", paddingTop: SL.Space.s6 }}>
        <Text {...slLead()} color={SL.Ink.secondary}>
          {timerTitle}
        </Text>
        {currentMove && (
          <>
            <Text size={SL.TypeSize.title} weight={SL.Weight.semibold} color={SL.Ink.primary} style={{ textAlign: "center" }}>
              {currentMove.name}
            </Text>
            <Text {...slBody()} color={SL.Ink.secondary}>
              {currentMove.detail}
            </Text>
          </>
        )}
        <Text size={76} weight={SL.Weight.semibold} numerals color={done ? SL.Signal.action : SL.Ink.primary} aria-live="polite" style={{ lineHeight: 1.1 }}>
          {position ? RoutineClock.label(position.remaining) : "Done"}
        </Text>
        <div aria-hidden style={{ width: 240, maxWidth: "100%", height: 4, borderRadius: 2, background: SL.Surface.hairlineStrong, overflow: "hidden" }}>
          <div style={{ width: `${Math.min(100, (ran / Math.max(total, 1)) * 100)}%`, height: "100%", background: SL.Ink.secondary }} />
        </div>
        {nextMove ? (
          <Text {...slMeta()} color={SL.Ink.tertiary}>{`Next: ${nextMove.name}`}</Text>
        ) : kind === "cardio" ? (
          <Text {...slMeta()} numerals color={SL.Ink.tertiary}>
            {DayActivity.summary(cardioSnapshot()).replace(`${minutes} min · `, "")}
          </Text>
        ) : null}
        {kind === "stretch" && linkURL !== undefined && (
          <div style={{ paddingTop: SL.Space.s2 }}>
            <SLOutlineButton onPress={() => window.open(linkURL, "_blank", "noopener")} style={{ padding: `0 ${SL.Space.s4}px` }}>
              Open video
            </SLOutlineButton>
          </div>
        )}
      </VStack>
      <Spacer minLength={SL.Space.s4} />
      <VStack alignment="leading" spacing={SL.Space.s2} style={{ alignSelf: "stretch", flexShrink: 0 }}>
        <SLPrimaryButton onPress={log}>{done ? "Log it" : "Finish and log"}</SLPrimaryButton>
        {!done && (
          <HStack spacing={SL.Space.s2} style={{ alignSelf: "stretch" }}>
            <div style={{ flex: "1 1 0", display: "flex", flexDirection: "column" }}>
              <SLOutlineButton onPress={togglePause}>{pausedAt === undefined ? "Pause" : "Resume"}</SLOutlineButton>
            </div>
            {nextMove && position && (
              <div style={{ flex: "1 1 0", display: "flex", flexDirection: "column" }}>
                <SLOutlineButton onPress={() => skip(position.index)}>Next move</SLOutlineButton>
              </div>
            )}
          </HStack>
        )}
        <SLQuietButton
          onPress={() => {
            setStartedAt(undefined);
            setPausedAt(undefined);
          }}
        >
          <span style={{ color: SL.Ink.secondary }}>Stop without logging</span>
        </SLQuietButton>
      </VStack>
    </VStack>
  );

  // MARK: - Every week

  const repeatRow = (
    <div style={{ ...card, padding: `${SL.Space.s3}px ${SL.Space.s4 + SL.Metric.border}px`, minHeight: 56, justifyContent: "center" }}>
      <HStack spacing={SL.Space.s3} style={{ alignSelf: "stretch" }}>
        <VStack alignment="leading" spacing={1} style={{ flex: "1 1 0", minWidth: 0 }}>
          <Text {...slBody(SL.Weight.medium)} color={SL.Ink.primary}>
            {`Every ${weekday}`}
          </Text>
          <Text {...slMeta()} color={SL.Ink.secondary}>
            {weekly ? "Repeats each week. Change a single week from its day." : `Only on ${planDate ? ActivitySheet_dayAndDate(planDate) : weekday}.`}
          </Text>
        </VStack>
        <Toggle isOn={weekly} onChange={setWeekly} aria-label={`Every ${weekday}`} />
      </HStack>
    </div>
  );

  /** What the sheet holds now, as a plan for its date. */
  const planSnapshot = (): ActivityPlan | undefined => {
    if (!planDate) return undefined;
    const settings = Machine.settings(machine);
    const cardio = kind === "cardio";
    const plan = ActivityPlan.make({
      date: Schedule.dateKey(planDate),
      weekly,
      kind,
      machine: cardio ? machine : undefined,
      minutes,
      incline: cardio && settings.includes("incline") ? incline : undefined,
      speed: cardio && settings.includes("speed") ? speed : undefined,
      level: cardio && settings.includes("level") ? level : undefined,
      zone: cardio ? zone : undefined,
      link: kind === "stretch" ? linkURL : undefined,
    });
    if (!editingPlan) return plan;
    // A weekly plan keeps the week it started and the weeks it skips.
    const kept: ActivityPlan = {
      ...plan,
      id: editingPlan.id,
      createdAt: editingPlan.createdAt,
      date: editingPlan.weekly && weekly ? editingPlan.date : Schedule.dateKey(planDate),
    };
    if (weekly && editingPlan.skips) kept.skips = editingPlan.skips;
    else delete kept.skips;
    return kept;
  };

  const savePlan = () => {
    const plan = planSnapshot();
    if (plan) app.savePlan(plan);
    onSaved?.();
    onClose();
  };

  // MARK: - The two ways out

  const actions = (
    <VStack alignment="leading" spacing={SL.Space.s1} style={{ alignSelf: "stretch", flexShrink: 0, paddingTop: SL.Space.s2 }}>
      {editingPlan ? (
        <>
          <SLPrimaryButton onPress={savePlan}>Save</SLPrimaryButton>
          <SLQuietButton onPress={() => setConfirmsRemovePlan(true)}>
            <span style={{ color: SL.Signal.loss }}>Remove</span>
          </SLQuietButton>
        </>
      ) : planDate ? (
        <SLPrimaryButton onPress={savePlan}>{weekly ? `Plan every ${weekday}` : `Plan for ${weekday}`}</SLPrimaryButton>
      ) : logDate ? (
        <SLPrimaryButton onPress={log}>{`Log for ${weekday}`}</SLPrimaryButton>
      ) : editing ? (
        <>
          <SLPrimaryButton onPress={log}>Save</SLPrimaryButton>
          <SLQuietButton onPress={() => setConfirmsDelete(true)}>
            <span style={{ color: SL.Signal.loss }}>Delete</span>
          </SLQuietButton>
        </>
      ) : (
        <>
          <SLPrimaryButton onPress={start}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
              <SFSymbol name="play.fill" size={15} color={SL.Signal.onAction} />
              {kind === "warmup" ? "Start warm-up" : `Start ${minutes}-min timer`}
            </span>
          </SLPrimaryButton>
          <SLQuietButton onPress={log}>Already done? Log it</SLQuietButton>
        </>
      )}
    </VStack>
  );

  const grip = (
    <div aria-hidden style={{ alignSelf: "stretch", display: "flex", justifyContent: "center", paddingBottom: 18, flexShrink: 0 }}>
      <div style={{ width: 36, height: 5, borderRadius: SL.Radius.pill, background: SL.Surface.hairlineStrong }} />
    </div>
  );

  const head = (
    <HStack alignment="firstTextBaseline" spacing={SL.Space.s2} style={{ alignSelf: "stretch" }}>
      <Text as="h2" size={28} weight={SL.Weight.semibold} color={SL.Ink.primary}>
        {editing
          ? DayActivity.title(editing)
          : (editingPlan ?? startedPlan)
            ? ActivityPlan.title((editingPlan ?? startedPlan)!)
            : presetKind
              ? `${ActivitySheet_kindTitle(presetKind)} on ${weekday}`
              : planDate
                ? `Add to ${weekday}`
                : "Add to today"}
      </Text>
      <Spacer />
      <PressButton onPress={onClose} style={{ ...slFont(SL.TypeSize.body, SL.Weight.medium), color: SL.Ink.secondary, minHeight: SL.Space.hitMin }}>
        Close
      </PressButton>
    </HStack>
  );

  const deleteNoun = editing ? (editing.kind === "stretch" ? "stretch" : DayActivity.title(editing).toLowerCase()) : "activity";

  return (
    <VStack
      alignment="leading"
      spacing={0}
      style={{
        flex: "1 1 0",
        minHeight: 0,
        alignSelf: "stretch",
        paddingLeft: SL.Space.gutterSession,
        paddingRight: SL.Space.gutterSession,
        paddingTop: 10,
        paddingBottom: SL.Space.s5,
        background: SL.Surface.raised,
      }}
    >
      <Presentation detents={["large"]} dragIndicator="hidden" background={SL.Surface.raised} />
      {grip}
      {running ? (
        timer
      ) : (
        <>
          <VStack alignment="leading" spacing={SL.Space.s5} style={{ flex: "1 1 0", minHeight: 0, alignSelf: "stretch", overflowY: "auto", overflowX: "hidden", paddingBottom: SL.Space.s4 }}>
            {head}
            {!editing && !editingPlan && !startedPlan && presetKind === undefined && (
              <HStack spacing={SL.Space.s2}>
                {(planDate ? (["cardio", "stretch"] as DayActivity_Kind[]) : DayActivity.kinds).map((option) => (
                  <SLChip key={option} title={ActivitySheet_kindTitle(option)} look={kind === option ? "selected" : "unselected"} action={() => pickKind(option)} />
                ))}
              </HStack>
            )}
            {kind === "cardio" ? cardioSettings : kind === "stretch" ? stretchSettings : warmupMoves}
            {planDate && repeatRow}
          </VStack>
          {actions}
        </>
      )}
      <Alert
        isPresented={confirmsDelete}
        onDismiss={() => setConfirmsDelete(false)}
        title={`Delete this ${deleteNoun}?`}
        actions={[
          { title: "Cancel", role: "cancel" },
          {
            title: "Delete",
            role: "destructive",
            action: () => {
              if (editing) app.removeActivity(editing.id);
              onClose();
            },
          },
        ]}
      />
      <ConfirmationDialog
        isPresented={confirmsRemovePlan}
        onDismiss={() => setConfirmsRemovePlan(false)}
        title={editingPlan ? (editingPlan.weekly ? `Take ${ActivityPlan.title(editingPlan).toLowerCase()} off` : `Take ${ActivityPlan.title(editingPlan).toLowerCase()} off ${weekday}?`) : undefined}
        actions={
          editingPlan && planDate
            ? editingPlan.weekly
              ? [
                  {
                    title: `Only ${ActivitySheet_dayAndDate(planDate)}`,
                    role: "destructive",
                    action: () => {
                      app.savePlan(ActivityPlan.skipping(editingPlan, Schedule.dateKey(planDate)));
                      onClose();
                    },
                  },
                  {
                    title: `Every ${weekday}`,
                    role: "destructive",
                    action: () => {
                      app.removePlan(editingPlan.id);
                      onClose();
                    },
                  },
                  { title: "Cancel", role: "cancel" },
                ]
              : [
                  {
                    title: "Remove",
                    role: "destructive",
                    action: () => {
                      app.removePlan(editingPlan.id);
                      onClose();
                    },
                  },
                  { title: "Cancel", role: "cancel" },
                ]
            : []
        }
      />
    </VStack>
  );
}
