// DayPlanSheet.swift — Artboards 41e–41g · "Wijzig deze dag".
//
// One date, one assignment. The sheet says what the date holds now, offers
// the sessions of the active programme, cardio, stretching, rest, and the
// programme's own standard, and names what the button will do before it
// does it. It changes what belongs to this date — never the exercises inside
// a session, and never another date.
//
// Cardio and Stretching are kinds of day, like Rest: a date without lifting
// that holds them. Choosing one sets it up next (what, how long, every week
// or once) and takes the lifting off the date once it's saved. A day gone by
// logs it for that date instead.
//
// A date whose session is logged cannot be assigned at all (41g): it belongs
// to what was done on it, and the sheet points at the session instead. It
// can still take cardio and stretching next to the workout.
import { useRef, useState } from "react";
import { SL } from "../../design/tokens";
import { HStack, Sheet, Spacer, Text, VStack } from "../../design/swiftui";
import { SFSymbol } from "../../design/SFSymbol";
import { SLRowButton } from "../../design/components/SLPieces";
import { SLOutlineButton, SLPrimaryButton } from "../../design/SetlineTokens";
import { Presentation } from "../../design/support";
import { slLineHeight, slMeasure } from "../../design/SLDynamicType";
import { SLGlyph } from "../../design/components/SLGlyph";
import { SLHairline, slBody, slLead, slMeta } from "../../design/components/SLText";
import { useApp } from "../../data/AppState";
import { DayPlan, DayPlan_Option } from "../../core/Engine/DayPlan";
import { CustomWorkout } from "../../core/Domain/CustomWorkout";
import type { TrainingSession } from "../../core/Domain/Model";
import { ActivityPlan, DayExtras, type ActivityPlan_OnDay } from "../../core/Domain/ActivityPlan";
import { DayActivity, type DayActivity_Kind } from "../../core/Domain/DayActivity";
import { Schedule } from "../../core/Engine/Schedule";
import { WeekPlan } from "../../core/Engine/WeekPlan";
import { ActivitySheet, ActivitySheet_kindTitle, ActivitySheet_openingID, type ActivitySheet_Opening } from "./ActivitySheet";
import { ActivityKindPair, activitySymbol, planSymbol } from "./DayActivityCard";

/** A row of the list: a session, rest or the standard, or a kind of day without lifting. */
type Choice = { kind: "option"; value: DayPlan_Option } | { kind: "activity"; value: DayActivity_Kind };

const choiceID = (choice: Choice): string =>
  choice.kind === "option" ? DayPlan_Option.id(choice.value) : `activity-${choice.value}`;

