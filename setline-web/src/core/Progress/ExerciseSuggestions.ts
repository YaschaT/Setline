import { ExerciseMetadata } from "../Catalog/ExerciseMetadata";
import { LoggedSet, type PlannedExercise, type TrainingSession, type WorkoutDay } from "../Domain/Model";
import { SetModifiers } from "../Domain/Vocabulary";
import { ExerciseHistory } from "../Engine/ExerciseHistory";
import { Schedule } from "../Engine/Schedule";
import type { ExercisePicker_Row } from "./ExercisePicker";

// What a picker that adds an exercise offers before anything is typed: the
// exercises the day planned that the workout doesn't hold, then exercises
// like the ones it does.
//
// Used wherever an exercise goes into a workout — a saved one, corrected
// afterwards, or one in progress — so the exercise you forgot to log is one
// tap away, and so is the machine you used instead. Search still runs over
// the whole catalogue; this only decides what sits at the top.

/** An exercise like one in the workout, and which one. */
export interface ExerciseSuggestions_Similar {
  row: ExercisePicker_Row;
  /** The name of the exercise in the workout it is like. */
  like: string;
}

export const ExerciseSuggestions_Similar = {
  make(a: { row: ExercisePicker_Row; like: string }): ExerciseSuggestions_Similar {
    return { row: a.row, like: a.like };
  },
  id(self: ExerciseSuggestions_Similar): string {
    return self.row.exerciseID;
  },
};

/** An exercise of the workout to find like ones for, by the name the workout shows it under. */
export interface ExerciseSuggestions_Source {
  exerciseID: string;
  name: string;
}

export const ExerciseSuggestions_Source = {
  make(a: { exerciseID: string; name: string }): ExerciseSuggestions_Source {
    return { exerciseID: a.exerciseID, name: a.name };
  },
};

/** The two lists, planned first. */
export interface ExerciseSuggestions_Lists {
  planned: ExercisePicker_Row[];
  similar: ExerciseSuggestions_Similar[];
}

export const ExerciseSuggestions_Lists = {
  make(a: { planned?: ExercisePicker_Row[]; similar?: ExerciseSuggestions_Similar[] } = {}): ExerciseSuggestions_Lists {
    return { planned: a.planned ?? [], similar: a.similar ?? [] };
  },
  isEmpty(self: ExerciseSuggestions_Lists): boolean {
    return self.planned.length === 0 && self.similar.length === 0;
  },
};

