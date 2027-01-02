from django.urls import include, path
from rest_framework.routers import DefaultRouter

from . import (ai, api, categories, data_io, forecast, history, insights, planning, receipts, summary,
               wealth)

router = DefaultRouter()
router.register("pots", api.PotViewSet, basename="pot")
router.register("transactions", api.TransactionViewSet, basename="transaction")
router.register("recurring-expenses", api.RecurringExpenseViewSet, basename="recurring-expense")
router.register("exchange-rates", api.ExchangeRateViewSet, basename="exchange-rate")
router.register("budgets", planning.BudgetViewSet, basename="budget")
router.register("recurring-income", planning.RecurringIncomeViewSet, basename="recurring-income")
router.register("transfers", wealth.TransferViewSet, basename="transfer")
router.register("mortgage/rate-changes", wealth.MortgageRateChangeViewSet,
                basename="mortgage-rate-change")
router.register("mortgage/payments", wealth.MortgagePaymentViewSet,
                basename="mortgage-payment")

urlpatterns = [
    path("", include(router.urls)),
    path("currencies/", api.CurrenciesView.as_view(), name="api-currencies"),
    path("mortgage/", api.MortgageView.as_view(), name="api-mortgage"),
    path("mortgage/schedule/", api.MortgageScheduleView.as_view(), name="api-mortgage-schedule"),
    path("dashboard/", api.DashboardView.as_view(), name="api-dashboard"),
    path("payday/", api.PaydayView.as_view(), name="api-payday"),
    path("shared/", api.SharedCostsView.as_view(), name="api-shared"),
    path("transactions/<int:pk>/receipt/", receipts.ReceiptView.as_view(), name="api-receipt"),
    path("forecast/", forecast.ForecastView.as_view(), name="api-forecast"),
    path("monthly-summary/", summary.MonthlySummaryView.as_view(), name="api-monthly-summary"),
    path("bills-due/", insights.BillsDueView.as_view(), name="api-bills-due"),
    path("ledger/", api.LedgerYearView.as_view(), name="api-ledger-year"),
    # Feature-screen records (assistant, year-end, account, t-bill,
    # investment, project, fee, challenge). The view rejects unknown kinds with 400.
    path("features/<str:kind>/", api.FeatureRecordCollection.as_view(),
         name="api-feature-records"),
    path("features/<str:kind>/<int:pk>/", api.FeatureRecordDetail.as_view(),
         name="api-feature-record-detail"),
    path("features/<str:kind>/summary/", api.FeatureSummaryView.as_view(),
         name="api-feature-summary"),
    # Assistant and year close-out actions.
    path("assistant/ask/", api.AssistantAskView.as_view(), name="api-assistant-ask"),
    path("assistant/improve/", ai.AiImproveView.as_view(), name="api-assistant-improve"),
    path("assistant/settings/", ai.AiSettingsView.as_view(), name="api-assistant-settings"),
    path("assistant/builtin/", ai.BuiltInModelView.as_view(), name="api-assistant-builtin"),
    path("year-end/close/", api.YearEndCloseView.as_view(), name="api-year-end-close"),
    path("year-end/<int:year>/", api.YearEndStatusView.as_view(), name="api-year-end-status"),
    path("year-end/<int:year>/reopen/", api.YearEndReopenView.as_view(),
         name="api-year-end-reopen"),
    path("account-balances/", wealth.AccountBalancesView.as_view(),
         name="api-account-balances"),
    path("account-balances/<int:pk>/history/", wealth.AccountHistoryView.as_view(),
         name="api-account-history"),
    path("categories/", categories.CategoriesView.as_view(), name="api-categories"),
    path("import/batches/", data_io.ImportBatchesView.as_view(), name="api-import-batches"),
    path("import/batches/<slug:batch>/", data_io.ImportBatchView.as_view(),
         name="api-import-batch"),
    path("net-worth/", wealth.NetWorthView.as_view(), name="api-net-worth"),
    path("calendar/", insights.CalendarView.as_view(), name="api-calendar"),
    path("reports/", insights.ReportsView.as_view(), name="api-reports"),
    path("history/", history.HistoryView.as_view(), name="api-history"),
    path("export/transactions.csv", data_io.TransactionsCsvView.as_view(),
         name="api-export-transactions"),
    path("export/ledger.csv", data_io.LedgerCsvView.as_view(), name="api-export-ledger"),
    path("import/preview/", data_io.ImportPreviewView.as_view(), name="api-import-preview"),
    path("import/commit/", data_io.ImportCommitView.as_view(), name="api-import-commit"),
]
