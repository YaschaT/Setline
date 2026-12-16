// SwapAllExercises.swift — the swap sheet's "All exercises": past the closest
// matches, every exercise Setline knows under its muscle group, a search over
// all of them, and — for what Setline doesn't have — the online library.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { SL, slFont } from "../../design/tokens";
import { HStack, Pressable, Text, VStack } from "../../design/swiftui";
import { SLGlyph } from "../../design/components/SLGlyph";
import { SLHairline, slBody, slLead, slMeta } from "../../design/components/SLText";
import { useApp } from "../../data/AppState";
import { ExerciseLibraryStore } from "../../data/ExerciseLibraryStore";
import { ExerciseLibrary_Entry } from "../../core/Catalog/ExerciseLibrary";
import { ExerciseMedia } from "../../core/Catalog/ExerciseMedia";
import { MuscleGroup } from "../../core/Domain/MuscleGroup";
import { NumberDisplay } from "../../core/Engine/NumberDisplay";
import { SubstitutionCopy } from "../../core/Engine/SubstitutionCopy";
import type { SwapList_Section } from "../../core/Engine/SwapList";
import type { ExercisePicker_Row } from "../../core/Progress/ExercisePicker";

/** A heading over one part of the list, as the exercise picker draws them. */
export function SwapListHeading({ title, top = 22 }: { title: string; top?: number }) {
  return (
    <Text as="h3" size={SL.TypeSize.micro} weight={SL.Weight.medium} tracking={SL.TypeSize.micro * 0.06} color={SL.Ink.tertiary} style={{ alignSelf: "stretch", paddingTop: top, paddingBottom: 6 }}>
      {title}
    </Text>
  );
}

/** The picker's search field, saying how many exercises it searches. */
export function SwapSearchField({ query, onChange, count }: { query: string; onChange: (query: string) => void; count: number }) {
  const field = useRef<HTMLInputElement>(null);
  const placeholder = `Search ${count} exercises`;
  return (
    <HStack
      spacing={10}
      onClick={() => field.current?.focus()}
      style={{ alignSelf: "stretch", paddingLeft: 14, paddingRight: 6, minHeight: SL.Space.hitMin, background: SL.Surface.raised2, borderRadius: SL.Radius.md }}
    >
      <style>{`.sl-swap-search::placeholder { color: ${SL.Ink.tertiary}; opacity: 1; } .sl-swap-search::-webkit-search-cancel-button { -webkit-appearance: none; display: none; }`}</style>
      <SLGlyph name="search" size={20} color={SL.Ink.tertiary} />
      <input
        ref={field}
        className="sl-swap-search"
        value={query}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="search"
        type="search"
        style={{
          ...slFont(SL.TypeSize.lead, SL.Weight.regular),
          flex: "1 1 0",
          minWidth: 0,
          border: "none",
          outline: "none",
          background: "transparent",
          color: SL.Ink.primary,
          caretColor: SL.Signal.action,
          padding: 0,
          WebkitAppearance: "none",
        }}
      />
      {query.length > 0 && (
        <Pressable onPress={() => onChange("")} aria-label="Clear search" style={{ background: "transparent", padding: 0, marginRight: -6 }}>
          <span style={{ minWidth: 40, minHeight: 40, display: "flex", alignItems: "center", justifyContent: "center" }}>
            <Text {...slMeta(SL.Weight.medium)} color={SL.Ink.tertiary}>
              Clear
            </Text>
          </span>
        </Pressable>
      )}
    </HStack>
  );
}

/** Rows in the list's raised2 container, split by hairlines, as the closest matches above them are. */
function RowGroup({ children }: { children: ReactNode[] }) {
  return (
    <VStack spacing={0} style={{ alignSelf: "stretch", paddingTop: 4, paddingBottom: 4, borderRadius: SL.Radius.option, background: SL.Surface.raised2 }}>
      {children.flatMap((child, index) => (index < children.length - 1 ? [child, <SLHairline key={`h${index}`} style={{ marginLeft: 12, marginRight: 12 }} />] : [child]))}
    </VStack>
  );
}

/** One exercise to switch to: its name over its equipment and when it was last done, one tap to pick it. */
function SwapExerciseRow({ row, onPick }: { row: ExercisePicker_Row; onPick: (row: ExercisePicker_Row) => void }) {
  const app = useApp();
  const equipment = SubstitutionCopy.equipmentLabel(app.exercise(row.exerciseID).equipment);
  const detail = row.lastTrained === undefined ? `${equipment} · not logged yet` : `${equipment} · last ${NumberDisplay.shortDate(app.display, row.lastTrained)}`;
  return (
    <Pressable
      key={row.exerciseID}
      onPress={() => onPick(row)}
      aria-label={`${row.name}, ${detail}`}
      style={{ alignSelf: "stretch", display: "flex", alignItems: "center", gap: SL.Space.s3, minHeight: 56, padding: "10px 12px", background: "transparent", textAlign: "left" }}
    >
      <VStack alignment="leading" spacing={1} style={{ flex: "1 1 0", minWidth: 0 }}>
        <Text {...slLead()} color={SL.Ink.primary}>{row.name}</Text>
        <Text {...slMeta()} numerals color={SL.Ink.tertiary}>{detail}</Text>
      </VStack>
      <SLGlyph name="chevronRight" size={20} color={SL.Ink.tertiary} />
    </Pressable>
  );
}

