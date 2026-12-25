protocol TransactionRepository: AnyObject {
    /// Cria um lançamento no ciclo correspondente à sua data.
    /// Retorna o primeiro lançamento criado (ou a primeira parcela, se parcelado).
    func createTransaction(input: NewTransaction) async throws -> Transaction

    func updateTransaction(id: String, changes: TransactionChanges) async throws

    func deleteTransaction(id: String, scope: DeleteScope) async throws
}
