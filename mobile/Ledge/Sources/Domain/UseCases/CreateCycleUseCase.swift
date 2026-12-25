protocol CreateCycleUseCaseProtocol {
    func execute(cutDay: Int) async throws
    func changeCutDay(_ cutDay: Int) async throws
}

final class CreateCycleUseCase: CreateCycleUseCaseProtocol {
    private let repository: BillingCycleRepository

    init(repository: BillingCycleRepository) {
        self.repository = repository
    }

    func execute(cutDay: Int) async throws {
        try await repository.createCycle(cutDay: cutDay)
    }

    func changeCutDay(_ cutDay: Int) async throws {
        try await repository.changeCutDay(cutDay)
    }
}
