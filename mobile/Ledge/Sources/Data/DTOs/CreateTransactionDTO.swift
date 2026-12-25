import Foundation

struct CreateTransactionRequest: Encodable {
    let description: String
    let totalAmount: Int
    let date: String         // YYYY-MM-DD
    let type: String
    let paymentMethod: String
    let installmentTotal: Int
}

struct UpdateTransactionRequest: Encodable {
    let description: String
    let amount: Int
    let date: String         // YYYY-MM-DD
    let type: String
    let paymentMethod: String
}

extension NewTransaction {
    func toRequest() -> CreateTransactionRequest {
        CreateTransactionRequest(
            description: description,
            totalAmount: totalAmount,
            date: CalendarDate.apiString(from: date),
            type: type.rawValue,
            paymentMethod: paymentMethod.rawValue,
            installmentTotal: installmentTotal
        )
    }
}

extension TransactionChanges {
    func toRequest() -> UpdateTransactionRequest {
        UpdateTransactionRequest(
            description: description,
            amount: amount,
            date: CalendarDate.apiString(from: date),
            type: type.rawValue,
            paymentMethod: paymentMethod.rawValue
        )
    }
}
