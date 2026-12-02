import Foundation

/// JSON text straight to and from `JSONValue`, without `Codable`.
///
/// Through `Codable` a value only finds out what it is by trying each type
/// in turn, and every miss builds and throws a `DecodingError`. A year of
/// training and eating took over a second to read that way, on the main
/// thread, on every logged set. This reads each byte once.
///
/// Numbers still become `Decimal` from their literal text, so a stored 82.4
/// stays 82.4, exactly as the `Codable` path kept it.
extension JSONValue {
    public init(jsonText data: Data) throws {
        self = try data.withUnsafeBytes { raw in
            var parser = JSONTextParser(bytes: raw.bindMemory(to: UInt8.self))
            return try parser.document()
        }
    }

    /// The same text `JSONEncoder` writes with `.sortedKeys`: slashes
    /// escaped, keys in order, no whitespace.
    public func jsonText() -> Data {
        var writer = JSONTextWriter()
        writer.write(self)
        return Data(writer.bytes)
    }
}

public struct JSONTextError: Error, Equatable, CustomStringConvertible {
    public let offset: Int
    public let reason: String

    public var description: String { "JSON text at byte \(offset): \(reason)" }
}

// MARK: - Reading

private struct JSONTextParser {
    let bytes: UnsafeBufferPointer<UInt8>
    var index = 0

    init(bytes: UnsafeBufferPointer<UInt8>) { self.bytes = bytes }

    mutating func document() throws -> JSONValue {
        if bytes.count >= 3, bytes[0] == 0xEF, bytes[1] == 0xBB, bytes[2] == 0xBF { index = 3 }
        skipWhitespace()
        let value = try value(depth: 0)
        skipWhitespace()
        guard index == bytes.count else { throw failure("Unexpected text after the value") }
        return value
    }

    private func failure(_ reason: String) -> JSONTextError {
        JSONTextError(offset: index, reason: reason)
    }

    private mutating func skipWhitespace() {
        while index < bytes.count {
            switch bytes[index] {
            case 0x20, 0x09, 0x0A, 0x0D: index += 1
            default: return
            }
        }
    }

    private mutating func consume(_ byte: UInt8) -> Bool {
        guard index < bytes.count, bytes[index] == byte else { return false }
        index += 1
        return true
    }

    private mutating func value(depth: Int) throws -> JSONValue {
        guard depth < 512 else { throw failure("Nested too deeply") }
        guard index < bytes.count else { throw failure("Unexpected end") }
        switch bytes[index] {
        case Byte.openBrace: return try object(depth: depth)
        case Byte.openBracket: return try array(depth: depth)
        case Byte.quote: return .string(try string())
        case UInt8(ascii: "t"): try literal("true"); return .bool(true)
        case UInt8(ascii: "f"): try literal("false"); return .bool(false)
        case UInt8(ascii: "n"): try literal("null"); return .null
        case Byte.minus, Byte.zero...Byte.nine: return .number(try number())
        default: throw failure("Unexpected character")
        }
    }

    private mutating func literal(_ word: StaticString) throws {
        let count = word.utf8CodeUnitCount
        guard index + count <= bytes.count else { throw failure("Unexpected end") }
        let expected = UnsafeBufferPointer(start: word.utf8Start, count: count)
        for offset in 0..<count where bytes[index + offset] != expected[offset] {
            throw failure("Unexpected character")
        }
        index += count
    }

    private mutating func object(depth: Int) throws -> JSONValue {
        index += 1
        var object: [String: JSONValue] = [:]
        skipWhitespace()
        if consume(Byte.closeBrace) { return .object(object) }
        while true {
            skipWhitespace()
            guard index < bytes.count, bytes[index] == Byte.quote else { throw failure("Expected a key") }
            let key = try string()
            skipWhitespace()
            guard consume(Byte.colon) else { throw failure("Expected :") }
            skipWhitespace()
            object[key] = try value(depth: depth + 1)
            skipWhitespace()
            if consume(Byte.comma) { continue }
            if consume(Byte.closeBrace) { return .object(object) }
            throw failure("Expected , or }")
        }
    }

    private mutating func array(depth: Int) throws -> JSONValue {
        index += 1
        var array: [JSONValue] = []
        skipWhitespace()
        if consume(Byte.closeBracket) { return .array(array) }
        while true {
            skipWhitespace()
            array.append(try value(depth: depth + 1))
            skipWhitespace()
            if consume(Byte.comma) { continue }
            if consume(Byte.closeBracket) { return .array(array) }
            throw failure("Expected , or ]")
        }
    }

    private mutating func string() throws -> String {
        index += 1
        let start = index
        while index < bytes.count {
            let byte = bytes[index]
            if byte == Byte.quote {
                let text = String(decoding: UnsafeBufferPointer(rebasing: bytes[start..<index]), as: UTF8.self)
                index += 1
                return text
            }
            if byte == Byte.backslash { return try escapedString(from: start) }
            if byte < 0x20 { throw failure("Control character in a string") }
            index += 1
        }
        throw failure("Unterminated string")
    }

