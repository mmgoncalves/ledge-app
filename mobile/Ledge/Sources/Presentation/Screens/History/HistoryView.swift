import Charts
import SwiftUI

struct HistoryView: View {
    @State private var viewModel = HistoryViewModel(repository: BillingCycleRepositoryImpl())

    var body: some View {
        content
            .navigationTitle("Histórico")
            .navigationBarTitleDisplayMode(.inline)
            .task { await viewModel.load() }
    }

    @ViewBuilder
    private var content: some View {
        switch viewModel.state {
        case .loading:
            ProgressView("Carregando...")

        case .loaded(let entries):
            List {
                Section("Gastos por ciclo") {
                    chart(entries)
                }
                Section {
                    ForEach(entries.reversed()) { entry in
                        row(entry)
                    }
                } footer: {
                    Text("Ciclos futuros mostram o que já está comprometido em parcelas.")
                }
            }
            .refreshable { await viewModel.load() }

        case .error(let message):
            VStack(spacing: 16) {
                Text(message)
                    .foregroundStyle(.secondary)
                Button("Tentar novamente") {
                    Task { await viewModel.load() }
                }
                .buttonStyle(.borderedProminent)
            }
        }
    }

    private func chart(_ entries: [CycleHistoryEntry]) -> some View {
        Chart(entries) { entry in
            BarMark(
                x: .value("Ciclo", entry.label),
                y: .value("Valor", Double(entry.totalEssential) / 100)
            )
            .foregroundStyle(by: .value("Tipo", TransactionType.essential.label))

            BarMark(
                x: .value("Ciclo", entry.label),
                y: .value("Valor", Double(entry.totalNonEssential) / 100)
            )
            .foregroundStyle(by: .value("Tipo", TransactionType.nonEssential.label))
        }
        .chartForegroundStyleScale([
            TransactionType.essential.label: Color.blue,
            TransactionType.nonEssential.label: Color.orange,
        ])
        .chartScrollableAxes(.horizontal)
        .chartXVisibleDomain(length: 6)
        .chartScrollPosition(initialX: entries.suffix(9).first?.label ?? "")
        .frame(height: 220)
    }

    private func row(_ entry: CycleHistoryEntry) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack {
                Text(entry.label)
                    .font(.body.bold())
                if entry.isCurrent {
                    Text("atual")
                        .font(.caption)
                        .foregroundStyle(.blue)
                }
                Spacer()
                Text(entry.balance.formattedAsBRL)
                    .font(.body.monospacedDigit())
                    .foregroundStyle(entry.balance >= 0 ? .green : .red)
            }
            Text("Receitas \(entry.totalIncome.formattedAsBRL) · Gastos \((entry.totalEssential + entry.totalNonEssential).formattedAsBRL)")
                .font(.caption)
                .foregroundStyle(.secondary)
        }
    }
}

private extension CycleHistoryEntry {
    /// O ciclo leva o nome do mês em que a fatura fecha.
    var label: String {
        CalendarDate.format(endDate, "MMM yy")
    }
}
