import SwiftUI
import SetlineCore

/// Under today's workout: what else today held — an incline walk, a
/// stretch — one line each, and Cardio and Stretching to add one. What was planned for
/// today and isn't done yet comes first, ready to start. Before a workout
/// it also offers that workout's warm-up. Neutral throughout: the lime
/// stays with Start training.
struct DayActivityCard: View {
    let activities: [DayActivity]
    /// Today's plans; the ones not done yet get a row of their own.
    let planned: [ActivityPlan.OnDay]
    /// The workout still ahead today, whose warm-up is offered.
    let warmupFor: WorkoutDay?
    let onOpen: (ActivitySheet.Opening) -> Void

    private var offersWarmup: Bool {
        warmupFor != nil && !activities.contains { $0.kind == .warmup }
    }

    private var toDo: [ActivityPlan] { planned.filter { $0.done == nil }.map(\.plan) }

    /// "30 min", "1 of 2 planned · 30 min": what's done, and what's left of the plan.
    private var meta: String {
        let minutes = "\(activities.reduce(0) { $0 + $1.minutes }) min"
        guard !planned.isEmpty else { return minutes }
        let done = planned.count - toDo.count
        return activities.isEmpty ? "\(planned.count) planned" : "\(done) of \(planned.count) planned · \(minutes)"
    }

    var body: some View {
        VStack(alignment: .leading, spacing: SL.Space.s2) {
            if !activities.isEmpty || !planned.isEmpty {
                HStack(alignment: .firstTextBaseline) {
                    SLOverline(text: "Also today")
                        .accessibilityAddTraits(.isHeader)
                    Spacer()
                    Text(meta)
                        .slMeta()
                        .slNumerals()
                        .foregroundStyle(SL.Ink.secondary)
                }
                .padding(.horizontal, SL.Space.s1)
            }
            VStack(spacing: 0) {
                ForEach(Array(toDo.enumerated()), id: \.element.id) { index, plan in
                    if index > 0 { SLHairline() }
                    row(symbol: plan.symbol, title: plan.title, detail: "Planned · \(plan.summary)", chevron: true) {
                        onOpen(.planned(plan))
                    }
                    .accessibilityHint("Start it with a timer, or log it")
                }
                if !toDo.isEmpty, !activities.isEmpty { SLHairline() }
                ForEach(Array(activities.enumerated()), id: \.element.id) { index, activity in
                    if index > 0 { SLHairline() }
                    row(symbol: activity.symbol, title: activity.title, detail: activity.summary, chevron: true) {
                        onOpen(.edit(activity))
                    }
                    .accessibilityHint("Change or delete it")
                }
                if offersWarmup, let workout = warmupFor {
                    if !activities.isEmpty || !toDo.isEmpty { SLHairline() }
                    let warmup = GeneralWarmup.make(exerciseIDs: workout.exercises.map(\.exerciseID))
                    row(symbol: "flame", title: "Warm-up for \(workout.short)",
                        detail: "about \(warmup.minutes) min · \(warmup.moves.contains(where: \.band) ? "bands and mobility" : "mobility")",
                        chevron: true) {
                        onOpen(.new(.warmup))
                    }
                    .accessibilityHint("Shows the moves, with a timer")
                }
                if !activities.isEmpty || !toDo.isEmpty || offersWarmup { SLHairline() }
                ActivityKindPair { onOpen(.new($0)) }
            }
            .clipShape(RoundedRectangle(cornerRadius: SL.Radius.xl, style: .continuous))
            .slCard()
        }
    }

    private func row(symbol: String, title: String, detail: String?, chevron: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: SL.Space.s3) {
                Image(systemName: symbol)
                    .font(.system(size: 15, weight: .semibold))
                    .foregroundStyle(SL.Ink.primary)
                    .frame(width: 36, height: 36)
                    .background(
                        RoundedRectangle(cornerRadius: SL.Radius.md, style: .continuous)
                            .fill(SL.Surface.raised2)
                    )
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 2) {
                    Text(title)
                        .slBody(SL.Weight.semibold)
                        .foregroundStyle(SL.Ink.primary)
                        .fixedSize(horizontal: false, vertical: true)
                    if let detail {
                        Text(detail)
                            .slMeta()
                            .slNumerals()
                            .foregroundStyle(SL.Ink.secondary)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
                Spacer(minLength: SL.Space.s2)
                if chevron {
                    SLGlyph(name: .chevronRight, size: 13).foregroundStyle(SL.Ink.tertiary)
                }
            }
            .padding(.horizontal, SL.Space.s4)
            .padding(.vertical, SL.Space.s3)
            .frame(maxWidth: .infinity, minHeight: 60, alignment: .leading)
            .contentShape(Rectangle())
        }
        .buttonStyle(SLRowButtonStyle())
        .accessibilityElement(children: .combine)
    }
}

/// Cardio and Stretching side by side, each by its own name: the two kinds
/// a day can hold besides lifting, in place of one "add" row.
struct ActivityKindPair: View {
    var iconSize: CGFloat = 36
    let onPick: (DayActivity.Kind) -> Void

    static func symbol(_ kind: DayActivity.Kind) -> String {
        kind == .stretch ? "figure.cooldown" : "figure.walk"
    }

    var body: some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: 0) {
                half(.cardio)
                Rectangle().fill(SL.Surface.hairline).frame(width: 1).padding(.vertical, SL.Space.s3)
                half(.stretch)
            }
            VStack(spacing: 0) {
                half(.cardio)
                SLHairline()
                half(.stretch)
            }
        }
    }

    private func half(_ kind: DayActivity.Kind) -> some View {
        Button { onPick(kind) } label: {
            HStack(spacing: SL.Space.s3) {
                Image(systemName: Self.symbol(kind))
                    .font(.system(size: iconSize * 0.42, weight: .semibold))
                    .foregroundStyle(SL.Ink.primary)
                    .frame(width: iconSize, height: iconSize)
                    .background(
                        RoundedRectangle(cornerRadius: SL.Radius.md, style: .continuous)
                            .fill(SL.Surface.raised2)
                    )
                    .accessibilityHidden(true)
                Text(ActivitySheet.kindTitle(kind))
                    .slBody(SL.Weight.semibold)
                    .foregroundStyle(SL.Ink.primary)
                    .fixedSize()
                Spacer(minLength: SL.Space.s1)
                Image(systemName: "plus")
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundStyle(SL.Ink.tertiary)
                    .accessibilityHidden(true)
            }
            .padding(.horizontal, SL.Space.s4)
            .padding(.vertical, SL.Space.s3)
            .frame(maxWidth: .infinity, minHeight: 60, alignment: .leading)
            .contentShape(Rectangle())
        }
        .buttonStyle(SLRowButtonStyle())
        .accessibilityLabel("Add \(kind == .stretch ? "stretching" : "cardio")")
        .accessibilityHint(kind == .stretch ? "Minutes and a video to follow, with a timer" : "Incline walk, bike, run and more, with a timer")
    }
}