export function DayPlanSheet({
  plan,
  onApply,
  onOpenSession,
  onClose,
}: {
  plan: DayPlan;
  onApply: (option: DayPlan_Option) => void;
  onOpenSession: (session: TrainingSession) => void;
  onClose: () => void;
}) {
  const app = useApp();
  const [chosen, setChosen] = useState<Choice | undefined>(undefined);
  const [activity, setActivity] = useState<ActivitySheet_Opening | undefined>(undefined);
  const [activityRunning, setActivityRunning] = useState(false);
  /** The activity sheet was opened to make this a cardio or stretching day… */
  const makesDay = useRef(false);
  /** …and it saved one. */
  const saved = useRef(false);

  const weekday = WeekPlan.fullWeekday(plan.date);
  const standard = plan.options.find((o) => o.kind.kind === "standard");
  const isOwn = (option: DayPlan_Option) => option.kind.kind === "session" && CustomWorkout.isCustom({ dayID: option.kind.id });
  const isSession = (option: DayPlan_Option) => option.kind.kind === "session";

  // MARK: - What the date holds

  const extras = app.dayExtras(plan.dateKey);
  const extrasKind = DayExtras.kind(extras);
  const isPast = plan.dateKey < Schedule.dateKey(new Date());
  /** "Sa 12" */
  const when = `${Schedule.weekdayLabel(plan.date)} ${plan.date.getDate()}`;
  const restOption = plan.options.find((o) => o.kind.kind === "rest");
  /** No workout on the date: a rest day, or what its cardio or stretching makes it. */
  const liftsFree = restOption?.isCurrent === true;
  /** "Upper": the workout the date holds, done or still ahead. */
  const workoutName = plan.session?.dayLabel ?? plan.options.find((o) => isSession(o) && o.isCurrent)?.title;

  /** 41f opens on the way back, because undoing a change is the likeliest reason to open a date you set yourself; 41e opens on what it holds. */
  const selection: Choice = (() => {
    if (chosen !== undefined) return chosen;
    if (plan.isOverridden && standard !== undefined) return { kind: "option", value: standard };
    if (liftsFree && extrasKind !== undefined) return { kind: "activity", value: extrasKind };
    return { kind: "option", value: plan.options.find((o) => o.isCurrent) ?? plan.options[0] };
  })();

  const isCurrent = (choice: Choice): boolean => {
    if (choice.kind === "activity") {
      return liftsFree && (extras.logged.some((a) => a.kind === choice.value) || extras.open.some((p) => p.kind === choice.value));
    }
    return choice.value.kind.kind === "rest" ? choice.value.isCurrent && extrasKind === undefined : choice.value.isCurrent;
  };

  // MARK: - What the sheet says about a choice

  const note = (choice: Choice): string => {
    if (choice.kind === "option") {
      if (choice.value.kind.kind === "rest" && extras.open.length > 0) {
        const names = extras.open.map((p) => ActivityPlan.title(p).toLowerCase()).join(" and ");
        return `No lifting and no ${names} on this date. Every other ${weekday} stays as it is.`;
      }
      return DayPlan.note(plan, { for: choice.value });
    }
    const name = choice.value === "cardio" ? "cardio" : "stretching";
    if (isPast) return `Log the ${name} you did on ${weekday}. The day then counts as a ${name} day.`;
    if (isCurrent(choice)) return `${when} is a ${name} day. Change it or take it off under On ${weekday}.`;
    if (workoutName !== undefined && !liftsFree) {
      return `No ${workoutName} on this date, ${name} instead. Set it up next. Your plan itself stays as it is.`;
    }
    return `Set up the ${name} next: what, how long, and whether it comes back every ${weekday}.`;
  };

  const confirmTitle = (choice: Choice): string => {
    if (choice.kind === "option") {
      if (choice.value.kind.kind === "rest" && liftsFree && extras.open.length > 0) return `Make ${when} a rest day`;
      return DayPlan.confirmTitle(plan, { for: choice.value });
    }
    const name = choice.value === "cardio" ? "cardio" : "stretching";
    return isPast ? `Log ${name} for ${when}` : `Make ${when} a ${name} day`;
  };

  const canApply = (choice: Choice): boolean => {
    if (choice.kind === "activity") return isPast || !isCurrent(choice);
    if (choice.value.kind.kind === "rest" && extras.open.length > 0) return true;
    return DayPlan.change(plan, { for: choice.value, programKey: app.programKey }) !== undefined;
  };

  /** Rest means nothing on the date: a weekly plan skips it, a one-off goes. */
  const takePlansOff = () => {
    for (const item of extras.open) {
      if (item.weekly) app.savePlan(ActivityPlan.skipping(item, plan.dateKey));
      else app.removePlan(item.id);
    }
  };

  const apply = (choice: Choice) => {
    if (choice.kind === "activity") {
      makesDay.current = true;
      saved.current = false;
      // A rest day comes back every week; a workout swapped out does so only when asked.
      setActivity(
        isPast
          ? { kind: "logOn", date: plan.date, preset: choice.value }
          : { kind: "plan", date: plan.date, preset: choice.value, weekly: liftsFree },
      );
      return;
    }
    if (choice.value.kind.kind === "rest") takePlansOff();
    if (DayPlan.change(plan, { for: choice.value, programKey: app.programKey }) !== undefined) onApply(choice.value);
    else onClose();
  };

  /** Once a cardio or stretching day is set up, the lifting comes off the date. */
  const closeActivity = () => {
    const madeDay = makesDay.current && saved.current;
    makesDay.current = false;
    saved.current = false;
    setActivity(undefined);
    if (!madeDay) return;
    if (!isPast && restOption !== undefined && DayPlan.change(plan, { for: restOption, programKey: app.programKey }) !== undefined) {
      onApply(restOption);
    } else {
      onClose();
    }
  };

  /** "Now: stretching · from your plan" on a rest day that holds stretching. */
  const stateLine = (() => {
    const title = DayExtras.title(extras);
    if (plan.isLocked || !liftsFree || title === undefined) return plan.state;
    return plan.state.replace("rest day", title.toLowerCase()).replace("Now: rest ·", `Now: ${title.toLowerCase()} ·`);
  })();

  // MARK: - Chrome

  const grip = (
    <div aria-hidden style={{ alignSelf: "stretch", display: "flex", justifyContent: "center", paddingBottom: 18, flexShrink: 0 }}>
      <div style={{ width: 36, height: 5, borderRadius: SL.Radius.pill, background: SL.Surface.hairlineStrong }} />
    </div>
  );

  const head = (
    <VStack alignment="leading" spacing={0} style={{ flexShrink: 0 }}>
      <Text as="h2" size={28} weight={SL.Weight.semibold} numerals color={SL.Ink.primary}>
        {plan.title}
      </Text>
      <HStack spacing={SL.Space.s2} style={{ paddingTop: plan.isLocked || plan.isOverridden ? 6 : 4 }}>
        {/* The same mark the rail draws for this date, so the sheet and the rail never describe it differently. */}
        {plan.isLocked ? (
          <div style={{ width: 7, height: 7, borderRadius: "50%", background: SL.Ink.primary, flexShrink: 0 }} />
        ) : plan.isOverridden ? (
          <svg width={8} height={8} style={{ display: "block", flexShrink: 0 }} aria-hidden>
            <circle cx={4} cy={4} r={3.5} fill="none" stroke={SL.Ink.secondary} strokeWidth={1} strokeDasharray="2 1.6" />
          </svg>
        ) : null}
        <Text {...slBody()} numerals color={SL.Ink.secondary}>
          {stateLine}
        </Text>
      </HStack>
    </VStack>
  );

  // MARK: - 41g · a logged day

  const locked = () => (
    <VStack alignment="leading" spacing={0} style={{ flex: "1 1 0", alignSelf: "stretch" }}>
      <Text
        {...slBody()}
        color={SL.Ink.secondary}
        style={{ ...slLineHeight(SL.LineHeight.body, { size: SL.TypeSize.body }), ...slMeasure(32, { fontSize: SL.TypeSize.body }), paddingTop: SL.Space.s4 }}
      >
        A logged day can't be changed. The date belongs to what you did.
      </Text>
      {showsExtras && (
        <div style={{ alignSelf: "stretch", flex: "0 1 auto", minHeight: 0, overflowY: "auto", overflowX: "hidden", paddingTop: SL.Space.s5 }}>
          {extrasSection}
        </div>
      )}
      <Spacer minLength={SL.Space.s3} />
      {plan.session !== undefined && (
        <div style={{ alignSelf: "stretch", display: "flex", flexDirection: "column" }}>
          <SLOutlineButton onPress={() => onOpenSession(plan.session!)}>View session</SLOutlineButton>
        </div>
      )}
      <button type="button" className="sl-pressable" onClick={onClose} style={{ alignSelf: "stretch", height: SL.Space.hitMin, background: "transparent" }}>
        <Text {...slBody(SL.Weight.medium)} color={SL.Ink.secondary}>
          Close
        </Text>
      </button>
    </VStack>
  );

  // MARK: - 41e/41f · what this date can hold

  const sessionsTitle = (() => {
    const names = app.plan.map((d) => d.short);
    if (names.length === 0) return "SESSION FROM YOUR PLAN";
    return `SESSION FROM ${names.slice(0, 3).join(" / ").toUpperCase()}`;
  })();

  const eyebrow = (text: string, paddingTop: number) => (
    <Text
      size={SL.TypeSize.micro}
      weight={SL.Weight.medium}
      tracking={SL.TypeSize.micro * 0.06}
      color={SL.Ink.tertiary}
      style={{ paddingTop, paddingBottom: 6, display: "block" }}
    >
      {text}
    </Text>
  );

  const row = (choice: Choice, title: string, hint: string | undefined, paddingTop = 0) => {
    const isChosen = choiceID(choice) === choiceID(selection);
    const dimmed = choice.kind === "option" && choice.value.kind.kind === "standard" && !plan.isOverridden;
    return (
      <div key={choiceID(choice)} style={{ paddingTop, alignSelf: "stretch" }}>
        <button
          type="button"
          className="sl-pressable"
          onClick={() => setChosen(choice)}
          aria-label={[title, hint].filter((x): x is string => x !== undefined).join(", ")}
          aria-pressed={isChosen}
          style={{
            display: "flex",
            alignItems: "center",
            gap: SL.Space.s3,
            width: "calc(100% + 24px)",
            marginLeft: -12,
            marginRight: -12,
            paddingLeft: 12,
            paddingRight: 12,
            minHeight: 50,
            textAlign: "left",
            borderRadius: SL.Radius.md,
            background: isChosen ? SL.Surface.raised2 : "transparent",
            boxShadow: `inset 0 0 0 1px ${isChosen ? SL.Surface.selection : "transparent"}`,
            transition: `background ${SL.Motion.fast}s ease-out, box-shadow ${SL.Motion.fast}s ease-out`,
          }}
        >
          <Text {...slLead()} color={dimmed ? SL.Ink.tertiary : SL.Ink.primary}>
            {title}
          </Text>
          <Spacer minLength={SL.Space.s2} />
          {hint !== undefined && (
            <Text {...slMeta()} numerals color={SL.Ink.tertiary} lineLimit={1} style={{ flexShrink: 0 }}>
              {hint}
            </Text>
          )}
          {/* 20pt of room whether the tick is there or not, so nothing shifts when the choice moves. */}
          <div style={{ width: 20, display: "flex", justifyContent: "center", opacity: isChosen ? 1 : 0, transition: `opacity ${SL.Motion.fast}s ease-out`, flexShrink: 0 }}>
            <SLGlyph name="check" size={16} color={SL.Ink.primary} />
          </div>
        </button>
      </div>
    );
  };

  // MARK: - Cardio and stretching on this date

  const extraRow = (key: string, symbol: string, title: string, detail: string | undefined, label: string, action: () => void) => (
    <SLRowButton key={key} onPress={action} aria-label={label}>
      <HStack spacing={SL.Space.s3} style={{ alignSelf: "stretch", minHeight: 54 }}>
        <span aria-hidden style={{ width: 32, height: 32, flexShrink: 0, borderRadius: SL.Radius.md, background: SL.Surface.raised2, display: "grid", placeItems: "center" }}>
          <SFSymbol name={symbol} size={14} weight={600} color={SL.Ink.primary} />
        </span>
        <VStack alignment="leading" spacing={2} style={{ minWidth: 0 }}>
          <Text {...slLead()} color={SL.Ink.primary}>
            {title}
          </Text>
          {detail !== undefined && (
            <Text {...slMeta()} numerals color={SL.Ink.secondary}>
              {detail}
            </Text>
          )}
        </VStack>
        <Spacer minLength={SL.Space.s2} />
        <SLGlyph name="chevronRight" size={13} color={SL.Ink.tertiary} />
      </HStack>
    </SLRowButton>
  );

  /** Planned ones from today on; a day gone by keeps what was logged. */
  const planned: ActivityPlan_OnDay[] = isPast ? [] : app.plannedActivities(plan.dateKey);
  /** Logged, and not already shown as a plan that's done. */
  const doneIDs = new Set(planned.map((p) => p.done?.id).filter((id): id is string => id !== undefined));
  const loggedApart = DayActivity.on(app.dayActivities, plan.dateKey).filter((a) => a.kind !== "warmup" && !doneIDs.has(a.id));
  /** Next to a workout, cardio and stretching are added here; without one they are the day itself, chosen in the list above. */
  const addsNextToWorkout = plan.isLocked || (!isPast && !liftsFree && workoutName !== undefined);
  const showsExtras = planned.length > 0 || loggedApart.length > 0 || addsNextToWorkout;

  /** Today once trained: log it now. A day gone by: log it for that day. Otherwise it's planned. */
  const addOpening = (kind: DayActivity_Kind): ActivitySheet_Opening => {
    if (isPast) return { kind: "logOn", date: plan.date, preset: kind };
    if (plan.isLocked) return { kind: "new", value: kind };
    return { kind: "plan", date: plan.date, preset: kind };
  };

  const openActivity = (opening: ActivitySheet_Opening) => {
    makesDay.current = false;
    setActivity(opening);
  };

  const extrasSection = (
    <VStack alignment="leading" spacing={0} style={{ alignSelf: "stretch" }}>
      {eyebrow(addsNextToWorkout && workoutName !== undefined ? `WITH ${workoutName.toUpperCase()}` : `ON ${weekday.toUpperCase()}`, 0)}
      {planned.map((item) => {
        const detail = [item.done ? "Done" : undefined, ActivityPlan.summary(item.plan), item.plan.weekly ? `every ${weekday}` : undefined]
          .filter((x): x is string => x !== undefined)
          .join(" · ");
        return extraRow(item.plan.id, planSymbol(item.plan), ActivityPlan.title(item.plan), detail, `${ActivityPlan.title(item.plan)}, ${detail}. Change it, or take it off`, () =>
          openActivity({ kind: "editPlan", value: item.plan, date: plan.date }),
        );
      })}
      {loggedApart.map((logged) =>
        extraRow(logged.id, activitySymbol(logged), DayActivity.title(logged), `Done · ${DayActivity.summary(logged)}`, `${DayActivity.title(logged)}, done, ${DayActivity.summary(logged)}. Change or delete it`, () =>
          openActivity({ kind: "edit", value: logged }),
        ),
      )}
      {addsNextToWorkout && (
        <div style={{ alignSelf: "stretch", margin: `0 -${SL.Space.s4}px` }}>
          <ActivityKindPair iconSize={32} onPick={(kind) => openActivity(addOpening(kind))} />
        </div>
      )}
    </VStack>
  );

  /** "current", or what it would replace. */
  const activityHint = (kind: DayActivity_Kind): string | undefined => {
    if (isCurrent({ kind: "activity", value: kind })) return "current";
    if (isPast) return "log it";
    if (!liftsFree && workoutName !== undefined) return `instead of ${workoutName}`;
    return undefined;
  };

  const own = plan.options.filter((o) => isOwn(o));
  const options = (
    <VStack alignment="leading" spacing={0} style={{ alignSelf: "stretch" }}>
      {/* 41f puts the way back first, because undoing a change is the likeliest reason to open a changed day. */}
      {plan.isOverridden && standard !== undefined ? (
        <>
          {row({ kind: "option", value: standard }, standard.title, standard.hint, 18)}
          {eyebrow("OR PICK ANOTHER", 18)}
        </>
      ) : (
        eyebrow(sessionsTitle, 22)
      )}
      {plan.options.filter((o) => isSession(o) && !isOwn(o)).map((o) => row({ kind: "option", value: o }, o.title, o.hint))}
      {/* The lifter's own workouts, under their own name. */}
      {own.length > 0 && (
        <>
          {eyebrow("YOUR WORKOUTS", 18)}
          {own.map((o) => row({ kind: "option", value: o }, o.title, o.hint))}
        </>
      )}
      <SLHairline style={{ marginTop: 10, marginBottom: 10 }} />
      {/* Days without lifting: cardio, stretching, rest. */}
      {(["cardio", "stretch"] as DayActivity_Kind[]).map((kind) => row({ kind: "activity", value: kind }, ActivitySheet_kindTitle(kind), activityHint(kind)))}
      {plan.options
        .filter((o) => !isSession(o) && !(o.kind.kind === "standard" && plan.isOverridden))
        .map((o) => row({ kind: "option", value: o }, o.title, o.kind.kind === "rest" && extrasKind !== undefined ? undefined : o.hint))}
    </VStack>
  );

  return (
    <VStack
      alignment="leading"
      spacing={0}
      style={{
        flex: "1 1 0",
        minHeight: 0,
        alignSelf: "stretch",
        overflowY: plan.isLocked ? "auto" : "hidden",
        paddingLeft: SL.Space.gutterSession,
        paddingRight: SL.Space.gutterSession,
        paddingTop: 10,
        paddingBottom: 34,
        background: SL.Surface.raised,
      }}
    >
      {/* 41e opens tall enough to hold the programme; 41g has three lines to say and opens at the height of them, and more when cardio or stretching sits next to the session. */}
      <Presentation detents={plan.isLocked ? (showsExtras ? ["medium", "large"] : [{ height: 374 }]) : ["large"]} dragIndicator="hidden" background={SL.Surface.raised} />
      {grip}
      {head}
      {plan.isLocked ? (
        locked()
      ) : (
        <>
          {/* Room for the chosen row's fill, which reaches 12 past the text on each side. */}
          <div style={{ flex: "1 1 0", minHeight: 0, alignSelf: "stretch", overflowY: "auto", overflowX: "hidden", margin: "0 -12px", padding: `0 12px ${SL.Space.s3}px` }}>
            {options}
            <Text {...slMeta()} color={SL.Ink.tertiary} style={{ ...slLineHeight(SL.LineHeight.body, { size: SL.TypeSize.meta }), paddingTop: 14, display: "block" }}>
              {note(selection)}
            </Text>
            {showsExtras && <div style={{ paddingTop: 26 }}>{extrasSection}</div>}
          </div>
          <div style={{ alignSelf: "stretch", display: "flex", flexDirection: "column", flexShrink: 0, paddingTop: SL.Space.s2 }}>
            <SLPrimaryButton onPress={() => apply(selection)} disabled={!canApply(selection)}>
              {confirmTitle(selection)}
            </SLPrimaryButton>
          </div>
        </>
      )}
      <Sheet isPresented={activity !== undefined} onDismiss={closeActivity} interactiveDismissDisabled={activityRunning}>
        {activity && (
          <div key={ActivitySheet_openingID(activity)} style={{ flex: "1 1 0", minHeight: 0, display: "flex", flexDirection: "column" }}>
            <ActivitySheet
              opening={activity}
              workout={undefined}
              history={app.dayActivities}
              onClose={closeActivity}
              onRunning={setActivityRunning}
              onSaved={() => (saved.current = true)}
            />
          </div>
        )}
      </Sheet>
    </VStack>
  );
}
