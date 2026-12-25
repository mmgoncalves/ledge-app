protocol DeleteTransactionUseCaseProtocol {
    func execute(transactionId: String) async throws
}

final class DeleteTransactionUseCase: DeleteTransactionUseCaseProtocol {
    private let repository: TransactionRepository

    init(repository: TransactionRepository) {
        self.repository = repository
    }

    func execute(transactionId: String) async throws {
        try await repository.deleteTransaction(id: transactionId)
    }
}