    /// The slow path, only for strings that hold an escape.
    private mutating func escapedString(from start: Int) throws -> String {
        var buffer = Array(UnsafeBufferPointer(rebasing: bytes[start..<index]))
        while index < bytes.count {
            let byte = bytes[index]
            index += 1
            switch byte {
            case Byte.quote:
                return String(decoding: buffer, as: UTF8.self)
            case Byte.backslash:
                guard index < bytes.count else { throw failure("Unterminated string") }
                let escape = bytes[index]
                index += 1
                switch escape {
                case Byte.quote, Byte.backslash, Byte.slash: buffer.append(escape)
                case UInt8(ascii: "b"): buffer.append(0x08)
                case UInt8(ascii: "f"): buffer.append(0x0C)
                case UInt8(ascii: "n"): buffer.append(0x0A)
                case UInt8(ascii: "r"): buffer.append(0x0D)
                case UInt8(ascii: "t"): buffer.append(0x09)
                case UInt8(ascii: "u"):
                    var code = try hex4()
                    if (0xD800...0xDBFF).contains(code) {
                        guard index + 1 < bytes.count, bytes[index] == Byte.backslash, bytes[index + 1] == UInt8(ascii: "u") else {
                            throw failure("Unpaired surrogate")
                        }
                        index += 2
                        let low = try hex4()
                        guard (0xDC00...0xDFFF).contains(low) else { throw failure("Unpaired surrogate") }
                        code = 0x10000 + ((code - 0xD800) << 10) + (low - 0xDC00)
                    } else if (0xDC00...0xDFFF).contains(code) {
                        throw failure("Unpaired surrogate")
                    }
                    guard let scalar = Unicode.Scalar(code) else { throw failure("Invalid escape") }
                    UTF8.encode(scalar) { buffer.append($0) }
                default:
                    throw failure("Invalid escape")
                }
            default:
                if byte < 0x20 { throw failure("Control character in a string") }
                buffer.append(byte)
            }
        }
        throw failure("Unterminated string")
    }

    private mutating func hex4() throws -> UInt32 {
        guard index + 4 <= bytes.count else { throw failure("Unexpected end") }
        var code: UInt32 = 0
        for _ in 0..<4 {
            let byte = bytes[index]
            let digit: UInt8
            switch byte {
            case Byte.zero...Byte.nine: digit = byte - Byte.zero
            case UInt8(ascii: "a")...UInt8(ascii: "f"): digit = byte - UInt8(ascii: "a") + 10
            case UInt8(ascii: "A")...UInt8(ascii: "F"): digit = byte - UInt8(ascii: "A") + 10
            default: throw failure("Invalid \\u escape")
            }
            code = code << 4 | UInt32(digit)
            index += 1
        }
        return code
    }

    private func isDigit(at position: Int) -> Bool {
        position < bytes.count && (Byte.zero...Byte.nine).contains(bytes[position])
    }

    private mutating func number() throws -> Decimal {
        let start = index
        let negative = bytes[index] == Byte.minus
        if negative { index += 1 }
        guard isDigit(at: index) else { throw failure("Expected a digit") }
        if bytes[index] == Byte.zero {
            index += 1
        } else {
            while isDigit(at: index) { index += 1 }
        }
        var isInteger = true
        if index < bytes.count, bytes[index] == Byte.dot {
            isInteger = false
            index += 1
            guard isDigit(at: index) else { throw failure("Expected a digit") }
            while isDigit(at: index) { index += 1 }
        }
        if index < bytes.count, bytes[index] == UInt8(ascii: "e") || bytes[index] == UInt8(ascii: "E") {
            isInteger = false
            index += 1
            if index < bytes.count, bytes[index] == Byte.plus || bytes[index] == Byte.minus { index += 1 }
            guard isDigit(at: index) else { throw failure("Expected a digit") }
            while isDigit(at: index) { index += 1 }
        }
        // Whole numbers that fit are most of them: sets, kcal, grams.
        let digits = index - start - (negative ? 1 : 0)
        if isInteger, digits <= 18 {
            var magnitude: Int64 = 0
            for position in (start + (negative ? 1 : 0))..<index {
                magnitude = magnitude * 10 + Int64(bytes[position] - Byte.zero)
            }
            return Decimal(negative ? -magnitude : magnitude)
        }
        let text = String(decoding: UnsafeBufferPointer(rebasing: bytes[start..<index]), as: UTF8.self)
        guard let decimal = Decimal(string: text) else { throw failure("Number out of range") }
        return decimal
    }
}

// MARK: - Writing

struct JSONTextWriter {
    var bytes: [UInt8] = []

    init() { bytes.reserveCapacity(64 * 1024) }

    mutating func write(_ value: JSONValue) {
        switch value {
        case .null: append("null")
        case .bool(let flag): append(flag ? "true" : "false")
        case .number(let number): write(number: number)
        case .string(let text): write(string: text)
        case .array(let items):
            bytes.append(Byte.openBracket)
            for (position, item) in items.enumerated() {
                if position > 0 { bytes.append(Byte.comma) }
                write(item)
            }
            bytes.append(Byte.closeBracket)
        case .object(let members):
            bytes.append(Byte.openBrace)
            for (position, key) in members.keys.sorted(by: Self.keyOrder).enumerated() {
                if position > 0 { bytes.append(Byte.comma) }
                write(string: key)
                bytes.append(Byte.colon)
                write(members[key]!)
            }
            bytes.append(Byte.closeBrace)
        }
    }