export function SwapRowGroup({ rows, onPick }: { rows: ExercisePicker_Row[]; onPick: (row: ExercisePicker_Row) => void }) {
  return <RowGroup>{rows.map((row) => <SwapExerciseRow key={row.exerciseID} row={row} onPick={onPick} />)}</RowGroup>;
}

/** Every exercise left, under its muscle group: the exercise's own first. */
export function SwapExerciseSections({ sections, onPick }: { sections: SwapList_Section[]; onPick: (row: ExercisePicker_Row) => void }) {
  return (
    <VStack alignment="leading" spacing={0} style={{ alignSelf: "stretch" }}>
      {sections.map((section) => (
        <VStack key={section.group} alignment="leading" spacing={0} style={{ alignSelf: "stretch" }}>
          <SwapListHeading title={MuscleGroup.title(section.group).toUpperCase()} />
          <SwapRowGroup rows={section.rows} onPick={onPick} />
        </VStack>
      ))}
    </VStack>
  );
}

/**
 * What a search finds: Setline's own exercises first, then what the online
 * library has under that name, each one tap from being picked.
 */
export function SwapSearchResults(p: {
  query: string;
  found: ExercisePicker_Row[];
  /** Names Setline already has, so the library never offers one twice. */
  knownNames: Set<string>;
  forPlan: boolean;
  onPick: (row: ExercisePicker_Row) => void;
  onPickOnline: (entry: ExerciseLibrary_Entry) => void;
}) {
  const { query, found, knownNames, forPlan, onPick, onPickOnline } = p;
  const [online, setOnline] = useState<ExerciseLibrary_Entry[]>([]);
  const [searching, setSearching] = useState(false);
  const [failed, setFailed] = useState(false);
  // Read when the search runs: the set is rebuilt on every render, and a new
  // set must not start a new search.
  const known = useRef(knownNames);
  known.current = knownNames;

  // One request per pause in typing; the library is fetched once.
  useEffect(() => {
    if (query.length < 3) {
      setOnline([]);
      setSearching(false);
      return;
    }
    let cancelled = false;
    setSearching(true);
    const timer = setTimeout(() => {
      void ExerciseLibraryStore.load().then((library) => {
        if (cancelled) return;
        setFailed(library === undefined);
        setOnline(library?.search(query, { excludingNames: known.current }) ?? []);
        setSearching(false);
      });
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query]);

  const onlineRow = (entry: ExerciseLibrary_Entry) => {
    const group = ExerciseLibrary_Entry.muscleGroup(entry);
    const detail = [group !== undefined ? MuscleGroup.title(group) : undefined, ExerciseLibrary_Entry.equipmentLabel(entry)].filter((x) => x !== undefined).join(" · ");
    return (
      <Pressable
        key={entry.id}
        onPress={() => onPickOnline(entry)}
        aria-label={`${entry.name}, ${ExerciseLibrary_Entry.equipmentLabel(entry)}, from the online library`}
        style={{ alignSelf: "stretch", display: "flex", alignItems: "center", gap: SL.Space.s3, minHeight: 64, padding: "10px 12px", background: "transparent", textAlign: "left" }}
      >
        <img
          src={ExerciseMedia.framesOfFolder(entry.id)[0]}
          alt=""
          loading="lazy"
          style={{ width: 44, height: 44, borderRadius: SL.Radius.md, objectFit: "cover", background: SL.Surface.raised, flexShrink: 0 }}
        />
        <VStack alignment="leading" spacing={1} style={{ flex: "1 1 0", minWidth: 0 }}>
          <Text {...slLead()} color={SL.Ink.primary}>{entry.name}</Text>
          <Text {...slMeta()} color={SL.Ink.tertiary}>{detail}</Text>
        </VStack>
        <SLGlyph name="chevronRight" size={20} color={SL.Ink.tertiary} />
      </Pressable>
    );
  };

  return (
    <VStack alignment="leading" spacing={0} style={{ alignSelf: "stretch" }}>
      {found.length === 0 ? (
        <Text {...slBody()} color={SL.Ink.secondary} style={{ paddingTop: 22 }}>{`Nothing in Setline for ${query}.`}</Text>
      ) : (
        <>
          <SwapListHeading title="IN SETLINE" />
          <SwapRowGroup rows={found} onPick={onPick} />
        </>
      )}
      {online.length > 0 ? (
        <>
          <SwapListHeading title="FOUND ONLINE" />
          <RowGroup>{online.map(onlineRow)}</RowGroup>
          <Text {...slMeta()} color={SL.Ink.tertiary} style={{ paddingTop: SL.Space.s2 }}>
            {forPlan
              ? "From free-exercise-db, a free exercise library. Picking one adds it to your own exercises, with its photos."
              : "From free-exercise-db, a free exercise library. Picking one adds it to your own exercises, with its photos, and its first set is a calibration set."}
          </Text>
        </>
      ) : searching ? (
        <Text {...slMeta()} color={SL.Ink.secondary} style={{ paddingTop: 22 }}>Searching online…</Text>
      ) : failed ? (
        <Text {...slMeta()} color={SL.Ink.secondary} style={{ paddingTop: 22 }}>Couldn't search online. Check your connection and try again.</Text>
      ) : null}
    </VStack>
  );
}
