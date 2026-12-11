// DayActivityCard.swift — under today's workout: what else today held — an
// incline walk, a stretch — one line each, and the way to add one. What was
// planned for today and isn't done yet comes first, ready to start. Before a
// workout it also offers that workout's warm-up. Neutral throughout: the lime
// stays with Start training.
import { SL } from "../../design/tokens";
import { HStack, Spacer, Text, VStack } from "../../design/swiftui";
import { SFSymbol } from "../../design/SFSymbol";
import { SLGlyph } from "../../design/components/SLGlyph";
import { SLOverline, SLRowButton } from "../../design/components/SLPieces";
import { SLHairline, slBody, slMeta } from "../../design/components/SLText";
import { DayActivity, GeneralWarmup } from "../../core/Domain/DayActivity";
import type { WorkoutDay } from "../../core/Domain/Model";
import { ActivityPlan, type ActivityPlan_OnDay } from "../../core/Domain/ActivityPlan";
import type { ActivitySheet_Opening } from "./ActivitySheet";

/** "figure.walk" and the like, for the row. */
export function activitySymbol(activity: DayActivity): string {
  switch (activity.kind) {
    case "cardio":
      switch (activity.machine) {
        case "run":
          return "figure.run";
        case "bike":
          return "figure.indoor.cycle";
        case "rower":
          return "figure.rower";
        case "stairs":
          return "figure.stair.stepper";
        case "elliptical":
          return "figure.elliptical";
        default:
          return "figure.walk";
      }
    case "stretch":
      return "figure.cooldown";
    case "warmup":
      return "flame";
  }
}

/** A plan's row symbol: what it would log as. */
export function planSymbol(plan: ActivityPlan): string {
  return activitySymbol(ActivityPlan.activity(plan, plan.date));
}

export function DayActivityCard({
  activities,
  planned,
  warmupFor,
  onOpen,
}: {
  activities: DayActivity[];
  /** Today's plans; the ones not done yet get a row of their own. */
  planned: ActivityPlan_OnDay[];
  /** The workout still ahead today, whose warm-up is offered. */
  warmupFor: WorkoutDay | undefined;
  onOpen: (opening: ActivitySheet_Opening) => void;
}) {
  const offersWarmup = warmupFor !== undefined && !activities.some((a) => a.kind === "warmup");
  const warmup = warmupFor ? GeneralWarmup.make(warmupFor.exercises.map((e) => e.exerciseID)) : undefined;

  const row = (key: string, symbol: string, title: string, detail: string | undefined, chevron: boolean, label: string, action: () => void) => (
    <SLRowButton key={key} onPress={action} aria-label={label}>
      <HStack spacing={SL.Space.s3} style={{ alignSelf: "stretch", minHeight: 60, padding: `${SL.Space.s3}px ${SL.Space.s4}px` }}>
        <span aria-hidden style={{ width: 36, height: 36, flexShrink: 0, borderRadius: SL.Radius.md, background: SL.Surface.raised2, display: "grid", placeItems: "center" }}>
          <SFSymbol name={symbol} size={15} weight={600} color={SL.Ink.primary} />
        </span>
        <VStack alignment="leading" spacing={2} style={{ minWidth: 0 }}>
          <Text {...slBody(SL.Weight.semibold)} color={SL.Ink.primary}>
            {title}
          </Text>
          {detail !== undefined && (
            <Text {...slMeta()} numerals color={SL.Ink.secondary}>
              {detail}
            </Text>
          )}
        </VStack>
        <Spacer minLength={SL.Space.s2} />
        {chevron && <SLGlyph name="chevronRight" size={13} color={SL.Ink.tertiary} />}
      </HStack>
    </SLRowButton>
  );

  const total = activities.reduce((sum, a) => sum + a.minutes, 0);
  const toDo = planned.filter((p) => p.done === undefined).map((p) => p.plan);
  /** "30 min", "1 of 2 planned · 30 min": what's done, and what's left of the plan. */
  const meta =
    planned.length === 0
      ? `${total} min`
      : activities.length === 0
        ? `${planned.length} planned`
        : `${planned.length - toDo.length} of ${planned.length} planned · ${total} min`;

  return (
    <VStack alignment="leading" spacing={SL.Space.s2} style={{ alignSelf: "stretch" }}>
      {(activities.length > 0 || planned.length > 0) && (
        <HStack alignment="firstTextBaseline" style={{ alignSelf: "stretch", padding: `0 ${SL.Space.s1}px` }}>
          <SLOverline text="Also today" />
          <Spacer />
          <Text {...slMeta()} numerals color={SL.Ink.secondary}>{meta}</Text>
        </HStack>
      )}
      <div
        style={{
          alignSelf: "stretch",
          display: "flex",
          flexDirection: "column",
          borderRadius: SL.Radius.xl,
          overflow: "hidden",
          background: SL.Surface.raised,
          boxShadow: `inset 0 0 0 1px ${SL.Surface.hairline}`,
          padding: SL.Metric.border,
        }}
      >
        {toDo.map((plan, index) => (
          <div key={`plan-${plan.id}`} style={{ display: "flex", flexDirection: "column" }}>
            {index > 0 && <SLHairline />}
            {row(`plan-${plan.id}`, planSymbol(plan), ActivityPlan.title(plan), `Planned · ${ActivityPlan.summary(plan)}`, true,
              `${ActivityPlan.title(plan)}, planned, ${ActivityPlan.summary(plan)}. Start it with a timer, or log it`, () => onOpen({ kind: "planned", value: plan }))}
          </div>
        ))}
        {toDo.length > 0 && activities.length > 0 && <SLHairline />}
        {activities.map((activity, index) => (
          <div key={activity.id} style={{ display: "flex", flexDirection: "column" }}>
            {index > 0 && <SLHairline />}
            {row(activity.id, activitySymbol(activity), DayActivity.title(activity), DayActivity.summary(activity), true,
              `${DayActivity.title(activity)}, ${DayActivity.summary(activity)}. Change or delete it`, () => onOpen({ kind: "edit", value: activity }))}
          </div>
        ))}
        {offersWarmup && warmupFor && warmup && (
          <div style={{ display: "flex", flexDirection: "column" }}>
            {(activities.length > 0 || toDo.length > 0) && <SLHairline />}
            {row(
              "warmup",
              "flame",
              `Warm-up for ${warmupFor.short}`,
              `about ${GeneralWarmup.minutes(warmup)} min · ${warmup.moves.some((m) => m.band) ? "bands and mobility" : "mobility"}`,
              true,
              `Warm-up for ${warmupFor.short}, about ${GeneralWarmup.minutes(warmup)} minutes. Shows the moves, with a timer`,
              () => onOpen({ kind: "new", value: "warmup" }),
            )}
          </div>
        )}
        {(activities.length > 0 || toDo.length > 0 || offersWarmup) && <SLHairline />}
        {row("add", "plus", "Cardio or stretching", undefined, false, "Cardio or stretching: incline walk, bike, stretching, with a timer", () => onOpen({ kind: "new", value: "cardio" }))}
      </div>
    </VStack>
  );
}
