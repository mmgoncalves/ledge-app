import Foundation

/// Totais de um ciclo no histórico. Valores em centavos.
struct CycleHistoryEntry: Identifiable, Equatable {
    let id: String
    let startDate: Date
    let endDate: Date
    let isCurrent: Bool
    let totalIncome: Int
    let totalEssential: Int
    let totalNonEssential: Int
    let balance: Int
}
