// MonthReportSheet.swift — a month of eating, to take to a dietitian.
//
// It opens on the verdict — "You're doing well", or the few things worth a
// look, in the month's own numbers — with the way to share it right under
// it: the share sheet, or the same as plain text to paste anywhere. Then the
// advice for the month ahead, the way a sports dietitian would put it, and
// the month as a dietitian reads it: kcal, protein, carbs and fat a day
// against the targets; the weight against the goal, with what the food and
// the scale say maintenance is; how many days were logged and how many in
// full; then week by week. Only complete days count in an average, as they
// do everywhere else, and the page says so.
//
// The web: `ShareLink` is `navigator.share` where there is one, else the text
// is copied.
import { useEffect, useState, type CSSProperties } from "react";
import { SL, slFont, slNumerals } from "../../design/tokens";
import { HStack, Pressable, Spacer, Text, VStack } from "../../design/swiftui";
import { SFSymbol } from "../../design/SFSymbol";
import { SLPrimaryButton } from "../../design/SetlineTokens";
import { SLGlyph } from "../../design/components/SLGlyph";
import { SLSheet } from "../../design/components/SLSheet";
import { SLHairline, slBody, slMeta } from "../../design/components/SLText";
import { useApp, type AppState } from "../../data/AppState";
import { NumberDisplay } from "../../core/Engine/NumberDisplay";
import { MonthAdvice, MonthPace, WeekendGap } from "../../core/Nutrition/NutritionAdvice";
import { Macro } from "../../core/Nutrition/NutritionDay";
import { BodyProgress } from "../../core/Progress/BodyProgress";
import { WeightGoal } from "../../core/Progress/WeightGoal";
import { GoalCheckExt, GoalPreference } from "../Progress/GoalViews";
import { NutritionHistory } from "../../core/Nutrition/NutritionHistory";
import { MacroAverages, MacroFit, MonthReport, MonthReport_Point, MonthReport_Week } from "../../core/Nutrition/NutritionReport";
import { formatEnUS } from "../../core/Support/calendar";
import { rounded } from "../../core/Support/swift";

/** A well on the sheet, as History draws its own. */
const well: CSSProperties = {
  background: SL.Surface.ground,
  borderRadius: SL.Radius.lg,
  boxShadow: `inset 0 0 0 ${SL.Metric.border}px ${SL.Surface.hairline}`,
};

/**
 * The clipboard, or the older way where a browser holds the clipboard API
 * back (some in-app browsers, a page without the permission).
 */
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    /* the older way below */
  }
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.opacity = "0";
  document.body.appendChild(area);
  area.select();
  let done = false;
  try {
    done = document.execCommand("copy");
  } catch {
    done = false;
  }
  area.remove();
  return done;
}

interface Fit {
  text: string;
  ink: string;
  check: boolean;
}

interface Stat {
  id: string;
  name: string;
  value: string;
  detail: string | undefined;
  /** "On track" and the like, under the value. */
  fit?: Fit;
}

/** `extension MonthReport`: the month as this account has it — food, targets, weigh-ins and the weight goal. */
export const MonthReportExt = {
  make(app: AppState, month: Date): MonthReport {
    return MonthReport.make({
      entries: app.nutritionEntries,
      targets: app.targets,
      month,
      weighIns: GoalCheckExt.weighIns(BodyProgress.make({ metrics: app.metrics })),
      goal: GoalPreference.goal,
      goalSince: GoalPreference.since,
      display: app.display,
    });
  },
};

