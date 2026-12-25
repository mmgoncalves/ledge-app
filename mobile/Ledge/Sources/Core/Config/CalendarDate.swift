import Foundation

/// O backend trata datas como "datas puras" à meia-noite UTC.
/// Formatar no fuso do aparelho mostraria o dia anterior no Brasil,
/// então a exibição usa UTC e o envio usa o dia escolhido no fuso local.
enum CalendarDate {
    static let utc: TimeZone = TimeZone(secondsFromGMT: 0) ?? .gmt

    static var utcCalendar: Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = utc
        return calendar
    }

    /// Formata uma data vinda da API.
    static func format(_ date: Date, _ pattern: String) -> String {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "pt_BR")
        formatter.timeZone = utc
        formatter.dateFormat = pattern
        return formatter.string(from: date)
    }

    /// Dia escolhido pelo usuário no formato esperado pela API (yyyy-MM-dd).
    static func apiString(from localDate: Date, timeZone: TimeZone = .current) -> String {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.calendar = Calendar(identifier: .gregorian)
        formatter.timeZone = timeZone
        formatter.dateFormat = "yyyy-MM-dd"
        return formatter.string(from: localDate)
    }

    /// Converte uma data da API para o mesmo dia no fuso local (para o DatePicker).
    static func localDate(from apiDate: Date, calendar: Calendar = .current) -> Date {
        let components = utcCalendar.dateComponents([.year, .month, .day], from: apiDate)
        return calendar.date(from: components) ?? apiDate
    }
}

extension BillingCycle {
    var formattedPeriod: String {
        "\(CalendarDate.format(startDate, "d MMM")) – \(CalendarDate.format(endDate, "d MMM yyyy"))"
    }
}
