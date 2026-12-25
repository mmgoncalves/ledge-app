import SwiftUI

struct HomeView: View {
    @State private var viewModel: HomeViewModel
    let onLogout: () -> Void

    init(onLogout: @escaping () -> Void) {
        self.onLogout = onLogout
        self._viewModel = State(
            initialValue: HomeViewModel(
                useCase: GetCurrentCycleSummaryUseCase(
                    repository: BillingCycleRepositoryImpl()
                ),
                createCycleUseCase: CreateCycleUseCase(repository: BillingCycleRepositoryImpl())
            )
        )
    }

    var body: some View {
        NavigationStack {
            Group {
                switch viewModel.state {
                case .loading:
                    ProgressView("Carregando...")
                        .frame(maxWidth: .infinity, maxHeight: .infinity)

                case .noCycle:
                    NoCycleView(isCreating: viewModel.isCreatingCycle) { cutDay in
                        Task { await viewModel.createFirstCycle(cutDay: cutDay) }
                    }

                case .loaded(let cycle, let summary):
                    SummaryView(cycle: cycle, summary: summary) { cutDay in
                        Task { await viewModel.changeCutDay(cutDay) }
                    }
                        // Atualiza os totais ao voltar da lista de lançamentos
                        .onAppear { Task { await viewModel.refresh() } }
                        .refreshable { await viewModel.refresh() }
                        .overlay(alignment: .bottomTrailing) {
                            AddButton {
                                viewModel.showAddTransaction = true
                            }
                            .padding(24)
                        }

                case .error(let message):
                    ErrorView(message: message) {
                        Task { await viewModel.load() }
                    }
                }
            }
            .navigationTitle("Ledge")
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Button("Sair", action: onLogout)
                }
                ToolbarItem(placement: .topBarTrailing) {
                    NavigationLink(destination: HistoryView()) {
                        Image(systemName: "chart.bar.xaxis")
                    }
                    .accessibilityLabel("Histórico")
                }
                ToolbarItem(placement: .topBarTrailing) {
                    exportToolbarButton
                }
            }
        }
        .task { await viewModel.load() }
        .sheet(isPresented: $viewModel.showAddTransaction) {
            if case .loaded = viewModel.state {
                AddTransactionView {
                    viewModel.showAddTransaction = false
                    Task { await viewModel.refresh() }
                }
                .presentationDetents([.large])
                .presentationDragIndicator(.visible)
            }
        }
        .confirmationDialog(
            "Exportar dados",
            isPresented: $viewModel.showExportPicker,
            titleVisibility: .visible
        ) {
            ForEach(ExportFormat.allCases, id: \.self) { format in
                Button(format.label) {
                    Task { await viewModel.export(format: format) }
                }
            }
            Button("Cancelar", role: .cancel) {}
        }
        .sheet(isPresented: $viewModel.showShareSheet) {
            if let data = viewModel.exportData {
                ShareSheet(
                    data: data,
                    filename: viewModel.exportFormat.filename,
                    mimeType: viewModel.exportFormat.mimeType
                )
                .presentationDetents([.medium, .large])
            }
        }
        .alert("Erro ao mudar o fechamento", isPresented: cutDayErrorBinding) {
            Button("OK") { viewModel.cutDayError = nil }
        } message: {
            Text(viewModel.cutDayError ?? "")
        }
        .alert("Erro ao exportar", isPresented: exportErrorBinding) {
            Button("OK") { viewModel.exportState = .idle }
        } message: {
            if case .error(let msg) = viewModel.exportState {
                Text(msg)
            }
        }
    }

    // MARK: - Export toolbar button

    private var exportToolbarButton: some View {
        Group {
            if case .loading = viewModel.exportState {
                ProgressView()
                    .scaleEffect(0.8)
            } else {
                Button {
                    viewModel.showExportPicker = true
                } label: {
                    Image(systemName: "square.and.arrow.up")
                }
            }
        }
    }

    private var cutDayErrorBinding: Binding<Bool> {
        Binding(
            get: { viewModel.cutDayError != nil },
            set: { if !$0 { viewModel.cutDayError = nil } }
        )
    }

    private var exportErrorBinding: Binding<Bool> {
        Binding(
            get: {
                if case .error = viewModel.exportState { return true }
                return false
            },
            set: { _ in }
        )
    }
}

// MARK: - Add button (FAB)

private struct AddButton: View {
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Image(systemName: "plus")
                .font(.title2.bold())
                .foregroundStyle(.white)
                .frame(width: 56, height: 56)
                .background(.blue, in: Circle())
                .shadow(color: .blue.opacity(0.4), radius: 8, y: 4)
        }
        .accessibilityLabel("Adicionar lançamento")
    }
}

// MARK: - Summary view

private struct SummaryView: View {
    let cycle: BillingCycle
    let summary: CycleSummary
    let onChangeCutDay: (Int) -> Void

