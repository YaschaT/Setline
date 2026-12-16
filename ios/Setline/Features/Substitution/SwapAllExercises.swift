import SwiftUI
import SetlineCore

// The swap sheet's "All exercises": past the closest matches, every exercise
// Setline knows under its muscle group, a search over all of them, and — for
// what Setline doesn't have — the online library. Views of their own, so the
// swap sheet's body stays small enough for a Debug build's stack.

/// A heading over one part of the list, as the exercise picker draws them.
struct SwapListHeading: View {
    let title: String
    var top: CGFloat = 22

    var body: some View {
        Text(title)
            .font(.sl(SL.TypeSize.micro, SL.Weight.medium))
            .tracking(SL.TypeSize.micro * 0.06)
            .foregroundStyle(SL.Ink.tertiary)
            .padding(.top, top)
            .padding(.bottom, 6)
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityAddTraits(.isHeader)
    }
}

/// The picker's search field, saying how many exercises it searches.
struct SwapSearchField: View {
    @Binding var query: String
    let count: Int
    @FocusState private var focused: Bool

    var body: some View {
        HStack(spacing: 10) {
            SLGlyph(name: .search, size: 20)
                .foregroundStyle(SL.Ink.tertiary)
            TextField(
                "",
                text: $query,
                prompt: Text("Search \(count) exercises").foregroundColor(SL.Ink.tertiary)
            )
            .font(.sl(SL.TypeSize.lead, SL.Weight.regular))
            .textInputAutocapitalization(.never)
            .autocorrectionDisabled()
            .submitLabel(.search)
            .foregroundStyle(SL.Ink.primary)
            .tint(SL.Signal.action)
            .focused($focused)
            if !query.isEmpty {
                Button { query = "" } label: {
                    Text("Clear")
                        .slMeta(SL.Weight.medium)
                        .foregroundStyle(SL.Ink.tertiary)
                        .frame(minWidth: 40, minHeight: 40)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .padding(.trailing, -6)
                .accessibilityLabel("Clear search")
            }
        }
        .padding(.leading, 14)
        .padding(.trailing, 6)
        .frame(minHeight: SL.Space.hitMin)
        .background(
            RoundedRectangle(cornerRadius: SL.Radius.md, style: .continuous)
                .fill(SL.Surface.raised2)
        )
        .contentShape(Rectangle())
        .onTapGesture { focused = true }
    }
}

/// One exercise to switch to: its name over its equipment and when it was
/// last done, one tap to pick it.
struct SwapExerciseRow: View {
    @Environment(AppState.self) private var app
    let row: ExercisePicker.Row
    let onPick: (ExercisePicker.Row) -> Void

    var body: some View {
        Button { onPick(row) } label: {
            HStack(spacing: SL.Space.s3) {
                VStack(alignment: .leading, spacing: 1) {
                    Text(row.name)
                        .slLead()
                        .foregroundStyle(SL.Ink.primary)
                        .multilineTextAlignment(.leading)
                        .fixedSize(horizontal: false, vertical: true)
                    Text(detail)
                        .slMeta()
                        .slNumerals()
                        .foregroundStyle(SL.Ink.tertiary)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                SLGlyph(name: .chevronRight, size: 20)
                    .foregroundStyle(SL.Ink.tertiary)
                    .accessibilityHidden(true)
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 10)
            .frame(minHeight: 56)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel("\(row.name), \(detail)")
    }

    /// "Barbell · last 7 Sep", or "Cable · not logged yet".
    private var detail: String {
        let equipment = SubstitutionCopy.equipmentLabel(app.exercise(row.exerciseID).equipment)
        guard let last = row.lastTrained else { return "\(equipment) · not logged yet" }
        return "\(equipment) · last \(app.display.shortDate(last))"
    }
}

/// Rows in the list's raised2 container, split by hairlines, as the closest
/// matches above them are.
struct SwapRowGroup: View {
    let rows: [ExercisePicker.Row]
    let onPick: (ExercisePicker.Row) -> Void

    var body: some View {
        LazyVStack(spacing: 0) {
            ForEach(Array(rows.enumerated()), id: \.element.id) { index, row in
                SwapExerciseRow(row: row, onPick: onPick)
                if index < rows.count - 1 { SLHairline().padding(.horizontal, 12) }
            }
        }
        .padding(.vertical, 4)
        .background(
            RoundedRectangle(cornerRadius: SL.Radius.option, style: .continuous)
                .fill(SL.Surface.raised2)
        )
    }
}

/// Every exercise left, under its muscle group: the exercise's own first.
struct SwapExerciseSections: View {
    let sections: [SwapList.Section]
    let onPick: (ExercisePicker.Row) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            ForEach(sections) { section in
                SwapListHeading(title: section.group.title.uppercased())
                SwapRowGroup(rows: section.rows, onPick: onPick)
            }
        }
    }
}

/// What a search finds: Setline's own exercises first, then what the online
/// library has under that name, each one tap from being picked.
struct SwapSearchResults: View {
    let query: String
    let found: [ExercisePicker.Row]
    /// Names Setline already has, so the library never offers one twice.
    let knownNames: Set<String>
    let forPlan: Bool
    let onPick: (ExercisePicker.Row) -> Void
    let onPickOnline: (ExerciseLibrary.Entry) -> Void

