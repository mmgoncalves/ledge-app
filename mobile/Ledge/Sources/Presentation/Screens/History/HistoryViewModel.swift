import Foundation

@Observable
final class HistoryViewModel {

    enum ViewState {
        case loading
        case loaded([CycleHistoryEntry])
        case error(String)
    }

    var state: ViewState = .loading

    private let repository: BillingCycleRepository

    init(repository: BillingCycleRepository) {
        self.repository = repository
    }

    func load() async {
        do {
            state = .loaded(try await repository.getCycleHistory())
        } catch {
            state = .error(error.localizedDescription)
        }
    }
}