    var body: some View {
        ScrollView {
            VStack(spacing: 16) {
                cyclePeriodHeader
                summaryCards
                transactionCountFooter
            }
            .padding()
        }
    }

    private var cyclePeriodHeader: some View {
        VStack(spacing: 4) {
            Text("Ciclo atual")
                .font(.subheadline)
                .foregroundStyle(.secondary)
            Text(cycle.formattedPeriod)
                .font(.headline)
            Menu("Fecha no dia \(cycle.cutDay)") {
                ForEach(1...31, id: \.self) { day in
                    Button("Dia \(day)") { onChangeCutDay(day) }
                }
            }
            .font(.footnote)
        }
        .frame(maxWidth: .infinity)
        .padding()
        .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 12))
    }

    private var summaryCards: some View {
        VStack(spacing: 12) {
            SummaryCard(
                title: "Receitas",
                amount: summary.totalIncome,
                color: .green,
                icon: "arrow.down.circle.fill"
            )
            HStack(spacing: 12) {
                SummaryCard(
                    title: "Essenciais",
                    amount: summary.totalEssential,
                    color: .blue,
                    icon: "house.fill"
                )
                SummaryCard(
                    title: "Não essenciais",
                    amount: summary.totalNonEssential,
                    color: .orange,
                    icon: "cart.fill"
                )
            }
            SummaryCard(
                title: "Saldo",
                amount: summary.balance,
                color: summary.balance >= 0 ? .green : .red,
                icon: "banknote.fill",
                isHighlighted: true
            )
        }
    }

    private var transactionCountFooter: some View {
        NavigationLink(destination: TransactionsView(cycle: cycle)) {
            HStack {
                Text("\(summary.transactionCount) lançamento\(summary.transactionCount == 1 ? "" : "s") no ciclo")
                    .font(.footnote)
                Spacer()
                Image(systemName: "chevron.right")
                    .font(.caption)
            }
            .foregroundStyle(.secondary)
            .padding(.top, 4)
        }
        .buttonStyle(.plain)
    }
}

// MARK: - Summary card

private struct SummaryCard: View {
    let title: String
    let amount: Int
    let color: Color
    let icon: String
    var isHighlighted: Bool = false

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Image(systemName: icon)
                    .foregroundStyle(color)
                Text(title)
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
            }
            Text(amount.formattedAsBRL)
                .font(isHighlighted ? .title2.bold() : .title3.bold())
                .foregroundStyle(isHighlighted ? color : .primary)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding()
        .background(isHighlighted ? color.opacity(0.1) : Color(.secondarySystemBackground), in: RoundedRectangle(cornerRadius: 12))
        .overlay(
            isHighlighted
                ? RoundedRectangle(cornerRadius: 12).stroke(color.opacity(0.3), lineWidth: 1)
                : nil
        )
    }
}

// MARK: - No cycle view (onboarding)

private struct NoCycleView: View {
    let isCreating: Bool
    let onCreate: (Int) -> Void

    @State private var cutDay = 0

    var body: some View {
        VStack(spacing: 16) {
            Image(systemName: "creditcard")
                .font(.system(size: 56))
                .foregroundStyle(.secondary)
            Text("Quando seu cartão fecha?")
                .font(.title3.bold())
            Text("O Ledge organiza seus gastos pelo ciclo da fatura. Os próximos ciclos são criados automaticamente.")
                .font(.subheadline)
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
                .padding(.horizontal, 32)

            Picker("Dia do fechamento", selection: $cutDay) {
                Text("Escolha o dia").tag(0)
                ForEach(1...31, id: \.self) { day in
                    Text("Dia \(day)").tag(day)
                }
            }
            .pickerStyle(.wheel)
            .frame(height: 140)

            Button {
                onCreate(cutDay)
            } label: {
                Group {
                    if isCreating {
                        ProgressView()
                    } else {
                        Text("Começar").fontWeight(.semibold)
                    }
                }
                .frame(maxWidth: .infinity)
                .frame(height: 44)
            }
            .buttonStyle(.borderedProminent)
            .disabled(isCreating || cutDay == 0)
            .padding(.horizontal, 32)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

// MARK: - Error view

private struct ErrorView: View {
    let message: String
    let onRetry: () -> Void

    var body: some View {
        VStack(spacing: 16) {
            Image(systemName: "exclamationmark.triangle.fill")
                .font(.system(size: 56))
                .foregroundStyle(.red)
            Text("Erro ao carregar")
                .font(.title3.bold())
            Text(message)
                .font(.subheadline)
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
                .padding(.horizontal, 32)
            Button("Tentar novamente", action: onRetry)
                .buttonStyle(.borderedProminent)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

// MARK: - Helpers

extension Int {
    var formattedAsBRL: String {
        let formatter = NumberFormatter()
        formatter.numberStyle = .currency
        formatter.locale = Locale(identifier: "pt_BR")
        formatter.minimumFractionDigits = 2
        return formatter.string(from: NSNumber(value: Double(self) / 100.0)) ?? "R$ 0,00"
    }
}
