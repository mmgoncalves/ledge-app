import Foundation

final class TransactionRepositoryImpl: TransactionRepository {

    // MARK: - Dependencies

    private let client: APIClient
    private let keychain: KeychainServiceProtocol

    // MARK: - Init

    init(
        client: APIClient = APIClient(),
        keychain: KeychainServiceProtocol = KeychainService.shared
    ) {
        self.client = client
        self.keychain = keychain
    }

    // MARK: - TransactionRepository

    func createTransaction(input: NewTransaction) async throws -> Transaction {
        let token = try requireToken()
        let body = input.toRequest()
        // O backend retorna um array (uma entrada por parcela criada).
        let responses: [TransactionResponse] = try await client.post(
            path: "transactions",
            body: body,
            token: token
        )
        guard let first = responses.first, let transaction = first.toDomain() else {
            throw APIError.httpError(statusCode: 500, message: "Resposta inválida do servidor")
        }
        return transaction
    }

    func updateTransaction(id: String, changes: TransactionChanges) async throws {
        let token = try requireToken()
        let _: TransactionResponse = try await client.put(
            path: "transactions/\(id)",
            body: changes.toRequest(),
            token: token
        )
    }

    func deleteTransaction(id: String, scope: DeleteScope) async throws {
        let token = try requireToken()
        try await client.delete(path: "transactions/\(id)?scope=\(scope.rawValue)", token: token)
    }

    // MARK: - Private

    private func requireToken() throws -> String {
        guard let token = try keychain.loadToken() else {
            throw APIError.httpError(statusCode: 401, message: "Sessão expirada. Faça login novamente.")
        }
        return token
    }
}
