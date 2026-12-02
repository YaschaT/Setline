import Foundation
import SwiftData
import SetlineCore

/// The device's copy of the training state, and the app's source of truth
/// while offline.
///
/// One row per account, holding what this device shows plus the changes it
/// still has to send.
///
/// The shared state stays the web app's JSON, so both clients read and write
/// the same `public.user_state` row. The device never sends that copy back:
/// a copy is stale the moment the web app writes. It sends `StateChange`s,
/// which the sync applies to whatever is stored at that moment.
@Model
final class StoredState {
    /// The account this data belongs to, so one account never inherits
    /// another's sessions — the rule `claimLocalState` enforces on the web.
    var ownerEmail: String
    /// What this device shows: the last stored state it knows, with its own
    /// pending changes applied on top.
    var blob: Data
    var updatedAt: Date
    /// Set while this device holds changes the account does not have yet.
    var hasPendingChanges: Bool
    /// Those changes, oldest first. `nil` in rows saved before changes were
    /// recorded one by one.
    var pendingChanges: Data?
    /// When a row from before recorded changes still held unsynced work. That
    /// work is recovered — additions only — on the next successful sync.
    var recoverySince: Date?
    var lastSyncedAt: Date?

    init(
        ownerEmail: String,
        blob: Data,
        updatedAt: Date = Date(),
        hasPendingChanges: Bool = false,
        pendingChanges: Data? = nil,
        recoverySince: Date? = nil,
        lastSyncedAt: Date? = nil
    ) {
        self.ownerEmail = ownerEmail
        self.blob = blob
        self.updatedAt = updatedAt
        self.hasPendingChanges = hasPendingChanges
        self.pendingChanges = pendingChanges
        self.recoverySince = recoverySince
        self.lastSyncedAt = lastSyncedAt
    }
}

/// The last state written and its bytes. A sync that changed nothing hands
/// back the state already stored; comparing is far cheaper than encoding
/// the whole of it again to store the same bytes.
@MainActor
private final class WrittenBlob {
    var email = ""
    var raw: [String: JSONValue] = [:]
    var data = Data()
}

@MainActor
struct LocalStore {
    let context: ModelContext
    private let written = WrittenBlob()

    private func row(for email: String) -> StoredState? {
        let lowered = email.lowercased()
        let descriptor = FetchDescriptor<StoredState>(
            predicate: #Predicate { $0.ownerEmail == lowered }
        )
        return try? context.fetch(descriptor).first
    }

    /// Every account this device keeps data for: the one record of who has
    /// used this phone, which decides who may take the photos kept before
    /// photos had owners (`PhotoOwner.mayAdoptUnownedPhotos`).
    func accountEmails() -> [String] {
        ((try? context.fetch(FetchDescriptor<StoredState>())) ?? []).map(\.ownerEmail)
    }

    func load(for email: String) -> LegacyState? {
        row(for: email).flatMap { try? LegacyState(data: $0.blob) }
    }

    func pendingChanges(for email: String) -> [StateChange] {
        guard let data = row(for: email)?.pendingChanges else { return [] }
        return (try? StateChange.decoder.decode([StateChange].self, from: data)) ?? []
    }

    func lastSyncedAt(for email: String) -> Date? {
        row(for: email)?.lastSyncedAt
    }

    /// Unsynced work saved before changes were recorded, if this device has
    /// any. Marked once, so it survives further saves until a sync recovers it.
    func unrecordedWork(for email: String) -> (state: LegacyState, savedAt: Date)? {
        guard let row = row(for: email) else { return nil }
        // Asked on every sync, and almost always the answer is no: decide
        // that from the flags before reading the whole blob.
        if let since = row.recoverySince {
            return (try? LegacyState(data: row.blob)).map { ($0, since) }
        }
        guard row.hasPendingChanges, row.pendingChanges == nil,
              let state = try? LegacyState(data: row.blob)
        else { return nil }
        row.recoverySince = row.updatedAt
        try? context.save()
        return (state, row.updatedAt)
    }

    /// Saves what the device shows and the changes it still has to send.
    func save(_ state: LegacyState, pending: [StateChange], for email: String) {
        write(state, pending: pending, syncedAt: nil, for: email)
    }

    /// After a sync: the stored state as the account now has it, plus any
    /// changes made while the sync ran.
    func markSynced(_ state: LegacyState, pending: [StateChange], at date: Date, for email: String) {
        write(state, pending: pending, syncedAt: date, for: email)
    }

    private func write(_ state: LegacyState, pending: [StateChange], syncedAt: Date?, for email: String) {
        let data: Data
        if written.email == email, written.raw == state.raw {
            data = written.data
        } else {
            guard let encoded = try? state.encoded() else { return }
            data = encoded
            written.email = email
            written.raw = state.raw
            written.data = encoded
        }
        guard let changes = try? StateChange.encoder.encode(pending) else { return }
        if let row = row(for: email) {
            if row.blob != data { row.blob = data }
            row.updatedAt = Date()
            row.hasPendingChanges = !pending.isEmpty
            row.pendingChanges = changes
            if let syncedAt {
                row.lastSyncedAt = syncedAt
                row.recoverySince = nil
            }
        } else {
            context.insert(StoredState(
                ownerEmail: email.lowercased(),
                blob: data,
                hasPendingChanges: !pending.isEmpty,
                pendingChanges: changes,
                lastSyncedAt: syncedAt
            ))
        }
        try? context.save()
    }
}