    @State private var online: [ExerciseLibrary.Entry] = []
    @State private var searching = false
    @State private var failed = false

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            if found.isEmpty {
                Text("Nothing in Setline for \(query).")
                    .slBody()
                    .foregroundStyle(SL.Ink.secondary)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.top, 22)
            } else {
                SwapListHeading(title: "IN SETLINE")
                SwapRowGroup(rows: found, onPick: onPick)
            }
            onlineResults
        }
        // One request per pause in typing; the library is fetched once.
        .task(id: query) {
            guard query.count >= 3 else {
                online = []
                searching = false
                return
            }
            searching = true
            try? await Task.sleep(for: .milliseconds(300))
            guard !Task.isCancelled else { return }
            let library = await ExerciseLibraryStore.shared.load()
            guard !Task.isCancelled else { return }
            failed = library == nil
            online = library?.search(query, excludingNames: knownNames) ?? []
            searching = false
        }
    }

    @ViewBuilder
    private var onlineResults: some View {
        if !online.isEmpty {
            SwapListHeading(title: "FOUND ONLINE")
            VStack(spacing: 0) {
                ForEach(Array(online.enumerated()), id: \.element.id) { index, entry in
                    onlineRow(entry)
                    if index < online.count - 1 { SLHairline().padding(.horizontal, 12) }
                }
            }
            .padding(.vertical, 4)
            .background(
                RoundedRectangle(cornerRadius: SL.Radius.option, style: .continuous)
                    .fill(SL.Surface.raised2)
            )
            Text(forPlan
                 ? "From free-exercise-db, a free exercise library. Picking one adds it to your own exercises, with its photos."
                 : "From free-exercise-db, a free exercise library. Picking one adds it to your own exercises, with its photos, and its first set is a calibration set.")
                .slMeta()
                .foregroundStyle(SL.Ink.tertiary)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.top, SL.Space.s2)
        } else if searching {
            HStack(spacing: SL.Space.s2) {
                ProgressView().controlSize(.small)
                Text("Searching online…").slMeta().foregroundStyle(SL.Ink.secondary)
            }
            .padding(.top, 22)
        } else if failed {
            Text("Couldn't search online. Check your connection and try again.")
                .slMeta()
                .foregroundStyle(SL.Ink.secondary)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.top, 22)
        }
    }

    private func onlineRow(_ entry: ExerciseLibrary.Entry) -> some View {
        Button { onPickOnline(entry) } label: {
            HStack(spacing: SL.Space.s3) {
                AsyncImage(url: ExerciseMedia.frames(folder: entry.id).first) { phase in
                    if let image = phase.image { image.resizable().scaledToFill() } else { SL.Surface.raised }
                }
                .frame(width: 44, height: 44)
                .clipShape(RoundedRectangle(cornerRadius: SL.Radius.md, style: .continuous))
                .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 1) {
                    Text(entry.name)
                        .slLead()
                        .foregroundStyle(SL.Ink.primary)
                        .multilineTextAlignment(.leading)
                        .fixedSize(horizontal: false, vertical: true)
                    Text([entry.muscleGroup?.title, entry.equipmentLabel].compactMap { $0 }.joined(separator: " · "))
                        .slMeta()
                        .foregroundStyle(SL.Ink.tertiary)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                SLGlyph(name: .chevronRight, size: 20)
                    .foregroundStyle(SL.Ink.tertiary)
                    .accessibilityHidden(true)
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 10)
            .frame(minHeight: 64)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel("\(entry.name), \(entry.equipmentLabel), from the online library")
    }
}
