from django.urls import include, path
from rest_framework.routers import DefaultRouter

from . import api

router = DefaultRouter()
router.register("pots", api.PotViewSet, basename="pot")
router.register("transactions", api.TransactionViewSet, basename="transaction")
router.register("recurring-expenses", api.RecurringExpenseViewSet, basename="recurring-expense")
router.register("exchange-rates", api.ExchangeRateViewSet, basename="exchange-rate")

urlpatterns = [
    path("", include(router.urls)),
    path("currencies/", api.CurrenciesView.as_view(), name="api-currencies"),
    path("mortgage/", api.MortgageView.as_view(), name="api-mortgage"),
    path("mortgage/schedule/", api.MortgageScheduleView.as_view(), name="api-mortgage-schedule"),
    path("dashboard/", api.DashboardView.as_view(), name="api-dashboard"),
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
    path("year-end/close/", api.YearEndCloseView.as_view(), name="api-year-end-close"),
    path("year-end/<int:year>/", api.YearEndStatusView.as_view(), name="api-year-end-status"),
]
