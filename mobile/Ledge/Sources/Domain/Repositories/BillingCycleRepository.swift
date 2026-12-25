import Foundation

/// Interface para acesso aos ciclos de fatura.
///
/// Vive no Domain — sem imports de Foundation além do necessário.
protocol BillingCycleRepository: AnyObject {
    /// Retorna o ciclo ativo no momento, ou `nil` se não houver nenhum.
    func getCurrentCycle() async throws -> BillingCycle?

    /// Cria o ciclo que contém hoje a partir do dia de fechamento.
    func createCycle(cutDay: Int) async throws

    /// Totais dos ciclos recentes e futuros, em ordem cronológica.
    func getCycleHistory() async throws -> [CycleHistoryEntry]

    /// Muda o dia de fechamento a partir do ciclo atual.
    func changeCutDay(_ cutDay: Int) async throws

    /// Retorna o resumo financeiro de um ciclo específico.
    func getCycleSummary(cycleId: String) async throws -> CycleSummary

    /// Retorna os lançamentos de um ciclo específico, ordenados por data.
    func getTransactions(cycleId: String) async throws -> [Transaction]

    /// Retorna o ciclo imediatamente anterior e o próximo para um dado ciclo.
    func getCycleNeighbors(cycleId: String) async throws -> CycleNeighbors
}
