import Foundation

@Observable
final class TransactionsViewModel {

    // MARK: - State

    enum ViewState {
        case loading
        case loaded([Transaction])
        case empty
        case error(String)
    }

    var state: ViewState = .loading
    var currentCycle: BillingCycle
    var neighbors: CycleNeighbors?
    var deleteError: String?

    var canGoPrevious: Bool { neighbors?.previous != nil }
    var canGoNext: Bool { neighbors?.next != nil }

    // MARK: - Dependencies

    private let getCycleNeighborsUseCase: GetCycleNeighborsUseCaseProtocol
    private let getTransactionsUseCase: GetTransactionsUseCaseProtocol

    private let deleteTransactionUseCase: DeleteTransactionUseCaseProtocol

    // MARK: - Init

    init(
        initialCycle: BillingCycle,
        getCycleNeighborsUseCase: GetCycleNeighborsUseCaseProtocol,
        getTransactionsUseCase: GetTransactionsUseCaseProtocol,
        deleteTransactionUseCase: DeleteTransactionUseCaseProtocol
    ) {
        self.currentCycle = initialCycle
        self.getCycleNeighborsUseCase = getCycleNeighborsUseCase
        self.getTransactionsUseCase = getTransactionsUseCase
        self.deleteTransactionUseCase = deleteTransactionUseCase
    }

    // MARK: - Public

    func loadInitialData() async {
        await loadCycleData(for: currentCycle)
    }

    func goToPreviousCycle() async {
        guard let previous = neighbors?.previous else { return }
        currentCycle = previous
        await loadCycleData(for: previous)
    }

    func goToNextCycle() async {
        guard let next = neighbors?.next else { return }
        currentCycle = next
        await loadCycleData(for: next)
    }

    func refresh() async {
        await loadCycleData(for: currentCycle, showLoading: false)
    }

    func delete(_ transaction: Transaction, scope: DeleteScope = .single) async {
        do {
            try await deleteTransactionUseCase.execute(transactionId: transaction.id, scope: scope)
            await refresh()
        } catch {
            deleteError = error.localizedDescription
        }
    }

    // MARK: - Private

    /// Carrega transações e vizinhos do ciclo em paralelo.
    /// As setas ficam disponíveis assim que os vizinhos chegarem,
    /// sem bloquear a exibição da lista de transações.
    private func loadCycleData(for cycle: BillingCycle, showLoading: Bool = true) async {
        // No refresh a lista continua na tela; removê-la cancelaria o .refreshable
        if showLoading { state = .loading }
        do {
            async let transactions = getTransactionsUseCase.execute(cycleId: cycle.id)
            async let fetchedNeighbors = getCycleNeighborsUseCase.execute(cycleId: cycle.id)

            let (txns, nbrs) = try await (transactions, fetchedNeighbors)
            neighbors = nbrs
            state = txns.isEmpty ? .empty : .loaded(txns)
        } catch {
            state = .error(error.localizedDescription)
        }
    }
}
