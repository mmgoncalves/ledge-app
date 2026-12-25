protocol UpdateTransactionUseCaseProtocol {
    func execute(transactionId: String, changes: TransactionChanges) async throws
}

final class UpdateTransactionUseCase: UpdateTransactionUseCaseProtocol {
    private let repository: TransactionRepository

    init(repository: TransactionRepository) {
        self.repository = repository
    }

    func execute(transactionId: String, changes: TransactionChanges) async throws {
        try await repository.updateTransaction(id: transactionId, changes: changes)
    }
}