export function MonthReportSheet({ month, onClose }: {
  /** Any day of the month to show. */
  month: Date;
  onClose: () => void;
}) {
  const app = useApp();
  const display = app.display;
  const whole = (v: number) => NumberDisplay.whole(display, v);
  /** The text was just copied: the button says so for a moment. */
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 2500);
    return () => clearTimeout(t);
  }, [copied]);

  const report = MonthReportExt.make(app, month);
  const text = MonthReport.text(report, { display });
  const hasTargets = MonthReport.hasTargets(report);
  const complete = MonthReport.complete(report);
  const logged = MonthReport.logged(report);
  const points = MonthReport.points(report);

  const subtitle = report.isOngoing && report.period !== undefined ? `So far · ${report.period}` : "For your dietitian";

  // MARK: - The verdict

  /** The headline in lime only when the month went well; what to look at under it, one line each. */
  const verdict = (() => {
    const isWell = report.verdict.kind === "doingWell";
    return (
      <VStack alignment="leading" spacing={SL.Space.s2} style={{ alignSelf: "stretch", padding: SL.Space.s4, ...well }}>
        <HStack alignment="firstTextBaseline" spacing={SL.Space.s2}>
          {isWell && <SLGlyph name="check" size={15} fixed color={SL.Signal.action} />}
          <Text as="h3" size={SL.TypeSize.title} weight={SL.Weight.bold} color={isWell ? SL.Signal.action : SL.Ink.primary}>
            {MonthReport.headline(report)}
          </Text>
        </HStack>
        <Text {...slBody()} numerals color={SL.Ink.secondary}>
          {MonthReport.detail(report)}
        </Text>
        {points.length > 0 && (
          <VStack alignment="leading" spacing={SL.Space.s2} style={{ paddingTop: SL.Space.s1 }}>
            {points.map((point, index) => (
              <HStack key={index} alignment="firstTextBaseline" spacing={SL.Space.s2}>
                <span aria-hidden style={{ width: 5, height: 5, borderRadius: "50%", background: SL.Ink.secondary, flexShrink: 0, alignSelf: "center", marginTop: -4 }} />
                <Text {...slBody()} numerals color={SL.Ink.primary}>
                  {MonthReport_Point.text(point, { display })}
                </Text>
              </HStack>
            ))}
          </VStack>
        )}
      </VStack>
    );
  })();

  // MARK: - Sharing

  const copy = async () => {
    if (await copyText(text)) setCopied(true);
  };

  /** The share sheet where there is one; else the text is copied. */
  const share = async () => {
    try {
      if (navigator.share) {
        await navigator.share({ title: `Nutrition summary · ${report.title}`, text });
        return;
      }
    } catch {
      return;
    }
    await copy();
  };

  /** The share sheet, and the same text to paste into an email or a chat. */
  const actions = (
    <VStack spacing={SL.Space.s1} style={{ alignSelf: "stretch", alignItems: "stretch" }}>
      <SLPrimaryButton aria-label="Share with your dietitian" onPress={() => void share()}>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
          <SFSymbol name="square.and.arrow.up" size={16} weight={600} />
          Share with your dietitian
        </span>
      </SLPrimaryButton>
      <Pressable
        onPress={() => void copy()}
        aria-label={copied ? "Copied" : "Copy as text. Copies the summary to paste into an email or a message"}
        style={{ ...slFont(SL.TypeSize.body, SL.Weight.semibold), color: SL.Ink.secondary, minHeight: SL.Space.hitMin, background: "transparent", display: "flex", alignItems: "center", justifyContent: "center", gap: 6 }}
      >
        {copied && <SLGlyph name="check" size={12} fixed />}
        {copied ? "Copied" : "Copy as text"}
      </Pressable>
    </VStack>
  );

  // MARK: - A day on average

  const kcalFit = (average: number): Fit | undefined => {
    const target = report.targets?.calories;
    if (target === undefined || !(target > 0)) return undefined;
    const gap = whole(rounded(Math.abs(average - target)));
    const fit = NutritionHistory.fit({ calories: average, target, judgesCompleteness: false });
    switch (fit.kind) {
      case "onGoal": return { text: "On target", ink: SL.Signal.action, check: true };
      case "over": return { text: `${gap} over`, ink: fit.meaningful ? SL.Signal.attention : SL.Ink.secondary, check: false };
      case "short": return { text: `${gap} under`, ink: fit.meaningful ? SL.Signal.attention : SL.Ink.secondary, check: false };
      default: return undefined;
    }
  };

  const macroFit = (macro: Macro, average: number, target: number): Fit | undefined => {
    const fit = MacroFit.judge(macro, { average, target });
    if (fit === undefined) return undefined;
    const gap = `${whole(rounded(Math.abs(average - target)))} g`;
    switch (fit.kind) {
      case "onTarget": return { text: "On target", ink: SL.Signal.action, check: true };
      case "over": return { text: `${gap} over`, ink: fit.meaningful ? SL.Signal.attention : SL.Ink.secondary, check: false };
      case "under":
        // Protein short of its target is the one shortfall worth a word.
        return { text: `${gap} under`, ink: fit.meaningful || macro === "protein" ? SL.Signal.attention : SL.Ink.secondary, check: false };
    }
  };

  /** "Protein   152 / 165 g   ✓ On target" */
  const averageRow = (name: string, value: number, target: number, unit: string, fit: Fit | undefined) => (
    <HStack
      key={name}
      alignment="firstTextBaseline"
      spacing={SL.Space.s2}
      role="group"
      aria-label={[
        name,
        target > 0
          ? `${whole(rounded(value))} ${unit === "g" ? "grams" : unit} a day, target ${whole(target)}`
          : `${whole(rounded(value))} ${unit === "g" ? "grams" : unit} a day`,
        fit?.text,
      ].filter((part) => part !== undefined).join(", ")}
      style={{ alignSelf: "stretch", paddingTop: SL.Space.s3, paddingBottom: SL.Space.s3, flexWrap: "wrap" }}
    >
      <Text {...slBody()} color={SL.Ink.primary} style={{ width: 76, flexShrink: 0 }}>
        {name}
      </Text>
      <span style={{ ...slNumerals, whiteSpace: "nowrap" }}>
        <span style={{ ...slFont(SL.TypeSize.body, SL.Weight.semibold), color: SL.Ink.primary }}>{whole(rounded(value))}</span>
        <span style={{ ...slFont(SL.TypeSize.meta, SL.Weight.regular), color: SL.Ink.secondary }}>
          {target > 0 ? ` / ${whole(target)} ${unit}` : ` ${unit}`}
        </span>
      </span>
      <Spacer minLength={SL.Space.s2} />
      {fit !== undefined && (
        <HStack spacing={3} style={{ color: fit.ink, flexShrink: 0 }}>
          {fit.check && <SLGlyph name="check" size={10} fixed />}
          <Text {...slMeta(SL.Weight.semibold)} numerals color={fit.ink}>
            {fit.text}
          </Text>
        </HStack>
      )}
    </HStack>
  );

  const cardHead = (title: string, detail: string | undefined) => (
    <HStack alignment="firstTextBaseline" spacing={SL.Space.s2} style={{ alignSelf: "stretch", paddingTop: SL.Space.s4, paddingBottom: SL.Space.s1 }}>
      <Text as="h3" {...slBody(SL.Weight.semibold)} color={SL.Ink.primary}>
        {title}
      </Text>
      <Spacer minLength={SL.Space.s2} />
      {detail !== undefined && (
        <Text {...slMeta()} numerals color={SL.Ink.tertiary}>
          {detail}
        </Text>
      )}
    </HStack>
  );

  /** Kcal and the three macros a day, each against its target, with how it landed in words: lime on target, amber only well off. */
  const averagesCard = (() => {
    const averages = report.averages;
    return (
      <VStack alignment="leading" spacing={0} style={{ alignSelf: "stretch", paddingLeft: SL.Space.s4, paddingRight: SL.Space.s4, paddingBottom: SL.Space.s2, ...well }}>
        {cardHead("Average a day", averages !== undefined ? `${averages.days} complete ${averages.days === 1 ? "day" : "days"}` : undefined)}
        {averages !== undefined ? (
          <>
            {averageRow("Calories", averages.calories, report.targets?.calories ?? 0, "kcal", kcalFit(averages.calories))}
            {Macro.allCases.map((macro) => {
              const target = MacroAverages.target(macro, { in: report.targets });
              const value = MacroAverages.value(averages, { of: macro });
              return (
                <VStack key={macro} alignment="leading" spacing={0} style={{ alignSelf: "stretch" }}>
                  <SLHairline />
                  {averageRow(Macro.label(macro), value, target, "g", macroFit(macro, value, target))}
                </VStack>
              );
            })}
          </>
        ) : (
          <Text {...slBody()} color={SL.Ink.secondary} style={{ paddingTop: SL.Space.s2, paddingBottom: SL.Space.s2 }}>
            No complete days yet.
          </Text>
        )}
      </VStack>
    );
  })();

  // MARK: - Advice

  /** For the month ahead: what to change and by how much, most important first. Advice to keep things as they are is ticked in lime. */
  const adviceCard = (
    <VStack alignment="leading" spacing={0} style={{ alignSelf: "stretch", paddingLeft: SL.Space.s4, paddingRight: SL.Space.s4, paddingBottom: SL.Space.s2, ...well }}>
      {cardHead("For next month", undefined)}
      {report.advice.map((item, index) => {
        const positive = MonthAdvice.isPositive(item);
        return (
          <VStack key={MonthAdvice.id(item)} alignment="leading" spacing={0} style={{ alignSelf: "stretch" }}>
            {index > 0 && <SLHairline />}
            <VStack alignment="leading" spacing={3} role="group" style={{ alignSelf: "stretch", paddingTop: SL.Space.s3, paddingBottom: SL.Space.s3 }}>
              <HStack alignment="firstTextBaseline" spacing={SL.Space.s2}>
                {positive && <SLGlyph name="check" size={12} fixed color={SL.Signal.action} />}
                <Text {...slBody(SL.Weight.semibold)} numerals color={positive ? SL.Signal.action : SL.Ink.primary}>
                  {item.title}
                </Text>
              </HStack>
              <Text {...slMeta()} numerals color={SL.Ink.secondary}>
                {item.text}
              </Text>
            </VStack>
          </VStack>
        );
      })}
    </VStack>
  );

  // MARK: - Weight and balance

  /** Lime on track; amber off it; grey while the scale can't tell. */
  const paceFit = (pace: MonthPace): Fit => {
    switch (pace.fit) {
      case "onTrack": return { text: MonthPace.fitLabel(pace), ink: SL.Signal.action, check: true };
      case "unclear": return { text: MonthPace.fitLabel(pace), ink: SL.Ink.secondary, check: false };
      default: return { text: MonthPace.fitLabel(pace), ink: SL.Signal.attention, check: false };
    }
  };

  /**
   * The scale against the goal, and what the month's numbers say beside the
   * targets: maintenance from food and weight, protein per kilo, the share of
   * fat, and the weekends against the weekdays.
   */
  const stats: Stat[] = (() => {
    const out: Stat[] = [];
    const weight = report.weight;
    if (weight !== undefined) {
      const first = NumberDisplay.number(display, rounded(weight.first * 10) / 10);
      const last = NumberDisplay.number(display, rounded(weight.last * 10) / 10);
      // A hyphen that doesn't break: "weigh-" alone at a line's end reads badly.
      const detail = [MonthReport.weighInCount(weight.weighIns).replaceAll("-", "\u2011")];
      if (weight.weeklyKg !== undefined) detail.unshift(MonthPace.paceText(weight.weeklyKg, { display }));
      out.push({ id: "weight", name: "Weight", value: weight.weighIns > 1 ? `${first} → ${last} kg` : `${last} kg`, detail: detail.join(" · ") });
    }
    if (report.goal !== undefined) {
      out.push({
        id: "goal",
        name: "Goal",
        value: WeightGoal.title(report.goal),
        detail: report.pace !== undefined ? MonthPace.targetText(report.pace, { display }) : "Needs 4 weigh-ins over 2 weeks to check",
        fit: report.pace !== undefined ? paceFit(report.pace) : undefined,
      });
    }
    if (report.maintenance !== undefined) {
      out.push({ id: "maintenance", name: "Maintenance", value: `≈ ${NumberDisplay.kcal(display, report.maintenance)}`, detail: "From your food and weight" });
    }
    const perKg = MonthReport.proteinPerKg(report);
    if (perKg !== undefined) {
      const range = report.goal !== undefined ? WeightGoal.proteinPerKg(report.goal) : MonthAdvice.proteinPerKg;
      const span = `${NumberDisplay.number(display, range.lowerBound)}–${NumberDisplay.number(display, range.upperBound)}`;
      out.push({
        id: "protein",
        name: "Protein",
        value: `${NumberDisplay.number(display, rounded(perKg * 10) / 10)} g per kg`,
        detail: report.goal === "cut" ? `${span} g suits a cut` : `${span} g suits lifting`,
      });
    }
    const share = MonthReport.fatShare(report);
    if (share !== undefined && report.averages !== undefined) {
      out.push({ id: "fat", name: "Fat", value: `${whole(rounded(share * 100))} % of kcal`, detail: "20–35 % is the usual range" });
    }
    if (report.weekend !== undefined && WeekendGap.isNoticeable(report.weekend)) {
      out.push({ id: "weekends", name: "Weekends", value: `${MonthReport.signedKcal(WeekendGap.gap(report.weekend), { display })} a day`, detail: "Against weekdays" });
    }
    return out;
  })();

  /** "Weight   80 → 81.4 kg" over "gaining 0.35 kg a week · 9 weigh-ins": the name in a column of its own. */
  const statRow = (stat: Stat) => (
    <HStack
      alignment="firstTextBaseline"
      spacing={SL.Space.s2}
      role="group"
      style={{ alignSelf: "stretch", paddingTop: SL.Space.s3, paddingBottom: SL.Space.s3 }}
    >
      <Text {...slBody()} color={SL.Ink.primary} style={{ width: 104, flexShrink: 0 }}>
        {stat.name}
      </Text>
      <VStack alignment="leading" spacing={2} style={{ flex: "1 1 0", minWidth: 0 }}>
        <Text size={SL.TypeSize.body} weight={SL.Weight.semibold} numerals color={SL.Ink.primary}>
          {stat.value}
        </Text>
        {stat.detail !== undefined && (
          <Text {...slMeta()} numerals color={SL.Ink.secondary}>
            {stat.detail}
          </Text>
        )}
        {stat.fit !== undefined && (
          <HStack spacing={3} style={{ color: stat.fit.ink, paddingTop: 1 }}>
            {stat.fit.check && <SLGlyph name="check" size={10} fixed />}
            <Text {...slMeta(SL.Weight.semibold)} color={stat.fit.ink}>
              {stat.fit.text}
            </Text>
          </HStack>
        )}
      </VStack>
    </HStack>
  );

  const bodyCard = stats.length > 0 && (
    <VStack alignment="leading" spacing={0} style={{ alignSelf: "stretch", paddingLeft: SL.Space.s4, paddingRight: SL.Space.s4, paddingBottom: SL.Space.s2, ...well }}>
      {cardHead("Weight and balance", undefined)}
      {stats.map((stat, index) => (
        <VStack key={stat.id} alignment="leading" spacing={0} style={{ alignSelf: "stretch" }}>
          {index > 0 && <SLHairline />}
          {statRow(stat)}
        </VStack>
      ))}
    </VStack>
  );

  // MARK: - Days

  /** How much of the month the averages stand on: days logged, the ones logged in full, and those on the kcal target. */
  const daysCard = (() => {
    const stats: { value: string; label: string }[] = [{ value: `${logged} of ${MonthReport.counted(report)}`, label: "days logged" }];
    if (hasTargets) {
      stats.push({ value: `${complete}`, label: complete === 1 ? "complete day" : "complete days" });
      stats.push({ value: `${MonthReport.daysOnCalories(report)}`, label: "on kcal target" });
    }
    return (
      <HStack alignment="top" spacing={SL.Space.s3} role="group" aria-label={stats.map((s) => `${s.value} ${s.label}`).join(", ")} style={{ alignSelf: "stretch", padding: SL.Space.s4, ...well }}>
        {stats.map((stat) => (
          <VStack key={stat.label} alignment="leading" spacing={2} aria-hidden style={{ flex: "1 1 0", minWidth: 0 }}>
            <Text size={SL.TypeSize.lead} weight={SL.Weight.bold} numerals color={SL.Ink.primary} lineLimit={1} minimumScaleFactor={0.8}>
              {stat.value}
            </Text>
            <Text {...slMeta()} color={SL.Ink.secondary}>
              {stat.label}
            </Text>
          </VStack>
        ))}
      </HStack>
    );
  })();

  // MARK: - Week by week

  /** "2–8 Nov · 6 days" over "2,310 kcal · 150 g protein · …" */
  const weekRow = (week: MonthReport_Week) => {
    const averages = week.averages;
    const weekLogged = MonthReport_Week.logged(week);
    const days = averages !== undefined ? `${averages.days} ${averages.days === 1 ? "day" : "days"}` : undefined;
    const line = averages !== undefined
      ? MonthReport.line(averages, { display })
      : weekLogged > 0 ? `No complete days · ${weekLogged} logged` : "Nothing logged";
    return (
      <VStack alignment="leading" spacing={2} style={{ alignSelf: "stretch", paddingTop: SL.Space.s3, paddingBottom: SL.Space.s3 }}>
        <HStack alignment="firstTextBaseline" spacing={SL.Space.s2} style={{ alignSelf: "stretch" }}>
          <Text {...slBody(SL.Weight.semibold)} numerals color={averages === undefined ? SL.Ink.secondary : SL.Ink.primary}>
            {week.label}
          </Text>
          <Spacer minLength={SL.Space.s2} />
          {days !== undefined && (
            <Text {...slMeta()} numerals color={SL.Ink.tertiary} style={{ flexShrink: 0 }}>
              {days}
            </Text>
          )}
        </HStack>
        <Text {...slMeta()} numerals color={averages === undefined ? SL.Ink.tertiary : SL.Ink.secondary}>
          {line}
        </Text>
      </VStack>
    );
  };

  const weeksCard = (
    <VStack alignment="leading" spacing={0} style={{ alignSelf: "stretch", paddingLeft: SL.Space.s4, paddingRight: SL.Space.s4, paddingBottom: SL.Space.s2, ...well }}>
      {cardHead("Week by week", "a day on average")}
      {report.weeks.map((week, index) => (
        <VStack key={week.id} alignment="leading" spacing={0} style={{ alignSelf: "stretch" }}>
          {index > 0 && <SLHairline />}
          {weekRow(week)}
        </VStack>
      ))}
    </VStack>
  );

  const nothingLogged = (() => {
    const name = formatEnUS(report.month, "MMMM");
    return (
      <div style={{ alignSelf: "stretch", padding: SL.Space.s4, ...well }}>
        <Text {...slBody()} color={SL.Ink.secondary}>
          {report.isOngoing ? `Nothing logged in ${name} yet. The summary fills in as the days go by.` : `Nothing was logged in ${name}.`}
        </Text>
      </div>
    );
  })();

  return (
    <SLSheet title={report.title} subtitle={subtitle} onClose={onClose}>
      <VStack alignment="leading" spacing={SL.Space.s5} style={{ alignSelf: "stretch", alignItems: "stretch", paddingTop: SL.Space.s2 }}>
        {logged === 0 ? (
          nothingLogged
        ) : (
          <>
            <VStack alignment="leading" spacing={SL.Space.s3} style={{ alignSelf: "stretch", alignItems: "stretch" }}>
              {verdict}
              {actions}
            </VStack>
            {report.advice.length > 0 && adviceCard}
            {averagesCard}
            {bodyCard}
            {daysCard}
            {weeksCard}
            <VStack alignment="leading" spacing={SL.Space.s2} style={{ alignSelf: "stretch" }}>
              {hasTargets && (
                <Text {...slMeta()} color={SL.Ink.tertiary}>
                  Averages count complete days only: a day under half your calorie target is taken as partly logged.
                </Text>
              )}
              <Text {...slMeta()} color={SL.Ink.tertiary}>
                The advice follows sports-nutrition research (Helms 2014, Morton 2018, Iraki 2019). Your dietitian knows your situation best.
              </Text>
            </VStack>
          </>
        )}
      </VStack>
    </SLSheet>
  );
}