export const ExerciseSuggestions = {
  /**
   * How many like exercises the picker shows: enough for a choice, few
   * enough that the muscle groups stay in reach.
   */
  similarLimit: 6,

  /**
   * The workout a saved session was: its own day while the plan or your
   * own workouts still hold it, else what the schedule puts on its date —
   * a freestyle session, or a workout deleted since.
   */
  plannedDay(a: { for: TrainingSession; plan: WorkoutDay[]; overrides: Record<string, string> }): WorkoutDay | undefined {
    return (
      ExerciseSuggestions.ownDay({ for: a.for, plan: a.plan }) ??
      ExerciseSuggestions.scheduledDay({ on: a.for.date, plan: a.plan, overrides: a.overrides })
    );
  },

  /**
   * The session's own workout, when it still exists: the one its set
   * counts were made against.
   */
  ownDay(a: { for: TrainingSession; plan: WorkoutDay[] }): WorkoutDay | undefined {
    const day = Schedule.day({ for: a.for.dayID, in: a.plan });
    if (!day || day.exercises.length === 0) return undefined;
    return day;
  },

  /** The workout the schedule puts on a date, if it holds one. */
  scheduledDay(a: { on: Date; plan: WorkoutDay[]; overrides: Record<string, string> }): WorkoutDay | undefined {
    const canonical = Schedule.canonicalDay({ for: a.on, overrides: a.overrides });
    const day = Schedule.day({ for: canonical, in: a.plan });
    if (!day || day.exercises.length === 0) return undefined;
    return day;
  },

  /**
   * The exercises a saved session holds, and the ones they stood in for:
   * a planned exercise swapped for another was done, as the other.
   */
  held(a: { in: TrainingSession }): string[] {
    return a.in.results.flatMap((result) => [
      result.exerciseID,
      ...result.sets.flatMap((set) => (set.substitutedFrom !== undefined ? [set.substitutedFrom] : [])),
    ]);
  },

  /**
   * What the plan holds that the workout doesn't, in the plan's order. The
   * same exercise under another id (`push-shoulder`, `upper-shoulder`)
   * counts as there.
   */
  missing(a: { planned: string[]; workout: string[] }): string[] {
    const seen = new Set(a.workout.map(ExerciseSuggestions.canonical));
    return a.planned.filter((id) => {
      const key = ExerciseSuggestions.canonical(id);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  },

  /**
   * The two lists.
   *
   * - rows: what the picker offers. An exercise without a row is not
   *   suggested, because the picker could not show it.
   * - planned: the day's exercises, in its order.
   * - workout: the exercises the workout holds. None is suggested.
   * - similarTo: the exercises to find like ones for, the one most likely
   *   asked about first, each by the name the workout shows.
   * - alternatives: the exercises like one, best first — the swap list's
   *   own ranking.
   *
   * Like exercises are taken in turns, the best of each first, so a long
   * workout never fills the list with one exercise's alternatives.
   */
  make(a: {
    rows: ExercisePicker_Row[];
    planned: string[];
    workout: string[];
    similarTo: ExerciseSuggestions_Source[];
    alternatives: (id: string) => string[];
    limit?: number;
  }): ExerciseSuggestions_Lists {
    const limit = a.limit ?? ExerciseSuggestions.similarLimit;
    const canonical = ExerciseSuggestions.canonical;
    const byCanonical = new Map<string, ExercisePicker_Row>();
    for (const row of a.rows) {
      const key = canonical(row.exerciseID);
      if (!byCanonical.has(key)) byCanonical.set(key, row);
    }
    const plannedRows = ExerciseSuggestions.missing({ planned: a.planned, workout: a.workout }).flatMap((id) => {
      const row = byCanonical.get(canonical(id));
      return row ? [row] : [];
    });

    const taken = new Set([...a.workout.map(canonical), ...plannedRows.map((row) => canonical(row.exerciseID))]);
    const asked = new Set<string>();
    const sources: { name: string; options: string[] }[] = a.similarTo.flatMap((source) => {
      const key = canonical(source.exerciseID);
      if (asked.has(key)) return [];
      asked.add(key);
      return [{ name: source.name, options: a.alternatives(source.exerciseID) }];
    });

    const similar: ExerciseSuggestions_Similar[] = [];
    let round = 0;
    while (similar.length < limit && sources.some((source) => source.options.length > round)) {
      for (const source of sources) {
        if (!(source.options.length > round && similar.length < limit)) continue;
        const key = canonical(source.options[round]);
        const row = byCanonical.get(key);
        if (!row || taken.has(key)) continue;
        taken.add(key);
        similar.push(ExerciseSuggestions_Similar.make({ row, like: source.name }));
      }
      round += 1;
    }
    return ExerciseSuggestions_Lists.make({ planned: plannedRows, similar });
  },

  /**
   * The first set of an exercise added afterwards: the first set of the
   * last time it was done before that day, else no weight and the bottom
   * of what the plan asked for that day (8 reps when it asked nothing).
   */
  firstSet(a: { exerciseID: string; planned: PlannedExercise | undefined; sessions: TrainingSession[]; before: Date }): LoggedSet {
    const history = ExerciseHistory.build({ exerciseID: a.exerciseID, modifiers: SetModifiers.none, from: a.sessions, before: a.before });
    const last = ExerciseHistory.mostRecent(history)?.sets[0];
    if (last) return LoggedSet.make({ index: 0, weightKg: last.weightKg, reps: last.reps, origin: "sessionAdded" });
    return LoggedSet.make({ index: 0, reps: a.planned?.sets[0]?.repRange.lowerBound ?? 8, origin: "sessionAdded" });
  },

  /** One id per physical exercise. */
  canonical(id: string): string {
    return ExerciseMetadata.canonicalID[id] ?? id;
  },
};
