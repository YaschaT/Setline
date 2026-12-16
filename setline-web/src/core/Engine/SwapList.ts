// Port of ios/SetlineCore/Sources/SetlineCore/Engine/SwapList.swift.
import { ExerciseCatalog } from "../Catalog/ExerciseCatalog";
import { ExerciseMetadata } from "../Catalog/ExerciseMetadata";
import type { Exercise, TrainingSession } from "../Domain/Model";
import { MuscleGroup } from "../Domain/MuscleGroup";
import type { CustomExercise } from "../Domain/Substitution";
import { ExercisePicker, type ExercisePicker_Row } from "../Progress/ExercisePicker";

/**
 * Every exercise the swap sheet can switch to, past the closest matches.
 *
 * The ranker stops at what truly replaces an exercise, which is right for
 * the first answer and too narrow for "show me everything". This list does
 * not judge: it is the whole catalogue and the account's own exercises,
 * filed under the six muscle groups with the exercise's own group first, so
 * anything can be picked. The closest matches stay above it, and are not
 * listed twice.
 *
 * One row per name. The catalogue files some exercises under an id per
 * training day — four ids for the cable lateral raise — and those are one
 * choice. The paused bench press shares the flat bench's id for its history,
 * but to someone swapping they are two lifts, so both are offered, and the
 * other one comes first in its group: it is the swap most often wanted.
 */
export interface SwapList_Section {
  group: MuscleGroup;
  rows: ExercisePicker_Row[];
}

const canonical = (id: string): string => ExerciseMetadata.canonicalID[id] ?? id;

export const SwapList = {
  /** The picker's rows, one per name: of the ids behind a name, the one trained most recently, else the catalogue's own, else the first. */
  rows(a: {
    sessions: TrainingSession[];
    favorites?: Set<string>;
    catalog?: Record<string, Exercise>;
    custom?: readonly CustomExercise[];
  }): ExercisePicker_Row[] {
    const all = ExercisePicker.rowsSessions({ ...a, mergesAliases: false });
    const byName = new Map<string, ExercisePicker_Row[]>();
    for (const row of all) {
      const name = row.name.toLowerCase();
      byName.set(name, [...(byName.get(name) ?? []), row]);
    }
    const seen = new Set<string>();
    const out: ExercisePicker_Row[] = [];
    for (const row of all) {
      const name = row.name.toLowerCase();
      if (seen.has(name)) continue;
      seen.add(name);
      const members = byName.get(name) ?? [row];
      let trained: ExercisePicker_Row | undefined;
      for (const member of members) {
        if (member.lastTrained === undefined) continue;
        if (trained === undefined || trained.lastTrained!.getTime() < member.lastTrained.getTime()) trained = member;
      }
      out.push(trained ?? members.find((m) => canonical(m.exerciseID) === m.exerciseID) ?? members[0]!);
    }
    return out;
  },

  /** The rows that can stand in: never the exercise itself, under any of its ids, and never one already in today's session. */
  candidates(rows: ExercisePicker_Row[], a: { current: string; excluding: Set<string> }): ExercisePicker_Row[] {
    const taken = [...a.excluding, a.current];
    return rows.filter((row) => !taken.some((id) => SwapList.same(row, id)));
  },

  /**
   * The groups in reading order: the exercise's own group first, then the
   * rest as the picker lists them. Each holds the other version of the same
   * lift first, then what was logged, newest first, then the rest by name; a
   * group with nothing left in it is left out.
   */
  sections(
    rows: ExercisePicker_Row[],
    a: { current: string; group: MuscleGroup | undefined; excluding: Set<string>; listed?: Set<string> },
  ): SwapList_Section[] {
    const listed = [...(a.listed ?? new Set<string>())];
    const left = SwapList.candidates(rows, a).filter((row) => !listed.some((id) => SwapList.same(row, id)));
    const order = a.group !== undefined ? [a.group, ...MuscleGroup.allCases.filter((g) => g !== a.group)] : MuscleGroup.allCases;
    const own = canonical(a.current);
    return order.flatMap((group) => {
      const inside = ExercisePicker.rowsIn({ in: group, of: left });
      if (inside.length === 0) return [];
      const sibling = inside.filter((row) => canonical(row.exerciseID) === own);
      return [{ group, rows: [...sibling, ...inside.filter((row) => canonical(row.exerciseID) !== own)] }];
    });
  },

  /** Typed search over the same rows. The closest matches are found too: someone typing a name wants that name, wherever it sits. */
  search(query: string, a: { in: ExercisePicker_Row[]; current: string; excluding: Set<string> }): ExercisePicker_Row[] {
    return ExercisePicker.search(query, { in: SwapList.candidates(a.in, a) });
  },

  /** The same choice: the same id, or another id of the same exercise under the same name. */
  same(row: ExercisePicker_Row, id: string): boolean {
    if (row.exerciseID === id) return true;
    if (canonical(row.exerciseID) !== canonical(id)) return false;
    const name = ExerciseCatalog.exercise(id)?.name;
    return name !== undefined && name.toLowerCase() === row.name.toLowerCase();
  },
};
