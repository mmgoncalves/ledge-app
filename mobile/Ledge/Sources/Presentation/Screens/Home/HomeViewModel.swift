import Foundation

@Observable
final class HomeViewModel {

    // MARK: - State

    enum ViewState {
        case loading
        case loaded(cycle: BillingCycle, summary: CycleSummary)
        case noCycle
        case error(String)
    }

    enum ExportState {
        case idle
        case loading
        case error(String)
    }

    var state: ViewState = .loading
    var showAddTransaction: Bool = false
    var isCreatingCycle: Bool = false
    var cutDayError: String?

    // Export
    var exportState: ExportState = .idle
    var showExportPicker: Bool = false
    var exportData: Data?
    var exportFormat: ExportFormat = .json
    var showShareSheet: Bool = false

    // MARK: - Dependencies

    private let summaryUseCase: GetCurrentCycleSummaryUseCaseProtocol
    private let exportUseCase: ExportDataUseCaseProtocol

    private let createCycleUseCase: CreateCycleUseCaseProtocol

    // MARK: - Init

    init(
        useCase: GetCurrentCycleSummaryUseCaseProtocol,
        createCycleUseCase: CreateCycleUseCaseProtocol,
        exportUseCase: ExportDataUseCaseProtocol = ExportDataUseCase(repository: ExportRepositoryImpl())
    ) {
        self.summaryUseCase = useCase
        self.exportUseCase = exportUseCase
        self.createCycleUseCase = createCycleUseCase
    }

    // MARK: - Summary

    /// Recarrega sem trocar a tela pelo indicador de carregamento.
    func refresh() async {
        do {
            try await fetch()
        } catch {
            // Falha ao atualizar não apaga o resumo que já está na tela
            if case .loaded = state { return }
            state = .error(error.localizedDescription)
        }
    }

    func load() async {
        state = .loading
        await refresh()
    }

    func createFirstCycle(cutDay: Int) async {
        isCreatingCycle = true
        defer { isCreatingCycle = false }
        do {
            try await createCycleUseCase.execute(cutDay: cutDay)
            await load()
        } catch {
            state = .error(error.localizedDescription)
        }
    }

    func changeCutDay(_ cutDay: Int) async {
        do {
            try await createCycleUseCase.changeCutDay(cutDay)
            await refresh()
        } catch {
            cutDayError = error.localizedDescription
        }
    }

    private func fetch() async throws {
        if let result = try await summaryUseCase.execute() {
            state = .loaded(cycle: result.cycle, summary: result.summary)
        } else {
            state = .noCycle
        }
    }

    // MARK: - Export

    func export(format: ExportFormat) async {
        exportState = .loading
        exportFormat = format
        do {
            exportData = try await exportUseCase.execute(format: format)
            exportState = .idle
            showShareSheet = true
        } catch {
            exportState = .error(error.localizedDescription)
        }
    }
}