    /// What `Decimal.description` writes, which `JSONEncoder` uses. That
    /// builds its digits the slow way, two microseconds a number; numbers
    /// that fit 64 bits are written straight from the mantissa.
    mutating func write(number: Decimal) {
        guard let text = Self.plainDigits(number) else {
            bytes.append(contentsOf: number.description.utf8)
            return
        }
        bytes.append(contentsOf: text)
    }

    static func plainDigits(_ number: Decimal) -> [UInt8]? {
        if number._length == 0 {
            return number._isNegative == 0 ? [Byte.zero] : nil
        }
        guard number._length <= 4 else { return nil }
        let words = number._mantissa
        var mantissa = UInt64(words.0) | UInt64(words.1) << 16 | UInt64(words.2) << 32 | UInt64(words.3) << 48
        let exponent = Int(number._exponent)
        if exponent > 0 {
            guard exponent <= 19 else { return nil }
            for _ in 0..<exponent {
                let (scaled, overflow) = mantissa.multipliedReportingOverflow(by: 10)
                if overflow { return nil }
                mantissa = scaled
            }
        } else if exponent < 0 {
            // A trailing zero after the point is written as stored; leave that
            // shape to `description`.
            guard exponent >= -19, mantissa % 10 != 0 else { return nil }
        }
        var digits: [UInt8] = []
        repeat {
            digits.append(Byte.zero + UInt8(mantissa % 10))
            mantissa /= 10
        } while mantissa > 0
        digits.reverse()

        var text: [UInt8] = number._isNegative != 0 ? [Byte.minus] : []
        if exponent >= 0 {
            text.append(contentsOf: digits)
        } else {
            let point = digits.count + exponent
            if point > 0 {
                text.append(contentsOf: digits[..<point])
                text.append(Byte.dot)
                text.append(contentsOf: digits[point...])
            } else {
                text.append(Byte.zero)
                text.append(Byte.dot)
                text.append(contentsOf: repeatElement(Byte.zero, count: -point))
                text.append(contentsOf: digits)
            }
        }
        return text
    }

    /// Byte order, which is what `.sortedKeys` gives for the plain ASCII
    /// keys the state uses.
    private static func keyOrder(_ lhs: String, _ rhs: String) -> Bool {
        lhs.utf8.lexicographicallyPrecedes(rhs.utf8)
    }

    private mutating func append(_ word: StaticString) {
        bytes.append(contentsOf: UnsafeBufferPointer(start: word.utf8Start, count: word.utf8CodeUnitCount))
    }

    private static let hexDigits = Array("0123456789abcdef".utf8)

    private mutating func write(string: String) {
        bytes.append(Byte.quote)
        var text = string
        text.withUTF8 { utf8 in
            // Runs that need no escaping, which is nearly all text, go in whole.
            var runStart = 0
            for position in 0..<utf8.count {
                let byte = utf8[position]
                guard byte < 0x20 || byte == Byte.quote || byte == Byte.backslash || byte == Byte.slash else { continue }
                bytes.append(contentsOf: UnsafeBufferPointer(rebasing: utf8[runStart..<position]))
                writeEscape(byte)
                runStart = position + 1
            }
            bytes.append(contentsOf: UnsafeBufferPointer(rebasing: utf8[runStart...]))
        }
        bytes.append(Byte.quote)
    }

    private mutating func writeEscape(_ byte: UInt8) {
        bytes.append(Byte.backslash)
        switch byte {
        case 0x08: bytes.append(UInt8(ascii: "b"))
        case 0x0C: bytes.append(UInt8(ascii: "f"))
        case 0x0A: bytes.append(UInt8(ascii: "n"))
        case 0x0D: bytes.append(UInt8(ascii: "r"))
        case 0x09: bytes.append(UInt8(ascii: "t"))
        case 0x00..<0x20:
            append("u00")
            bytes.append(Self.hexDigits[Int(byte >> 4)])
            bytes.append(Self.hexDigits[Int(byte & 0x0F)])
        default:
            bytes.append(byte)
        }
    }
}

private enum Byte {
    static let quote = UInt8(ascii: "\"")
    static let backslash = UInt8(ascii: "\\")
    static let slash = UInt8(ascii: "/")
    static let openBrace = UInt8(ascii: "{")
    static let closeBrace = UInt8(ascii: "}")
    static let openBracket = UInt8(ascii: "[")
    static let closeBracket = UInt8(ascii: "]")
    static let colon = UInt8(ascii: ":")
    static let comma = UInt8(ascii: ",")
    static let minus = UInt8(ascii: "-")
    static let plus = UInt8(ascii: "+")
    static let dot = UInt8(ascii: ".")
    static let zero = UInt8(ascii: "0")
    static let nine = UInt8(ascii: "9")
}
